"""New working times count only after both sides said yes.

The first times of a job are entered by the household together with the other
details, and the worker confirms them all at once. After that, either side can
suggest new times and the other side answers. The old times stay in the
history and keep counting for the days before.

A worker with several homes sees when two of them overlap. A household never
learns anything about the other homes.
"""

import uuid
from datetime import date

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import EmploymentStatus, ProposalStatus, Role
from app.core.dates import add_months, business_today, month_start
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import Employment, Profile, ScheduleChangeRequest, WorkSchedule
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.schedule import Clash, ScheduleChangeOut, ScheduleProposal, ScheduleTimes, SlotIn, SlotOut
from app.services import schedules, work_records
from app.services.notifications import notify
from app.services.placement_events import household_label

WEEK = 7 * schedules.DAY_MINUTES


# --------------------------------------------------------------------------- two homes at the same time
def _spans(slots) -> list[tuple[int, int]]:
    """Every visit as (first minute, last minute) of the week, which starts on Monday at 00:00."""
    spans = []
    for slot in slots:
        for day in schedules.days_of(slot):
            start = (day - 1) * schedules.DAY_MINUTES + schedules.minutes_of_day(slot.start_time)
            spans.append((start, start + schedules.slot_minutes(slot)))
    return spans


def _overlaps(first, second) -> list[tuple[int, int]]:
    found = set()
    for a_start, a_end in _spans(first):
        for b_start, b_end in _spans(second):
            for shift in (-WEEK, 0, WEEK):  # work from Sunday evening until Monday morning
                start, end = max(a_start, b_start + shift), min(a_end, b_end + shift)
                if start < end:
                    found.add((start % WEEK, end - start))
    return sorted(found)


def _clock(minute: int) -> str:
    return f"{minute // 60 % 24:02d}:{minute % 60:02d}"


def clashes(db: Session, worker_id: uuid.UUID, employment_id: uuid.UUID, slots) -> list[Clash]:
    """Where these times overlap with the worker's other current homes. Only the worker may see this."""
    if not slots:
        return []
    others = [
        job
        for job in EmploymentRepository(db).employments_for_worker(worker_id)
        if job.id != employment_id and job.status == EmploymentStatus.ACTIVE.value
    ]
    found = []
    for job in others:
        schedule = schedules.current_schedule(db, job)
        for start, length in _overlaps(slots, schedule.slots if schedule else []):
            found.append(
                Clash(
                    household=household_label(db, job.employer_id),
                    weekday=start // schedules.DAY_MINUTES + 1,
                    start_time=_clock(start),
                    end_time=_clock(start + length),
                )
            )
    return sorted(found, key=lambda clash: (clash.weekday, clash.start_time))


# --------------------------------------------------------------------------- suggestions
def slots_of(change: ScheduleChangeRequest) -> list[SlotIn]:
    return [SlotIn.model_validate(slot) for slot in change.slots]


def change_out(db: Session, change: ScheduleChangeRequest, employment: Employment, viewer: Role) -> ScheduleChangeOut:
    slots = slots_of(change)
    return ScheduleChangeOut(
        id=change.id,
        proposed_by=change.proposed_by,
        effective_from=change.effective_from,
        grace_minutes=change.grace_minutes,
        slots=[
            SlotOut(weekdays=slot.weekdays, start_time=f"{slot.start_time:%H:%M}", end_time=f"{slot.end_time:%H:%M}")
            for slot in slots
        ],
        note=change.note,
        status=change.status,
        answer=change.answer,
        created_at=change.created_at,
        decided_at=change.decided_at,
        clashes=clashes(db, employment.worker_id, employment.id, slots) if viewer is Role.WORKER else [],
    )


def _require_active(employment: Employment) -> None:
    if employment.status != EmploymentStatus.ACTIVE.value:
        raise ConflictError("This employment has ended and can no longer be changed.", code="employment_ended")


def _require_good_day(employment: Employment, day: date, *, has_times: bool) -> None:
    today = business_today()
    if day < employment.start_date:
        raise ValidationFailedError("The working times cannot start before the first day of work.", code="before_start")
    if has_times and day < today:
        raise ValidationFailedError("New times can start today or later.", code="day_is_over")
    if day > add_months(month_start(today), 13):
        raise ValidationFailedError("Choose a day within the next 12 months.", code="too_far_ahead")


