"""Attendance: the worker writes it, the household confirms or disputes it.

* Checking in and out uses the server's clock, not the phone's.
* Times can be corrected until the household has confirmed them. Every step is
  kept in `attendance_changes`.
* Attendance never changes the salary. If a day should cost or bring money,
  the household records that itself and the worker can question it.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import (
    AttendanceAction,
    AttendanceSource,
    AttendanceStatus,
    EmploymentStatus,
    Role,
)
from app.core.dates import at_business_time, business_now, format_month, to_business
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import AttendanceChange, AttendanceRecord, Employment, Profile
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.workdays import AttendanceAdd, AttendanceCorrection, AttendanceOut, SeenRecord, WaitingAttendance
from app.services import workdays
from app.services.employment import get_employer_employment, get_party_employment
from app.services.notifications import notify

# How far back a worker can add a forgotten day.
DAYS_BACK = 31

CANCELLED = AttendanceStatus.CANCELLED.value
CONFIRMED = AttendanceStatus.CONFIRMED.value
DISPUTED = AttendanceStatus.DISPUTED.value
PENDING = AttendanceStatus.PENDING.value

ALREADY_THERE = "You have already written down work for this time."
END_TIME_NEEDED = "You did not check out last time. Please say when you finished."


# --------------------------------------------------------------------------- helpers
def _not_found() -> NotFoundError:
    return NotFoundError("This work record was not found.", code="attendance_not_found")


def _own_record(db: Session, profile: Profile, record_id: uuid.UUID) -> tuple[AttendanceRecord, Employment]:
    """The record, locked, if the caller is its worker or its employer. Otherwise 404."""
    record = db.scalar(
        select(AttendanceRecord)
        .where(AttendanceRecord.id == record_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    employment = EmploymentRepository(db).get_employment(record.employment_id) if record else None
    if employment is None or profile.id not in (employment.worker_id, employment.employer_id):
        raise _not_found()
    return record, employment


def _log(record: AttendanceRecord, actor: Profile, action: AttendanceAction, note: str | None = None) -> None:
    record.changes.append(
        AttendanceChange(
            action=action.value,
            check_in_at=record.check_in_at,
            check_out_at=record.check_out_at,
            note=note,
            changed_by=actor.id,
            created_at=utcnow(),
        )
    )


def _utc(moment: datetime) -> datetime:
    """Moments are stored in UTC."""
    return moment.astimezone(UTC)


def next_time(after: datetime, clock: time) -> datetime:
    """The first moment after `after` with that time on the clock (at most 24 hours later)."""
    moment = at_business_time(after.date(), clock)
    return moment if moment > after else moment + timedelta(days=1)


def _require_past(moment: datetime) -> None:
    if moment > business_now():
        raise ValidationFailedError("This time has not come yet. Please check it.", code="time_in_future")


def _require_free(db: Session, employment: Employment, start: datetime, end: datetime, but: uuid.UUID | None = None):
    """The same hours must not be counted twice for one household."""
    nearby = db.scalars(
        select(AttendanceRecord).where(
            AttendanceRecord.employment_id == employment.id,
            AttendanceRecord.status != CANCELLED,
            AttendanceRecord.work_date.between(start.date() - timedelta(days=1), end.date()),
        )
    )
    for other in nearby:
        other_end = to_business(other.check_out_at) if other.check_out_at else business_now()
        if other.id != but and to_business(other.check_in_at) < end and other_end > start:
            raise ConflictError(ALREADY_THERE, code="work_time_overlap")


def record_out(db: Session, record: AttendanceRecord, employment: Employment) -> AttendanceOut:
    return workdays.load(db, [employment], record.work_date, record.work_date)[employment.id].record_out(record)


def _save(db: Session, record: AttendanceRecord, employment: Employment) -> AttendanceOut:
    db.commit()
    db.refresh(record)  # `updated_at` is set by the database and is compared when the household confirms
    return record_out(db, record, employment)


def days_page(role: Role, employment_id: uuid.UUID, day: date) -> str:
    """The page that lists the work days of that month."""
    base = "/worker/work" if role is Role.WORKER else "/employer/workers"
    return f"{base}/{employment_id}/days/{format_month(day)}"


# --------------------------------------------------------------------------- worker
def _open_record(db: Session, employment: Employment) -> AttendanceRecord | None:
    return db.scalar(
        select(AttendanceRecord).where(
            AttendanceRecord.employment_id == employment.id,
            AttendanceRecord.check_out_at.is_(None),
            AttendanceRecord.status == PENDING,
        )
    )


def check_in(db: Session, worker: Profile, employment_id: uuid.UUID) -> AttendanceOut:
    employment = get_party_employment(db, worker, employment_id, lock=True)
    now = business_now()
    if employment.status != EmploymentStatus.ACTIVE.value:
        raise ConflictError("This work has ended.", code="employment_ended")
    if now.date() < employment.start_date:
        raise ValidationFailedError("Your work here has not started yet.", code="work_not_started")
    still_open = _open_record(db, employment)
    if still_open is not None:
        if workdays.is_forgotten(still_open, now):
            raise ConflictError(END_TIME_NEEDED, code="end_time_needed")
        return record_out(db, still_open, employment)  # a second tap on a slow phone
    record = AttendanceRecord(
        employment_id=employment.id,
        work_date=now.date(),
        check_in_at=_utc(now),
        source=AttendanceSource.CHECK_IN.value,
        status=PENDING,
        created_by=worker.id,
    )
    db.add(record)
    _log(record, worker, AttendanceAction.CHECKED_IN)
    try:
        db.flush()
    except IntegrityError as exc:  # two phones at the same moment
        db.rollback()
        raise ConflictError("You have already checked in here.", code="already_checked_in") from exc
    _tell_if_late(db, worker, employment, record)
    return _save(db, record, employment)


def _tell_if_late(db: Session, worker: Profile, employment: Employment, record: AttendanceRecord) -> None:
    if not employment.arrival_alerts:
        return
    history = workdays.load(db, [employment], record.work_date, record.work_date)[employment.id]
    visit = history.visit_missed_by(record)
    if visit is not None:
        notify(
            db,
            employment.employer_id,
            "worker_arrived_late",
            {
                "worker_name": worker.full_name,
                "arrival_time": f"{to_business(record.check_in_at):%H:%M}",
                "agreed_time": f"{visit.start:%H:%M}",
            },
            days_page(Role.EMPLOYER, employment.id, record.work_date),
        )


def check_out(db: Session, worker: Profile, record_id: uuid.UUID, finished_at: time | None) -> AttendanceOut:
    record, employment = _own_record(db, worker, record_id)
    if record.status == CANCELLED:
        raise _not_found()
    if record.check_out_at is not None:
        if finished_at is None:
            return record_out(db, record, employment)  # a second tap on a slow phone
        raise ConflictError("You have already checked out.", code="already_checked_out")
    now = business_now()
    if finished_at is not None:
        end = next_time(to_business(record.check_in_at), finished_at)
        _require_past(end)
    elif workdays.is_forgotten(record, now):
        raise ValidationFailedError(END_TIME_NEEDED, code="end_time_needed")
    else:
        end = now
    record.check_out_at = _utc(end)
    _log(record, worker, AttendanceAction.CHECKED_OUT)
    return _save(db, record, employment)


def add(db: Session, worker: Profile, data: AttendanceAdd) -> AttendanceOut:
    """A day the worker forgot to check in for."""
    employment = get_party_employment(db, worker, data.employment_id, lock=True)
    today = business_now().date()
    if not employment.start_date <= data.work_date <= (employment.end_date or today):
        raise ValidationFailedError("You did not work here on this day.", code="outside_employment")
    if data.work_date < today - timedelta(days=DAYS_BACK):
        raise ValidationFailedError("You can add work of the last 31 days.", code="too_long_ago")
    start = at_business_time(data.work_date, data.start_time)
    end = next_time(start, data.end_time)
    _require_past(end)
    _require_free(db, employment, start, end)
    record = AttendanceRecord(
        employment_id=employment.id,
        work_date=data.work_date,
        check_in_at=_utc(start),
        check_out_at=_utc(end),
        source=AttendanceSource.ADDED_LATER.value,
        status=PENDING,
        worker_note=data.note,
        created_by=worker.id,
    )
    db.add(record)
    _log(record, worker, AttendanceAction.ADDED, data.note)
    return _save(db, record, employment)


def _require_changeable(record: AttendanceRecord) -> None:
    if record.status == CANCELLED:
        raise _not_found()
    if record.status == CONFIRMED:
        raise ConflictError(
            "The household has already confirmed these times. Please talk to them if something is wrong.",
            code="attendance_confirmed",
        )


def correct(db: Session, worker: Profile, record_id: uuid.UUID, data: AttendanceCorrection) -> AttendanceOut:
    record, employment = _own_record(db, worker, record_id)
    _require_changeable(record)
    start = at_business_time(record.work_date, data.start_time)
    if data.end_time is not None:
        end = next_time(start, data.end_time)
    elif record.check_out_at is None:
        end = None
    else:
        raise ValidationFailedError(END_TIME_NEEDED, code="end_time_needed")
    _require_past(end or start)
    _require_free(db, employment, start, end or business_now(), but=record.id)
    was_disputed = record.status == DISPUTED
    record.check_in_at, record.check_out_at = _utc(start), _utc(end) if end else None
    record.worker_note = data.note or record.worker_note
    record.status, record.decided_at, record.employer_note = PENDING, None, None
    _log(record, worker, AttendanceAction.CORRECTED, data.note)
    if was_disputed:
        notify(
            db,
            employment.employer_id,
            "attendance_corrected",
            {"worker_name": worker.full_name, "work_date": record.work_date.isoformat()},
            "/employer/requests",
        )
    return _save(db, record, employment)


def cancel(db: Session, worker: Profile, record_id: uuid.UUID) -> None:
    """The worker did not work then after all (or pressed the button by mistake)."""
    record, _ = _own_record(db, worker, record_id)
    if record.status == CANCELLED:
        return
    _require_changeable(record)
    record.status, record.decided_at = CANCELLED, None
    _log(record, worker, AttendanceAction.CANCELLED)
    db.commit()


# --------------------------------------------------------------------------- employer
def confirm(db: Session, employer: Profile, seen: list[SeenRecord]) -> int:
    """Confirm the times exactly as they were on the screen. All or nothing."""
    versions = {item.id: item.updated_at for item in seen}
    records = list(
        db.scalars(
            select(AttendanceRecord)
            .join(Employment, Employment.id == AttendanceRecord.employment_id)
            .where(AttendanceRecord.id.in_(versions), Employment.employer_id == employer.id)
            .order_by(AttendanceRecord.id)
            .with_for_update(of=AttendanceRecord)
            .execution_options(populate_existing=True)
        )
    )
    if len(records) != len(versions):
        raise _not_found()
    confirmed = 0
    for record in records:
        if record.status == CONFIRMED:
            continue
        unchanged = to_business(record.updated_at) == to_business(versions[record.id])
        if not unchanged or record.status == CANCELLED or record.check_out_at is None:
            raise ConflictError(
                "The worker has just changed these times. Please look at them again.", code="attendance_changed"
            )
        record.status, record.decided_at, record.employer_note = CONFIRMED, utcnow(), None
        _log(record, employer, AttendanceAction.CONFIRMED)
        confirmed += 1
    db.commit()
    return confirmed


def dispute(db: Session, employer: Profile, record_id: uuid.UUID, reason: str) -> AttendanceOut:
    record, employment = _own_record(db, employer, record_id)
    if record.status == CANCELLED:
        raise _not_found()
    if record.check_out_at is None:
        raise ConflictError("The worker has not finished yet.", code="work_not_finished")
    record.status, record.decided_at, record.employer_note = DISPUTED, utcnow(), reason
    _log(record, employer, AttendanceAction.DISPUTED, reason)
    notify(
        db,
        employment.worker_id,
        "attendance_disputed",
        {"employer_name": employer.full_name, "work_date": record.work_date.isoformat()},
        days_page(Role.WORKER, employment.id, record.work_date),
    )
    return _save(db, record, employment)


def reopen(db: Session, employer: Profile, record_id: uuid.UUID) -> AttendanceOut:
    """The household confirmed too early. The record waits again, so it can be corrected."""
    record, employment = _own_record(db, employer, record_id)
    if record.status == CANCELLED:
        raise _not_found()
    if record.status == PENDING:
        return record_out(db, record, employment)  # a second tap on a slow phone
    if record.status != CONFIRMED:
        raise ConflictError("These times are not confirmed.", code="attendance_not_confirmed")
    record.status, record.decided_at, record.employer_note = PENDING, None, None
    _log(record, employer, AttendanceAction.REOPENED)
    return _save(db, record, employment)


def waiting(db: Session, employer: Profile) -> list[WaitingAttendance]:
    """Finished work the household has not answered yet, by worker."""
    rows = db.execute(
        select(AttendanceRecord, Employment)
        .join(Employment, Employment.id == AttendanceRecord.employment_id)
        .where(
            Employment.employer_id == employer.id,
            AttendanceRecord.status == PENDING,
            AttendanceRecord.check_out_at.is_not(None),
        )
        .order_by(AttendanceRecord.check_in_at)
    ).all()
    if not rows:
        return []
    jobs = {employment.id: employment for _, employment in rows}
    days = [record.work_date for record, _ in rows]
    histories = workdays.load(db, list(jobs.values()), min(days), max(days))
    groups = [
        WaitingAttendance(
            employment_id=job.id,
            worker_name=workdays.other_name(db, job, Role.EMPLOYER),
            records=[histories[job.id].record_out(r) for r, e in rows if e.id == job.id],
        )
        for job in jobs.values()
    ]
    return sorted(groups, key=lambda g: g.worker_name.casefold())


def set_arrival_alerts(db: Session, employer: Profile, employment_id: uuid.UUID, on: bool) -> Employment:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    employment.arrival_alerts = on
    db.commit()
    db.refresh(employment)
    return employment
