"""Leave requests (asked at every household separately) and household holidays.

Neither changes the salary. A household that wants to deduct unpaid leave
records an adjustment, which the worker sees and can question.
"""

import uuid
from datetime import date, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.constants import EmploymentStatus, LeaveStatus, Role
from app.core.dates import business_today
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import Employment, HouseholdHoliday, LeaveRequest, Profile
from app.models.base import utcnow
from app.schemas.workdays import HolidayCreate, HolidayOut, LeaveCreate, LeaveOut
from app.services.employment import get_employer_employment, get_party_employment
from app.services.notifications import notify
from app.services.placement_events import household_label
from app.services.workdays import other_name

# Leave and holidays can be written down afterwards (illness), but not for last year.
DAYS_BACK = 31
DAYS_AHEAD = 366

PENDING = LeaveStatus.PENDING.value
APPROVED = LeaveStatus.APPROVED.value


def days_param(item: LeaveRequest | LeaveOut | HouseholdHoliday) -> str:
    """Both dates in one value ("2026-12-05/2026-12-07"): the app and WhatsApp write them as one or two days."""
    return f"{item.start_date.isoformat()}/{item.end_date.isoformat()}"


def _require_near(start: date, end: date) -> None:
    today = business_today()
    if start < today - timedelta(days=DAYS_BACK):
        raise ValidationFailedError("Choose days of the last 31 days or later.", code="too_long_ago")
    if end > today + timedelta(days=DAYS_AHEAD):
        raise ValidationFailedError("Choose a day within the next 12 months.", code="too_far_ahead")


def _require_active(employment: Employment) -> None:
    if employment.status != EmploymentStatus.ACTIVE.value:
        raise ConflictError("This work has ended.", code="employment_ended")


# --------------------------------------------------------------------------- leave
def leave_out(db: Session, request: LeaveRequest, employment: Employment, viewer: Role) -> LeaveOut:
    return LeaveOut(
        id=request.id,
        employment_id=request.employment_id,
        name=other_name(db, employment, viewer),
        start_date=request.start_date,
        end_date=request.end_date,
        reason_kind=request.reason_kind,
        reason=request.reason,
        status=request.status,
        response_note=request.response_note,
        can_cancel=viewer is Role.WORKER and _can_cancel(request),
        created_at=request.created_at,
        decided_at=request.decided_at,
    )


def _can_cancel(request: LeaveRequest) -> bool:
    if request.status == PENDING:
        return True
    return request.status == APPROVED and request.end_date >= business_today()


def _find(db: Session, *conditions, limit: int = 100) -> list[tuple[LeaveRequest, Employment]]:
    rows = db.execute(
        select(LeaveRequest, Employment)
        .join(Employment, Employment.id == LeaveRequest.employment_id)
        .where(*conditions)
        .order_by(LeaveRequest.start_date.desc(), LeaveRequest.created_at.desc())
        .limit(limit)
    )
    return [(request, employment) for request, employment in rows]


def for_worker(db: Session, worker: Profile) -> list[LeaveOut]:
    return [leave_out(db, r, e, Role.WORKER) for r, e in _find(db, Employment.worker_id == worker.id)]


def for_employer(db: Session, employer: Profile, status: LeaveStatus | None = None) -> list[LeaveOut]:
    conditions = [Employment.employer_id == employer.id]
    if status is not None:
        conditions.append(LeaveRequest.status == status.value)
    return [leave_out(db, r, e, Role.EMPLOYER) for r, e in _find(db, *conditions)]


