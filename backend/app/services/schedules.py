"""Agreed working days and times of one employment.

A schedule is never edited: a change is a new schedule that counts from a date,
so older days keep the times that were agreed then. The household enters the
first times; later changes need both sides (see schedule_changes.py).

Hourly pay (to compare households):

    hours per month = hours per week x 52 / 12
    hourly pay      = monthly salary / hours per month

It is information only. It never changes what is owed.
"""

import uuid
from collections.abc import Iterable
from datetime import date, time, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import EmploymentStatus
from app.core.dates import add_months, business_today, month_start
from app.core.errors import ConflictError, ValidationFailedError
from app.models import Employment, Profile, WorkSchedule, WorkScheduleSlot
from app.models.base import utcnow
from app.schemas.schedule import ScheduleCreate, ScheduleOut, ScheduleTimes, SlotIn, SlotOut
from app.services.notifications import notify

DAY_MINUTES = 24 * 60
CENT = Decimal("0.01")


# --------------------------------------------------------------------------- pure helpers
def to_mask(weekdays: Iterable[int]) -> int:
    return sum(1 << (day - 1) for day in set(weekdays))


def from_mask(mask: int) -> list[int]:
    return [day for day in range(1, 8) if mask & (1 << (day - 1))]


def minutes_of_day(value: time) -> int:
    return value.hour * 60 + value.minute


def slot_minutes(slot: WorkScheduleSlot | SlotIn) -> int:
    """Length of one visit. An end before the start means the next day."""
    return (minutes_of_day(slot.end_time) - minutes_of_day(slot.start_time)) % DAY_MINUTES


def days_of(slot: WorkScheduleSlot | SlotIn) -> list[int]:
    return slot.weekdays if isinstance(slot, SlotIn) else from_mask(slot.weekdays)


def hours_per_week(slots: Iterable[WorkScheduleSlot | SlotIn]) -> Decimal:
    minutes = sum(slot_minutes(slot) * len(days_of(slot)) for slot in slots)
    return (Decimal(minutes) / 60).quantize(CENT)


def hours_per_month(slots: Iterable[WorkScheduleSlot | SlotIn]) -> Decimal:
    minutes = sum(slot_minutes(slot) * len(days_of(slot)) for slot in slots)
    return (Decimal(minutes) * 52 / 12 / 60).quantize(CENT)


def hourly_pay(monthly_amount: Decimal | None, schedule: WorkSchedule | None) -> Decimal | None:
    if monthly_amount is None or schedule is None:
        return None
    minutes = sum(slot_minutes(slot) * len(days_of(slot)) for slot in schedule.slots)
    return (Decimal(monthly_amount) * 12 * 60 / (Decimal(minutes) * 52)).quantize(CENT) if minutes else None


def schedule_on(schedules: Iterable[WorkSchedule], day: date) -> WorkSchedule | None:
    """The schedule in force on a day: the latest that started by then (ties: the newest)."""
    started = [s for s in schedules if s.effective_from <= day]
    return max(started, key=lambda s: (s.effective_from, s.created_at), default=None)


def slots_on(schedules: Iterable[WorkSchedule], day: date) -> list[WorkScheduleSlot]:
    """The visits agreed for that day, earliest first."""
    schedule = schedule_on(schedules, day)
    if schedule is None:
        return []
    bit = 1 << (day.isoweekday() - 1)
    return sorted((slot for slot in schedule.slots if slot.weekdays & bit), key=lambda slot: slot.start_time)


def require_no_overlap(slots: list[SlotIn]) -> None:
    """Two visits must not run at the same time. Times are laid out over the whole week."""
    week = 7 * DAY_MINUTES
    spans = sorted(
        ((day - 1) * DAY_MINUTES + minutes_of_day(slot.start_time), slot_minutes(slot))
        for slot in slots
        for day in days_of(slot)
    )
    following = [*spans[1:], (spans[0][0] + week, spans[0][1])]
    if any(start + length > next_start for (start, length), (next_start, _) in zip(spans, following, strict=True)):
        raise ValidationFailedError("Two of these working times overlap. Please check them.", code="times_overlap")


def schedule_out(schedule: WorkSchedule | None) -> ScheduleOut | None:
    if schedule is None:
        return None
    return ScheduleOut(
        effective_from=schedule.effective_from,
        grace_minutes=schedule.grace_minutes,
        slots=[
            SlotOut(
                weekdays=from_mask(slot.weekdays),
                start_time=slot.start_time.strftime("%H:%M"),
                end_time=slot.end_time.strftime("%H:%M"),
            )
            for slot in sorted(schedule.slots, key=lambda s: (s.start_time, -s.weekdays))
        ],
        hours_per_week=hours_per_week(schedule.slots),
        hours_per_month=hours_per_month(schedule.slots),
    )


# --------------------------------------------------------------------------- database
def schedules_for(db: Session, employment_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[WorkSchedule]]:
    found: dict[uuid.UUID, list[WorkSchedule]] = {employment_id: [] for employment_id in employment_ids}
    if employment_ids:
        for schedule in db.scalars(select(WorkSchedule).where(WorkSchedule.employment_id.in_(employment_ids))):
            found[schedule.employment_id].append(schedule)
    return found


def current_schedule(db: Session, employment: Employment) -> WorkSchedule | None:
    """Today's schedule (or the last one of ended work, or the first one of work that starts later)."""
    day = max(min(business_today(), employment.end_date or date.max), employment.start_date)
    schedules = schedules_for(db, [employment.id])[employment.id]
    return schedule_on(schedules, day) or min(schedules, key=lambda s: s.effective_from, default=None)


def add_schedule(db: Session, employment: Employment, employer: Profile, effective_from: date, data: ScheduleTimes):
    """Adds to the caller's transaction."""
    require_no_overlap(data.slots)
    schedule = WorkSchedule(
        employment_id=employment.id,
        effective_from=effective_from,
        grace_minutes=data.grace_minutes,
        created_by=employer.id,
        created_at=utcnow(),
        slots=[
            WorkScheduleSlot(weekdays=to_mask(slot.weekdays), start_time=slot.start_time, end_time=slot.end_time)
            for slot in data.slots
        ],
    )
    db.add(schedule)
    return schedule


def set_schedule(db: Session, employer: Profile, employment_id: uuid.UUID, data: ScheduleCreate) -> Employment:
    """The first working times of a job."""
    from app.services.employment import get_employer_employment  # local import: avoids a cycle

    employment = get_employer_employment(db, employer, employment_id, lock=True)
    if employment.status != EmploymentStatus.ACTIVE.value:
        raise ConflictError("This employment has ended and can no longer be changed.", code="employment_ended")
    if current_schedule(db, employment) is not None:
        raise ConflictError(
            "Working times are agreed already. Suggest new times, and the worker answers.",
            code="schedule_needs_agreement",
        )
    if data.effective_from < employment.start_date:
        raise ValidationFailedError("The working times cannot start before the first day of work.", code="before_start")
    today = business_today()
    if data.effective_from > add_months(month_start(today), 12) + timedelta(days=30):
        raise ValidationFailedError("Choose a day within the next 12 months.", code="too_far_ahead")
    add_schedule(db, employment, employer, data.effective_from, data)
    # The terms changed: the worker looks at them again.
    employment.employer_confirmed_at = utcnow()
    employment.worker_acknowledged_at = None
    notify(
        db,
        employment.worker_id,
        "schedule_changed",
        {"employer_name": employer.full_name, "from_date": data.effective_from.isoformat()},
        f"/worker/work/{employment.id}",
    )
    db.commit()
    db.refresh(employment)
    return employment
