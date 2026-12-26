"""Ending the work in a home, step by step.

1. The last working day       5. Attendance and leave that wait for an answer
2. The salary of that month   6. The employment letter
3. Payments still to record   7. The work moves to "earlier work"
4. Advances still open

Steps 1 to 5 are shown before anything is saved (`preview`). Payments and
advances are recorded with the normal forms, also after the work has ended.
`end` closes the work and keeps the figures of that day in `closing_summary`.

One home is ended at a time. The worker's work in other homes is not touched:
every query here is for one employment id.
"""

import uuid
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from types import SimpleNamespace

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.constants import (
    AttendanceStatus,
    EmploymentStatus,
    EndedBy,
    LeaveStatus,
    Role,
    TransactionType,
    WorkerResponse,
)
from app.core.dates import business_today, format_month, month_end, month_start
from app.core.errors import ConflictError, PermissionDeniedError, ValidationFailedError
from app.models import AttendanceRecord, Employment, LeaveRequest, Profile, SalaryTransaction
from app.models.base import utcnow
from app.schemas.employment import ClosingSummary, EmploymentEnd, EndingPreview, OpenAdvance, OpenMonth
from app.services import (
    assistance,
    leave,
    placement_events,
    salary,
    salary_calc,
    schedule_changes,
    society_links,
    work_records,
)
from app.services.employment import get_party_employment, require_good_end
from app.services.notifications import notify
from app.services.salary_calc import ZERO, money

RUPEE = Decimal("1")


def _count(db: Session, *conditions) -> int:
    return db.scalar(select(func.count()).where(*conditions)) or 0


def _ledger_until(db: Session, employment: Employment, last_day: date) -> salary.Ledger:
    """The salary as it is when the work ends on that day."""
    ledger = salary.load_ledger(db, employment)
    dates = SimpleNamespace(id=employment.id, start_date=employment.start_date, end_date=last_day)
    return salary.Ledger(dates, ledger.arrangements, ledger.transactions, ledger.advances)


def _summary(db: Session, employment: Employment, last_day: date) -> tuple[ClosingSummary, salary.Ledger]:
    today = business_today()
    ledger = _ledger_until(db, employment, last_day)
    months = [ledger.month(m, today) for m in salary_calc.employment_months(ledger.employment, today)]
    records = [r for r in [*ledger.transactions, *ledger.advances] if r.voided_at is None]
    payments = [t for t in ledger.transactions if t.voided_at is None and t.transaction_type == PAYMENT]
    summary = ClosingSummary(
        end_date=last_day,
        total_due=sum((m.due for m in months), ZERO),
        total_paid=sum((m.payments for m in months), ZERO),
        total_deducted=sum((m.advance_deductions for m in months), ZERO),
        outstanding=ledger.total_outstanding(today),
        months=[OpenMonth(month=format_month(m.month), outstanding=m.outstanding) for m in months if m.outstanding],
        advances=[
            OpenAdvance(
                id=a.id,
                given_on=a.given_on,
                amount=money(a.amount),
                remaining=salary_calc.advance_remaining(a, ledger.transactions),
            )
            for a in ledger.advances
            if salary_calc.advance_remaining(a, ledger.transactions) > ZERO
        ],
        advance_balance=ledger.advance_balance(),
        waiting_payments=sum(p.worker_status == WorkerResponse.PENDING.value for p in payments),
        disputed_records=sum(r.worker_status == WorkerResponse.DISPUTED.value for r in records),
        waiting_attendance=_count(
            db,
            AttendanceRecord.employment_id == employment.id,
            AttendanceRecord.status == AttendanceStatus.PENDING.value,
        ),
        waiting_leave=_count(
            db, LeaveRequest.employment_id == employment.id, LeaveRequest.status == LeaveStatus.PENDING.value
        ),
        open_questions=len(work_records.open_questions(db, [employment.id])[employment.id]),
    )
    return summary, ledger


PAYMENT = TransactionType.SALARY_PAYMENT.value


def _part_month(employment: Employment, last_day: date) -> tuple[int, int]:
    """(calendar days of the last month that belong to the job, days of that month)"""
    first = max(month_start(last_day), employment.start_date)
    return (last_day - first).days + 1, month_end(last_day).day


def preview(db: Session, profile: Profile, employment_id: uuid.UUID, last_day: date) -> EndingPreview:
    employment = get_party_employment(db, profile, employment_id)
    if employment.status != EmploymentStatus.ACTIVE.value:
        raise ConflictError("This employment has already ended.", code="employment_ended")
    require_good_end(db, employment, last_day)
    summary, ledger = _summary(db, employment, last_day)
    figures = ledger.month(month_start(last_day), business_today())
    days, in_month = _part_month(employment, last_day)
    part = None
    if days < in_month and figures.agreed_salary > ZERO:
        part = (figures.agreed_salary * days / in_month).quantize(RUPEE, rounding=ROUND_HALF_UP).quantize(ZERO)
        part = max(part, figures.settled - figures.adjustments - figures.overtime)  # never below what was paid
    return EndingPreview(
        **summary.model_dump(),
        salary_set=figures.salary_set,
        final_month=format_month(last_day),
        final_month_salary=figures.due,
        part_month=days < in_month,
        days_in_employment=days,
        days_in_month=in_month,
        part_month_salary=part,
        still_at_work=_count(
            db,
            AttendanceRecord.employment_id == employment.id,
            AttendanceRecord.check_out_at.is_(None),
            AttendanceRecord.status == AttendanceStatus.PENDING.value,
        )
        > 0,
    )