def _get(db: Session, profile: Profile, request_id: uuid.UUID) -> tuple[LeaveRequest, Employment]:
    request = db.scalar(
        select(LeaveRequest)
        .where(LeaveRequest.id == request_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    employment = db.get(Employment, request.employment_id) if request else None
    if employment is None or profile.id not in (employment.worker_id, employment.employer_id):
        raise NotFoundError("This leave request was not found.", code="leave_not_found")
    return request, employment


def ask(db: Session, worker: Profile, data: LeaveCreate) -> list[LeaveOut]:
    """One request for every chosen household. All of them are sent, or none."""
    _require_near(data.start_date, data.end_date)
    created = []
    for employment_id in sorted(set(data.employment_ids)):  # a fixed order, so two requests cannot block each other
        employment = get_party_employment(db, worker, employment_id, lock=True)
        _require_active(employment)
        overlapping = db.scalar(
            select(LeaveRequest.id).where(
                LeaveRequest.employment_id == employment.id,
                LeaveRequest.status.in_([PENDING, APPROVED]),
                LeaveRequest.start_date <= data.end_date,
                LeaveRequest.end_date >= data.start_date,
            )
        )
        if overlapping is not None:
            raise ConflictError("You have already asked for leave on some of these days.", code="leave_exists")
        request = LeaveRequest(
            employment_id=employment.id,
            start_date=data.start_date,
            end_date=data.end_date,
            reason_kind=data.reason_kind.value if data.reason_kind else None,
            reason=data.reason,
            status=PENDING,
        )
        db.add(request)
        notify(
            db,
            employment.employer_id,
            "leave_requested",
            {"worker_name": worker.full_name, "leave_days": days_param(request)},
            "/employer/requests",
        )
        created.append((request, employment))
    db.commit()
    return [leave_out(db, request, employment, Role.WORKER) for request, employment in created]


def cancel(db: Session, worker: Profile, request_id: uuid.UUID) -> LeaveOut:
    request, employment = _get(db, worker, request_id)
    if not _can_cancel(request):
        raise ConflictError("This leave can no longer be cancelled.", code="leave_closed")
    request.status = LeaveStatus.CANCELLED.value
    request.decided_at = utcnow()
    notify(
        db,
        employment.employer_id,
        "leave_cancelled",
        {"worker_name": worker.full_name, "leave_days": days_param(request)},
        f"/employer/workers/{employment.id}",
    )
    db.commit()
    return leave_out(db, request, employment, Role.WORKER)


def answer(db: Session, employer: Profile, request_id: uuid.UUID, *, approve: bool, note: str | None) -> LeaveOut:
    request, employment = _get(db, employer, request_id)
    if request.status != PENDING:
        raise ConflictError("This leave request has already been answered.", code="leave_closed")
    request.status = APPROVED if approve else LeaveStatus.REJECTED.value
    request.response_note = note
    request.decided_at = utcnow()
    notify(
        db,
        employment.worker_id,
        "leave_approved" if approve else "leave_rejected",
        {"employer_name": employer.full_name, "leave_days": days_param(request)},
        "/worker/leave",
    )
    db.commit()
    return leave_out(db, request, employment, Role.EMPLOYER)


def close_waiting(db: Session, employment: Employment) -> None:
    """The work ended: nobody will answer these requests any more. Adds to the caller's transaction."""
    for request in db.scalars(
        select(LeaveRequest).where(LeaveRequest.employment_id == employment.id, LeaveRequest.status == PENDING)
    ):
        request.status = LeaveStatus.CANCELLED.value
        request.decided_at = utcnow()


# --------------------------------------------------------------------------- holidays
def holiday_out(db: Session, holiday: HouseholdHoliday) -> HolidayOut:
    employment = db.get(Employment, holiday.employment_id) if holiday.employment_id else None
    return HolidayOut(
        id=holiday.id,
        employment_id=holiday.employment_id,
        worker_name=other_name(db, employment, Role.EMPLOYER) if employment else None,
        start_date=holiday.start_date,
        end_date=holiday.end_date,
        title=holiday.title,
    )


def affected(db: Session, holiday: HouseholdHoliday) -> list[Employment]:
    """Whose holiday it is."""
    statement = select(Employment).where(
        Employment.employer_id == holiday.employer_id,
        Employment.status == EmploymentStatus.ACTIVE.value,
        Employment.start_date <= holiday.end_date,
    )
    if holiday.employment_id is not None:
        statement = statement.where(Employment.id == holiday.employment_id)
    return list(db.scalars(statement))


def _tell_workers(db: Session, holiday: HouseholdHoliday, code: str) -> None:
    household = household_label(db, holiday.employer_id)
    for employment in affected(db, holiday):
        params = {"household": household, "holiday": holiday.title, "holiday_days": days_param(holiday)}
        notify(db, employment.worker_id, code, params, "/worker/calendar")


def holidays(db: Session, employer: Profile) -> list[HolidayOut]:
    """Holidays that are coming, or ended less than a month ago."""
    items = db.scalars(
        select(HouseholdHoliday)
        .where(
            HouseholdHoliday.employer_id == employer.id,
            HouseholdHoliday.cancelled_at.is_(None),
            HouseholdHoliday.end_date >= business_today() - timedelta(days=DAYS_BACK),
        )
        .order_by(HouseholdHoliday.start_date, HouseholdHoliday.created_at)
    )
    return [holiday_out(db, item) for item in items]


def add_holiday(db: Session, employer: Profile, data: HolidayCreate) -> HolidayOut:
    _require_near(data.start_date, data.end_date)
    if data.employment_id is not None:
        _require_active(get_employer_employment(db, employer, data.employment_id))
    same_people = or_(HouseholdHoliday.employment_id.is_(None), HouseholdHoliday.employment_id == data.employment_id)
    if db.scalar(
        select(HouseholdHoliday.id).where(
            HouseholdHoliday.employer_id == employer.id,
            HouseholdHoliday.cancelled_at.is_(None),
            HouseholdHoliday.start_date <= data.end_date,
            HouseholdHoliday.end_date >= data.start_date,
            same_people,
        )
    ):
        raise ConflictError("There is already a holiday on some of these days.", code="holiday_exists")
    holiday = HouseholdHoliday(
        employer_id=employer.id,
        employment_id=data.employment_id,
        start_date=data.start_date,
        end_date=data.end_date,
        title=data.title,
    )
    db.add(holiday)
    db.flush()
    _tell_workers(db, holiday, "holiday_added")
    db.commit()
    return holiday_out(db, holiday)


def cancel_holiday(db: Session, employer: Profile, holiday_id: uuid.UUID) -> None:
    holiday = db.get(HouseholdHoliday, holiday_id, with_for_update=True)
    if holiday is None or holiday.employer_id != employer.id:
        raise NotFoundError("This holiday was not found.", code="holiday_not_found")
    if holiday.cancelled_at is not None:
        return
    holiday.cancelled_at = utcnow()
    _tell_workers(db, holiday, "holiday_cancelled")
    db.commit()