def propose(db: Session, profile: Profile, employment_id: uuid.UUID, data: ScheduleProposal) -> Employment:
    from app.services.employment import get_party_employment  # local import: avoids a cycle

    employment = get_party_employment(db, profile, employment_id, lock=True)
    _require_active(employment)
    me = work_records.role_in(profile, employment)
    current: WorkSchedule | None = schedules.current_schedule(db, employment)
    _require_good_day(employment, data.effective_from, has_times=current is not None)
    schedules.require_no_overlap(data.slots)
    waiting = ConflictError("There is already a suggestion that waits for an answer.", code="schedule_change_waiting")
    if work_records.waiting_proposal(db, employment.id) is not None:
        raise waiting
    grace = data.grace_minutes if me is Role.EMPLOYER else None
    if grace is None:
        grace = current.grace_minutes if current else 15
    db.add(
        ScheduleChangeRequest(
            employment_id=employment.id,
            proposed_by=me.value,
            effective_from=data.effective_from,
            grace_minutes=grace,
            slots=[slot.model_dump(mode="json") for slot in data.slots],
            note=data.note,
            status=ProposalStatus.PENDING.value,
        )
    )
    _tell_other_side(db, profile, employment, me, "schedule_change_asked", data.effective_from)
    try:
        db.commit()
    except IntegrityError as exc:  # both sides suggested something at the same moment
        db.rollback()
        raise waiting from exc
    db.refresh(employment)
    return employment


def _tell_other_side(
    db: Session, profile: Profile, employment: Employment, me: Role, code: str, from_date: date | None = None
) -> None:
    other = work_records.other_side(me)
    params = {"name": profile.full_name}
    if from_date is not None:
        params["from_date"] = from_date.isoformat()
    notify(db, work_records.person(employment, other), code, params, work_records.page(employment, other))


def _waiting(db: Session, profile: Profile, employment_id: uuid.UUID, change_id: uuid.UUID):
    from app.services.employment import get_party_employment  # local import: avoids a cycle

    employment = get_party_employment(db, profile, employment_id, lock=True)
    change = db.get(ScheduleChangeRequest, change_id, with_for_update=True)
    if change is None or change.employment_id != employment.id:
        raise NotFoundError("This suggestion was not found.", code="schedule_change_not_found")
    if change.status != ProposalStatus.PENDING.value:
        raise ConflictError("This suggestion has already been answered.", code="schedule_change_closed")
    return employment, change, work_records.role_in(profile, employment)


def answer(
    db: Session, profile: Profile, employment_id: uuid.UUID, change_id: uuid.UUID, *, accept: bool, note: str | None
) -> Employment:
    employment, change, me = _waiting(db, profile, employment_id, change_id)
    if change.proposed_by == me.value:
        raise ConflictError("The other side has to answer your suggestion.", code="own_suggestion")
    _require_active(employment)
    now = utcnow()
    change.status = (ProposalStatus.ACCEPTED if accept else ProposalStatus.DECLINED).value
    change.answer = note
    change.decided_at = now
    if accept:
        has_times = schedules.current_schedule(db, employment) is not None
        # An answer that comes late does not rewrite the days that have passed.
        starts = max(change.effective_from, business_today()) if has_times else change.effective_from
        times = ScheduleTimes(slots=slots_of(change), grace_minutes=change.grace_minutes)
        schedule = schedules.add_schedule(db, employment, profile, starts, times)
        db.flush()
        change.schedule_id = schedule.id
        # Both sides have just agreed, so nobody has to confirm these times again.
        employment.employer_confirmed_at = now
        if employment.worker_acknowledged_at is not None:
            employment.worker_acknowledged_at = now
    code = "schedule_change_accepted" if accept else "schedule_change_declined"
    _tell_other_side(db, profile, employment, me, code, change.effective_from)
    db.commit()
    db.refresh(employment)
    return employment


def cancel(db: Session, profile: Profile, employment_id: uuid.UUID, change_id: uuid.UUID) -> Employment:
    """Only the side that made the suggestion can take it back."""
    employment, change, me = _waiting(db, profile, employment_id, change_id)
    if change.proposed_by != me.value:
        raise ConflictError("Only the person who suggested this can take it back.", code="not_your_suggestion")
    change.status = ProposalStatus.CANCELLED.value
    change.decided_at = utcnow()
    db.commit()
    db.refresh(employment)
    return employment


def employment_ended(db: Session, employment: Employment) -> None:
    """Nobody has to answer any more. Adds to the caller's transaction."""
    change = work_records.waiting_proposal(db, employment.id)
    if change is not None:
        change.status = ProposalStatus.CANCELLED.value
        change.decided_at = utcnow()