def _pay_part_month(db: Session, employer: Profile, employment: Employment, last_day: date, amount: Decimal) -> None:
    """The household pays only for the days of the last month: the difference becomes an adjustment."""
    month = month_start(last_day)
    figures = _ledger_until(db, employment, last_day).month(month, business_today())
    if not figures.salary_set:
        raise ValidationFailedError(f"Set the monthly salary for {format_month(month)} first.", code="salary_not_set")
    difference = amount - figures.agreed_salary
    if difference == ZERO:
        return
    if difference > ZERO:
        raise ValidationFailedError("This is more than the monthly salary.", code="more_than_salary")
    if figures.due + difference < figures.settled:
        raise ValidationFailedError(
            "More has already been paid for this month than the adjusted salary. Void a payment first.",
            code="adjustment_below_paid",
        )
    db.add(
        SalaryTransaction(
            employment_id=employment.id,
            transaction_type=TransactionType.ADJUSTMENT.value,
            amount=difference,
            period_month=month,
            transaction_date=business_today(),
            reason=f"Last month: worked until {last_day.isoformat()}",
            client_reference=uuid.uuid4(),
            created_by=employer.id,
        )
    )
    db.flush()


def end(db: Session, profile: Profile, employment_id: uuid.UUID, data: EmploymentEnd) -> Employment:
    """Either side may end the work. Records are kept, and the other side is asked to confirm the last day."""
    employment = get_party_employment(db, profile, employment_id, lock=True)
    if employment.status != EmploymentStatus.ACTIVE.value:
        raise ConflictError("This employment has already ended.", code="employment_ended")
    require_good_end(db, employment, data.end_date)
    me = work_records.role_in(profile, employment)
    if data.part_month_salary is not None:
        if me is not Role.EMPLOYER:
            raise PermissionDeniedError("Only the household can change the salary.", code="role_forbidden")
        _pay_part_month(db, profile, employment, data.end_date, data.part_month_salary)
    summary, _ = _summary(db, employment, data.end_date)
    _close(db, profile, employment, data.end_date, EndedBy(me.value), summary)
    employment.ended_reason = data.reason
    other = work_records.other_side(me)
    notify(
        db,
        work_records.person(employment, other),
        "employment_ended",
        {"name": profile.full_name},
        work_records.page(employment, other),
    )
    db.commit()
    db.refresh(employment)
    return employment


def _close(
    db: Session,
    actor: Profile,
    employment: Employment,
    last_day: date,
    ended_by: EndedBy,
    summary: ClosingSummary,
) -> None:
    employment.status = EmploymentStatus.ENDED.value
    employment.end_date = last_day
    employment.ended_at = utcnow()
    employment.ended_by = ended_by.value
    employment.closing_summary = summary.model_dump(mode="json")
    placement_events.employment_ended(db, actor, employment)
    society_links.employment_ended(db, actor, employment)
    leave.close_waiting(db, employment)
    assistance.employment_ended(db, employment)
    schedule_changes.employment_ended(db, employment)


def close_for_deleted_account(db: Session, person: Profile, employment: Employment) -> None:
    """The worker or the household closed the account: the work ends today, or on the last recorded day.
    Adds to the caller's transaction."""
    last_record = db.scalar(
        select(func.max(AttendanceRecord.work_date)).where(
            AttendanceRecord.employment_id == employment.id,
            AttendanceRecord.status != AttendanceStatus.CANCELLED.value,
        )
    )
    last_day = max(business_today(), employment.start_date, last_record or employment.start_date)
    summary, _ = _summary(db, employment, last_day)
    _close(db, person, employment, last_day, EndedBy.ACCOUNT_CLOSED, summary)


def confirm(db: Session, profile: Profile, employment_id: uuid.UUID) -> Employment:
    """The other side agrees with the last working day."""
    employment = get_party_employment(db, profile, employment_id, lock=True)
    if employment.status != EmploymentStatus.ENDED.value:
        raise ConflictError("This work has not ended yet.", code="employment_not_ended")
    me = work_records.role_in(profile, employment)
    if employment.ended_by == me.value:
        raise ConflictError("The other side has to confirm the last working day.", code="own_suggestion")
    if employment.end_confirmed_at is None:
        employment.end_confirmed_at = utcnow()
        if me is Role.WORKER:
            employment.worker_acknowledged_at = employment.worker_acknowledged_at or employment.end_confirmed_at
        other = work_records.other_side(me)
        notify(
            db,
            work_records.person(employment, other),
            "employment_end_confirmed",
            {"name": profile.full_name},
            work_records.page(employment, other),
        )
        db.commit()
        db.refresh(employment)
    return employment
