"""Salary management (M5): business rules around the pure arithmetic in salary_calc.

Guarantees
* Only the employer of an employment can create or void its money records.
  The worker can only acknowledge or dispute them. Society admins have no access.
* Salary changes are appended (history kept); records are voided, never edited
  or deleted. Every answer about a record is kept in `record_events`.
* A payment that the household writes down is not proof that the money arrived.
  It counts for the worker only after the worker confirmed it.
* No overpayment: payments + advance deductions for a month can never exceed
  what is due for that month. Extra money must be recorded as a bonus.
* No duplicates: every write carries a client_reference. Re-sending it returns
  the record created the first time instead of creating a second one.
  An advance can be deducted at most once per month and never beyond its amount.
* Money writes lock the employment row, so two simultaneous payments for the
  same employment are checked one after the other (PostgreSQL).
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import AdvanceStatus, EmploymentStatus, RecordAction, Role, TransactionType, WorkerResponse
from app.core.dates import add_months, business_today, format_month, month_start, parse_month
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import Employment, Profile, RecordEvent, SalaryAdvance, SalaryArrangement, SalaryTransaction
from app.repositories.employment import EmploymentRepository
from app.repositories.salary import SalaryRepository
from app.schemas.salary import (
    AdjustmentCreate,
    AdvanceCreate,
    AdvanceDeductionCreate,
    AdvanceOut,
    BonusCreate,
    ConsolidatedMonth,
    EmploymentSalaryOverview,
    HouseholdMonthRow,
    MonthSummary,
    MonthTotals,
    OvertimeCreate,
    PaymentCreate,
    RecordCorrection,
    RecordReply,
    RecordStep,
    SalaryArrangementCreate,
    SalaryStatement,
    TransactionOut,
    VoidRequest,
    WorkerResponseRequest,
)
from app.services import salary_calc
from app.services.employment import (
    current_salary,
    get_employer_employment,
    get_party_employment,
    reference_for,
    viewer_role,
)
from app.services.notifications import notify
from app.services.salary_calc import ZERO, MonthFigures, money
from app.services.spreadsheet import csv_text

HISTORY_MONTHS = 24
SalaryRecord = SalaryTransaction | SalaryAdvance


def utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass
class Ledger:
    employment: Employment
    arrangements: list[SalaryArrangement]
    transactions: list[SalaryTransaction]
    advances: list[SalaryAdvance]

    def month(self, month: date, today: date) -> MonthFigures:
        return salary_calc.compute_month(
            self.employment, month, self.arrangements, self.transactions, self.advances, today
        )

    def total_outstanding(self, today: date) -> Decimal:
        return sum(
            (self.month(m, today).outstanding for m in salary_calc.employment_months(self.employment, today)), ZERO
        )

    def total_to_receive(self, today: date) -> Decimal:
        """What the worker has not confirmed as received, all months together."""
        return sum(
            (self.month(m, today).to_receive for m in salary_calc.employment_months(self.employment, today)), ZERO
        )

    def advance_balance(self) -> Decimal:
        return sum((salary_calc.advance_remaining(a, self.transactions) for a in self.advances), ZERO)


def load_ledger(db: Session, employment: Employment) -> Ledger:
    salary_repo = SalaryRepository(db)
    return Ledger(
        employment=employment,
        arrangements=EmploymentRepository(db).arrangements(employment.id),
        transactions=salary_repo.transactions(employment.id),
        advances=salary_repo.advances(employment.id),
    )


# --------------------------------------------------------------------------- history of a record
def _log(
    db: Session, record: SalaryRecord, action: RecordAction, by: Role, *, amount: Decimal | None = None, note=None
) -> None:
    """Adds to the caller's transaction."""
    is_transaction = isinstance(record, SalaryTransaction)
    db.add(
        RecordEvent(
            employment_id=record.employment_id,
            transaction_id=record.id if is_transaction else None,
            advance_id=None if is_transaction else record.id,
            action=action.value,
            by_role=by.value,
            amount=amount,
            note=note,
        )
    )


def _events(db: Session, employment_id: uuid.UUID) -> dict[uuid.UUID, list[RecordEvent]]:
    found: dict[uuid.UUID, list[RecordEvent]] = {}
    for event in db.scalars(
        select(RecordEvent).where(RecordEvent.employment_id == employment_id).order_by(RecordEvent.created_at)
    ):
        found.setdefault(event.transaction_id or event.advance_id, []).append(event)
    return found


def _history(record: SalaryRecord, events: list[RecordEvent]) -> list[RecordStep]:
    """From "recorded" to today. Records from before the history was kept get their first and last step."""
    steps = [
        RecordStep(
            action=RecordAction.RECORDED.value,
            by_role=Role.EMPLOYER.value,
            amount=money(record.amount),
            note=None,
            created_at=record.created_at,
        )
    ]
    steps += [
        RecordStep.model_validate(event).model_copy(update={"amount": money(event.amount) if event.amount else None})
        for event in events
    ]
    if record.voided_at is not None and not any(e.action == RecordAction.CANCELLED.value for e in events):
        steps.append(
            RecordStep(
                action=RecordAction.CANCELLED.value,
                by_role=Role.EMPLOYER.value,
                amount=None,
                note=record.void_reason,
                created_at=record.voided_at,
            )
        )
    return steps


# --------------------------------------------------------------------------- validation helpers
def _require_active(employment: Employment) -> None:
    if employment.status != EmploymentStatus.ACTIVE.value:
        raise ConflictError("This employment has ended. New records cannot be added.", code="employment_ended")


def _require_salary_month(employment: Employment, month: date, today: date) -> None:
    if month > month_start(today):
        raise ValidationFailedError(
            "You cannot record salary for a future month. Use an advance instead.", code="future_month"
        )
    if not salary_calc.is_active_month(employment, month, today):
        raise ValidationFailedError("This month is outside the employment period.", code="month_outside_employment")


def _require_not_future(value: date, today: date, label: str) -> None:
    # One day of tolerance for users in other time zones.
    if value > today + timedelta(days=1):
        raise ValidationFailedError(f"The {label} cannot be in the future.", code="future_date")


def _require_within_due(figures: MonthFigures, extra: Decimal) -> None:
    if not figures.salary_set:
        raise ValidationFailedError(
            f"Set the monthly salary for {format_month(figures.month)} first.", code="salary_not_set"
        )
    if figures.settled + extra > figures.due:
        available = max(figures.due - figures.settled, ZERO)
        raise ValidationFailedError(
            f"This is more than the salary still due for {format_month(figures.month)} (Rs. {available}). "
            "Record any extra money as a bonus.",
            code="exceeds_salary_due",
        )


def _employment_link(employment: Employment, for_role: Role) -> str:
    return f"/worker/work/{employment.id}" if for_role is Role.WORKER else f"/employer/workers/{employment.id}"


def _notify_worker(db: Session, employment: Employment, code: str, params: dict) -> None:
    notify(db, employment.worker_id, code, params, _employment_link(employment, Role.WORKER))


def _commit_idempotent(db: Session, finder, reference: uuid.UUID, record):
    """Commit a new money record; if the same client_reference won a race, return that one."""
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        existing = finder(reference)
        if existing is None:
            raise ConflictError("This record conflicts with an existing one.", code="duplicate_record") from exc
        return existing
    db.refresh(record)
    return record


def _replay_transaction(db: Session, employment: Employment, reference: uuid.UUID, kind: TransactionType):
    existing = SalaryRepository(db).transaction_by_reference(employment.id, reference)
    if existing is not None and existing.transaction_type != kind.value:
        raise ConflictError("This form was already used for a different record.", code="duplicate_reference")
    return existing


def _refresh_advance_status(advance: SalaryAdvance, transactions: list[SalaryTransaction]) -> None:
    if advance.status == AdvanceStatus.WAIVED.value:
        return
    recovered = salary_calc.advance_recovered(advance, transactions)
    if recovered <= ZERO:
        advance.status = AdvanceStatus.OUTSTANDING.value
    elif recovered >= money(advance.amount):
        advance.status = AdvanceStatus.RECOVERED.value
    else:
        advance.status = AdvanceStatus.PARTIALLY_RECOVERED.value


# --------------------------------------------------------------------------- salary arrangement
def set_salary(
    db: Session, employer: Profile, employment_id: uuid.UUID, data: SalaryArrangementCreate
) -> SalaryArrangement:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    _require_active(employment)
    today = business_today()
    effective = parse_month(data.effective_month)
    if effective < month_start(employment.start_date):
        raise ValidationFailedError("The salary cannot start before the employment started.", code="before_start")
    if effective > add_months(month_start(today), 12):
        raise ValidationFailedError("Choose a month within the next 12 months.", code="too_far_ahead")

    ledger = load_ledger(db, employment)
    arrangement = SalaryArrangement(
        employment_id=employment.id,
        monthly_amount=data.monthly_amount,
        effective_from=effective,
        notes=data.notes,
        created_by=employer.id,
        created_at=utc_now(),
    )
    # A lower salary must not leave months where more was already paid than is due.
    simulated = Ledger(employment, [*ledger.arrangements, arrangement], ledger.transactions, ledger.advances)
    for month in salary_calc.employment_months(employment, today):
        if month < effective:
            continue
        figures = simulated.month(month, today)
        if figures.settled > figures.due:
            raise ValidationFailedError(
                f"More has already been paid for {format_month(month)} than this salary. "
                "Void the extra payment first or choose a later month.",
                code="salary_below_paid",
            )
    db.add(arrangement)
    # Agreed terms never change silently: the worker is asked to look at them again.
    employment.employer_confirmed_at = utc_now()
    employment.worker_acknowledged_at = None
    _notify_worker(
        db,
        employment,
        "salary_set",
        {"employer_name": employer.full_name, "amount": str(money(data.monthly_amount)), "month": data.effective_month},
    )
    db.commit()
    db.refresh(arrangement)
    return arrangement


# --------------------------------------------------------------------------- payments
def record_payment(db: Session, employer: Profile, employment_id: uuid.UUID, data: PaymentCreate) -> SalaryTransaction:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    existing = _replay_transaction(db, employment, data.client_reference, TransactionType.SALARY_PAYMENT)
    if existing is not None:
        return existing
    today = business_today()
    period = parse_month(data.period_month)
    _require_salary_month(employment, period, today)
    _require_not_future(data.payment_date, today, "payment date")
    if data.payment_date < period:
        raise ValidationFailedError(
            "A payment cannot be dated before its salary month starts. Record it as an advance instead.",
            code="payment_before_period",
        )
    ledger = load_ledger(db, employment)
    _require_within_due(ledger.month(period, today), data.amount)

    txn = SalaryTransaction(
        employment_id=employment.id,
        transaction_type=TransactionType.SALARY_PAYMENT.value,
        amount=data.amount,
        period_month=period,
        transaction_date=data.payment_date,
        payment_method=data.payment_method.value,
        notes=data.notes,
        client_reference=data.client_reference,
        created_by=employer.id,
    )
    db.add(txn)
    _notify_worker(
        db,
        employment,
        "payment_recorded",
        {"employer_name": employer.full_name, "amount": str(money(data.amount)), "month": data.period_month},
    )
    finder = lambda ref: SalaryRepository(db).transaction_by_reference(employment.id, ref)  # noqa: E731
    return _commit_idempotent(db, finder, data.client_reference, txn)


# --------------------------------------------------------------------------- advances
def record_advance(db: Session, employer: Profile, employment_id: uuid.UUID, data: AdvanceCreate) -> SalaryAdvance:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    repo = SalaryRepository(db)
    existing = repo.advance_by_reference(employment.id, data.client_reference)
    if existing is not None:
        return existing
    _require_active(employment)
    _require_not_future(data.given_on, business_today(), "date")
    advance = SalaryAdvance(
        employment_id=employment.id,
        amount=data.amount,
        given_on=data.given_on,
        reason=data.reason,
        status=AdvanceStatus.OUTSTANDING.value,
        client_reference=data.client_reference,
        created_by=employer.id,
    )
    db.add(advance)
    _notify_worker(
        db, employment, "advance_recorded", {"employer_name": employer.full_name, "amount": str(money(data.amount))}
    )
    return _commit_idempotent(
        db, lambda ref: repo.advance_by_reference(employment.id, ref), data.client_reference, advance
    )


def _employer_advance(db: Session, employment: Employment, advance_id: uuid.UUID) -> SalaryAdvance:
    advance = SalaryRepository(db).get_advance(advance_id)
    if advance is None or advance.employment_id != employment.id:
        raise NotFoundError("Advance not found.", code="advance_not_found")
    return advance


def deduct_advance(
    db: Session, employer: Profile, employment_id: uuid.UUID, advance_id: uuid.UUID, data: AdvanceDeductionCreate
) -> SalaryTransaction:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    existing = _replay_transaction(db, employment, data.client_reference, TransactionType.ADVANCE_DEDUCTION)
    if existing is not None:
        return existing
    advance = _employer_advance(db, employment, advance_id)
    if advance.voided_at is not None or advance.status == AdvanceStatus.WAIVED.value:
        raise ConflictError("This advance is closed and cannot be deducted.", code="advance_closed")
    today = business_today()
    period = parse_month(data.period_month)
    _require_salary_month(employment, period, today)
    _require_not_future(data.deduction_date, today, "deduction date")
    if period < month_start(advance.given_on):
        raise ValidationFailedError(
            "An advance can only be deducted from the month it was given or later.", code="deduction_before_advance"
        )
    ledger = load_ledger(db, employment)
    if any(
        t.advance_id == advance.id
        and t.period_month == period
        and t.voided_at is None
        and t.transaction_type == TransactionType.ADVANCE_DEDUCTION.value
        for t in ledger.transactions
    ):
        raise ConflictError(
            f"This advance was already deducted from the salary for {data.period_month}.", code="already_deducted"
        )
    remaining = salary_calc.advance_remaining(advance, ledger.transactions)
    if data.amount > remaining:
        raise ValidationFailedError(
            f"Only Rs. {remaining} of this advance is left to deduct.", code="exceeds_advance_remaining"
        )
    _require_within_due(ledger.month(period, today), data.amount)

    txn = SalaryTransaction(
        employment_id=employment.id,
        transaction_type=TransactionType.ADVANCE_DEDUCTION.value,
        amount=data.amount,
        period_month=period,
        transaction_date=data.deduction_date,
        advance_id=advance.id,
        notes=data.notes,
        client_reference=data.client_reference,
        created_by=employer.id,
    )
    db.add(txn)
    _refresh_advance_status(advance, [*ledger.transactions, txn])
    _notify_worker(
        db,
        employment,
        "advance_deducted",
        {"employer_name": employer.full_name, "amount": str(money(data.amount)), "month": data.period_month},
    )
    finder = lambda ref: SalaryRepository(db).transaction_by_reference(employment.id, ref)  # noqa: E731
    return _commit_idempotent(db, finder, data.client_reference, txn)


def waive_advance(db: Session, employer: Profile, employment_id: uuid.UUID, advance_id: uuid.UUID) -> SalaryAdvance:
    """The employer forgives what is left of an advance. Recovered parts stay recorded."""
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    advance = _employer_advance(db, employment, advance_id)
    if advance.voided_at is not None or advance.status in (AdvanceStatus.WAIVED.value, AdvanceStatus.RECOVERED.value):
        raise ConflictError("This advance is already closed.", code="advance_closed")
    advance.status = AdvanceStatus.WAIVED.value
    _log(db, advance, RecordAction.WAIVED, Role.EMPLOYER)
    _notify_worker(
        db, employment, "advance_waived", {"employer_name": employer.full_name, "amount": str(money(advance.amount))}
    )
    db.commit()
    db.refresh(advance)
    return advance


def void_advance(
    db: Session, employer: Profile, employment_id: uuid.UUID, advance_id: uuid.UUID, data: VoidRequest
) -> SalaryAdvance:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    advance = _employer_advance(db, employment, advance_id)
    if advance.voided_at is not None:
        raise ConflictError("This advance is already voided.", code="already_voided")
    ledger = load_ledger(db, employment)
    if salary_calc.advance_recovered(advance, ledger.transactions) > ZERO:
        raise ConflictError("Void the deductions of this advance first.", code="advance_has_deductions")
    advance.voided_at = utc_now()
    advance.void_reason = data.reason
    _log(db, advance, RecordAction.CANCELLED, Role.EMPLOYER, note=data.reason)
    _notify_worker(
        db, employment, "record_voided", {"employer_name": employer.full_name, "amount": str(money(advance.amount))}
    )
    db.commit()
    db.refresh(advance)
    return advance


# --------------------------------------------------------------------------- bonuses & adjustments
def record_bonus(db: Session, employer: Profile, employment_id: uuid.UUID, data: BonusCreate) -> SalaryTransaction:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    existing = _replay_transaction(db, employment, data.client_reference, TransactionType.BONUS)
    if existing is not None:
        return existing
    today = business_today()
    _require_not_future(data.bonus_date, today, "bonus date")
    if data.bonus_date < employment.start_date:
        raise ValidationFailedError("The bonus date is before the employment started.", code="before_start")
    txn = SalaryTransaction(
        employment_id=employment.id,
        transaction_type=TransactionType.BONUS.value,
        amount=data.amount,
        period_month=month_start(data.bonus_date),
        transaction_date=data.bonus_date,
        payment_method=data.payment_method.value if data.payment_method else None,
        reason=data.reason,
        notes=data.notes,
        client_reference=data.client_reference,
        created_by=employer.id,
    )
    db.add(txn)
    _notify_worker(
        db, employment, "bonus_recorded", {"employer_name": employer.full_name, "amount": str(money(data.amount))}
    )
    finder = lambda ref: SalaryRepository(db).transaction_by_reference(employment.id, ref)  # noqa: E731
    return _commit_idempotent(db, finder, data.client_reference, txn)


def record_adjustment(
    db: Session, employer: Profile, employment_id: uuid.UUID, data: AdjustmentCreate
) -> SalaryTransaction:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    existing = _replay_transaction(db, employment, data.client_reference, TransactionType.ADJUSTMENT)
    if existing is not None:
        return existing
    if data.amount == 0:
        raise ValidationFailedError("An adjustment cannot be zero.", code="zero_adjustment")
    today = business_today()
    period = parse_month(data.period_month)
    _require_salary_month(employment, period, today)
    figures = load_ledger(db, employment).month(period, today)
    if not figures.salary_set:
        raise ValidationFailedError(f"Set the monthly salary for {data.period_month} first.", code="salary_not_set")
    new_due = figures.due + data.amount
    if new_due < ZERO:
        raise ValidationFailedError("The salary due for a month cannot go below zero.", code="negative_due")
    if new_due < figures.settled:
        raise ValidationFailedError(
            "More has already been paid for this month than the adjusted salary. Void a payment first.",
            code="adjustment_below_paid",
        )
    txn = SalaryTransaction(
        employment_id=employment.id,
        transaction_type=TransactionType.ADJUSTMENT.value,
        amount=data.amount,
        period_month=period,
        transaction_date=today,
        reason=data.reason,
        notes=data.notes,
        client_reference=data.client_reference,
        created_by=employer.id,
    )
    db.add(txn)
    _notify_worker(
        db,
        employment,
        "adjustment_recorded",
        {"employer_name": employer.full_name, "amount": str(money(data.amount)), "month": data.period_month},
    )
    finder = lambda ref: SalaryRepository(db).transaction_by_reference(employment.id, ref)  # noqa: E731
    return _commit_idempotent(db, finder, data.client_reference, txn)


def record_overtime(
    db: Session, employer: Profile, employment_id: uuid.UUID, data: OvertimeCreate
) -> SalaryTransaction:
    """Extra hours: hours x rate is added to what is due for the month."""
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    existing = _replay_transaction(db, employment, data.client_reference, TransactionType.OVERTIME)
    if existing is not None:
        return existing
    today = business_today()
    period = parse_month(data.period_month)
    _require_salary_month(employment, period, today)
    if not load_ledger(db, employment).month(period, today).salary_set:
        raise ValidationFailedError(f"Set the monthly salary for {data.period_month} first.", code="salary_not_set")
    amount = (data.hours * data.hourly_rate).quantize(salary_calc.CENT, rounding=ROUND_HALF_UP)
    if amount <= ZERO:
        raise ValidationFailedError("Enter an amount greater than 0.", code="amount_too_small")
    txn = SalaryTransaction(
        employment_id=employment.id,
        transaction_type=TransactionType.OVERTIME.value,
        amount=amount,
        period_month=period,
        transaction_date=today,
        hours=data.hours,
        hourly_rate=data.hourly_rate,
        reason=data.reason,
        notes=data.notes,
        client_reference=data.client_reference,
        created_by=employer.id,
    )
    db.add(txn)
    _notify_worker(
        db,
        employment,
        "overtime_recorded",
        {"employer_name": employer.full_name, "amount": str(amount), "month": data.period_month},
    )
    finder = lambda ref: SalaryRepository(db).transaction_by_reference(employment.id, ref)  # noqa: E731
    return _commit_idempotent(db, finder, data.client_reference, txn)


def _employer_transaction(db: Session, employment: Employment, transaction_id: uuid.UUID) -> SalaryTransaction:
    txn = SalaryRepository(db).get_transaction(transaction_id)
    if txn is None or txn.employment_id != employment.id:
        raise NotFoundError("Record not found.", code="record_not_found")
    if txn.voided_at is not None:
        raise ConflictError("This record is already voided.", code="already_voided")
    return txn


def void_transaction(
    db: Session, employer: Profile, employment_id: uuid.UUID, transaction_id: uuid.UUID, data: VoidRequest
) -> SalaryTransaction:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    txn = _employer_transaction(db, employment, transaction_id)
    ledger = load_ledger(db, employment)
    today = business_today()
    adds_to_salary = txn.transaction_type in (TransactionType.ADJUSTMENT.value, TransactionType.OVERTIME.value)
    if adds_to_salary and money(txn.amount) > ZERO:
        figures = ledger.month(txn.period_month, today)
        if figures.due - money(txn.amount) < figures.settled:
            raise ConflictError(
                "Payments for this month depend on this record. Void a payment first.", code="adjustment_in_use"
            )
    txn.voided_at = utc_now()
    txn.void_reason = data.reason
    _log(db, txn, RecordAction.CANCELLED, Role.EMPLOYER, note=data.reason)
    if txn.advance_id is not None:
        advance = SalaryRepository(db).get_advance(txn.advance_id)
        if advance is not None:
            _refresh_advance_status(advance, ledger.transactions)
    _notify_worker(
        db, employment, "record_voided", {"employer_name": employer.full_name, "amount": str(money(txn.amount))}
    )
    db.commit()
    db.refresh(txn)
    return txn


def correct_payment(
    db: Session, employer: Profile, employment_id: uuid.UUID, transaction_id: uuid.UUID, data: RecordCorrection
) -> SalaryTransaction:
    """The amount was wrong: cancel the payment or bonus and record the right amount, both or neither.

    If it is the amount that the worker said they got, the worker does not have to confirm it again.
    """
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    finder = lambda ref: SalaryRepository(db).transaction_by_reference(employment.id, ref)  # noqa: E731
    if (existing := finder(data.client_reference)) is not None:
        return existing
    old = _employer_transaction(db, employment, transaction_id)
    if old.transaction_type not in (TransactionType.SALARY_PAYMENT.value, TransactionType.BONUS.value):
        raise ConflictError("Cancel this record and write down a new one.", code="correction_not_possible")
    if money(old.amount) == data.amount:
        raise ValidationFailedError("This amount is recorded already.", code="same_amount")
    old.voided_at = utc_now()
    old.void_reason = "Corrected"
    _log(db, old, RecordAction.CANCELLED, Role.EMPLOYER, note=old.void_reason)
    db.flush()
    if old.transaction_type == TransactionType.SALARY_PAYMENT.value:
        _require_within_due(load_ledger(db, employment).month(old.period_month, business_today()), data.amount)
    agreed = old.worker_amount is not None and money(old.worker_amount) == data.amount
    new = SalaryTransaction(
        id=uuid.uuid4(),
        employment_id=employment.id,
        transaction_type=old.transaction_type,
        amount=data.amount,
        period_month=old.period_month,
        transaction_date=old.transaction_date,
        payment_method=old.payment_method,
        reason=old.reason,
        notes=old.notes,
        client_reference=data.client_reference,
        created_by=employer.id,
        worker_status=(WorkerResponse.ACKNOWLEDGED if agreed else WorkerResponse.PENDING).value,
        worker_responded_at=old.worker_responded_at if agreed else None,
    )
    db.add(new)
    db.flush()
    if agreed:
        _log(db, new, RecordAction.CONFIRMED, Role.WORKER, amount=data.amount)
    _notify_worker(
        db,
        employment,
        "record_corrected",
        {"employer_name": employer.full_name, "amount": str(money(data.amount))},
    )
    return _commit_idempotent(db, finder, data.client_reference, new)


def reply(
    db: Session, employer: Profile, employment_id: uuid.UUID, kind: str, record_id: uuid.UUID, data: RecordReply
) -> SalaryRecord:
    """The household checked a record the worker does not agree with, and explains it."""
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    if kind == "transactions":
        record = _employer_transaction(db, employment, record_id)
    else:
        record = _employer_advance(db, employment, record_id)
    if record.voided_at is not None:
        raise ConflictError("This record is already voided.", code="already_voided")
    if record.worker_status != WorkerResponse.DISPUTED.value:
        raise ConflictError("The worker did not question this record.", code="record_not_disputed")
    record.employer_reply = data.reply
    record.employer_replied_at = utc_now()
    _log(db, record, RecordAction.REPLIED, Role.EMPLOYER, note=data.reply)
    _notify_worker(db, employment, "record_answered", {"employer_name": employer.full_name})
    db.commit()
    db.refresh(record)
    return record


# --------------------------------------------------------------------------- worker response
def respond(db: Session, worker: Profile, kind: str, record_id: uuid.UUID, data: WorkerResponseRequest) -> SalaryRecord:
    repo = SalaryRepository(db)
    record = repo.get_transaction(record_id) if kind == "transactions" else repo.get_advance(record_id)
    employment = EmploymentRepository(db).get_employment(record.employment_id) if record else None
    if record is None or employment is None or employment.worker_id != worker.id:
        raise NotFoundError("Record not found.", code="record_not_found")
    if record.voided_at is not None:
        raise ConflictError("This record was voided by the employer.", code="already_voided")
    if data.received_amount is not None and data.received_amount == money(record.amount):
        raise ValidationFailedError(
            "This is the recorded amount. If it is right, confirm the record.", code="same_amount"
        )
    disputed = data.response == WorkerResponse.DISPUTED.value
    if data.response == record.worker_status and not disputed:
        return record  # a second tap on a slow phone
    record.worker_status = WorkerResponse(data.response).value
    record.worker_note = data.note
    record.worker_amount = data.received_amount
    record.worker_responded_at = utc_now()
    record.employer_reply = record.employer_replied_at = None  # the earlier answer stays in the history
    action = RecordAction.DISPUTED if disputed else RecordAction.CONFIRMED
    _log(db, record, action, Role.WORKER, amount=data.received_amount, note=data.note)
    if disputed:
        notify(
            db,
            employment.employer_id,
            "record_disputed",
            {"worker_name": worker.full_name, "amount": str(money(record.amount))},
            _employment_link(employment, Role.EMPLOYER),
        )
    db.commit()
    db.refresh(record)
    return record


# --------------------------------------------------------------------------- read models
def _worker_amount(record: SalaryRecord) -> Decimal | None:
    return None if record.worker_amount is None else money(record.worker_amount)


def transaction_out(txn: SalaryTransaction, events: list[RecordEvent] | None = None) -> TransactionOut:
    out = TransactionOut.model_validate(txn)
    return out.model_copy(
        update={
            "amount": money(txn.amount),
            "worker_amount": _worker_amount(txn),
            "history": _history(txn, events or []),
        }
    )


def advance_out(
    advance: SalaryAdvance, transactions: list[SalaryTransaction], events: list[RecordEvent] | None = None
) -> AdvanceOut:
    return AdvanceOut(
        id=advance.id,
        employment_id=advance.employment_id,
        amount=money(advance.amount),
        given_on=advance.given_on,
        reason=advance.reason,
        status=advance.status,
        recovered=salary_calc.advance_recovered(advance, transactions),
        remaining=salary_calc.advance_remaining(advance, transactions),
        worker_status=advance.worker_status,
        worker_note=advance.worker_note,
        worker_amount=_worker_amount(advance),
        worker_responded_at=advance.worker_responded_at,
        employer_reply=advance.employer_reply,
        employer_replied_at=advance.employer_replied_at,
        voided_at=advance.voided_at,
        void_reason=advance.void_reason,
        created_at=advance.created_at,
        history=_history(advance, events or []),
    )


def month_summary(figures: MonthFigures) -> MonthSummary:
    return MonthSummary(**figures.as_dict())


def employment_overview(db: Session, profile: Profile, employment_id: uuid.UUID) -> EmploymentSalaryOverview:
    employment = get_party_employment(db, profile, employment_id)
    ledger = load_ledger(db, employment)
    today = business_today()
    events = _events(db, employment.id)
    months = list(reversed(salary_calc.employment_months(employment, today)))[:HISTORY_MONTHS]
    return EmploymentSalaryOverview(
        employment_id=employment.id,
        viewer_role=viewer_role(profile, employment).value,
        current_salary=current_salary(employment, ledger.arrangements),
        total_outstanding=ledger.total_outstanding(today),
        total_to_receive=ledger.total_to_receive(today),
        advance_balance=ledger.advance_balance(),
        months=[month_summary(ledger.month(m, today)) for m in months],
        transactions=[transaction_out(t, events.get(t.id)) for t in ledger.transactions],
        advances=[advance_out(a, ledger.transactions, events.get(a.id)) for a in ledger.advances],
    )


def _consolidated(db: Session, employments: list[Employment], month: date, viewer: Role) -> ConsolidatedMonth:
    salary_repo = SalaryRepository(db)
    ids = [e.id for e in employments]
    arrangements, transactions, advances = (
        salary_repo.arrangements_for(ids),
        salary_repo.transactions_for(ids),
        salary_repo.advances_for(ids),
    )
    repo = EmploymentRepository(db)
    today = business_today()
    rows: list[HouseholdMonthRow] = []
    totals = {key: ZERO for key in MonthTotals.model_fields}
    for employment in employments:
        ledger = Ledger(
            employment,
            [a for a in arrangements if a.employment_id == employment.id],
            [t for t in transactions if t.employment_id == employment.id],
            [a for a in advances if a.employment_id == employment.id],
        )
        figures = ledger.month(month, today)
        has_records = figures.bonuses or figures.advances_given or figures.payments or figures.advance_deductions
        if not figures.active and not has_records:
            continue
        if viewer is Role.WORKER:
            employer_profile, employer, _ = repo.employer_party(employment.employer_id)
            counterpart, household = employer_profile.full_name, employer.household_name
        else:
            worker_profile, _ = repo.worker_party(employment.worker_id)
            counterpart, household = worker_profile.full_name, None
        outstanding_all, to_receive_all = ledger.total_outstanding(today), ledger.total_to_receive(today)
        rows.append(
            HouseholdMonthRow(
                employment_id=employment.id,
                status=employment.status,
                counterpart_name=counterpart,
                household_name=household,
                work_description=employment.work_description,
                summary=month_summary(figures),
                total_outstanding=outstanding_all,
                total_to_receive=to_receive_all,
            )
        )
        for key, value in figures.as_dict().items():
            if key in totals:
                totals[key] += value
        totals["total_outstanding_all_months"] += outstanding_all
        totals["total_to_receive_all_months"] += to_receive_all
    return ConsolidatedMonth(month=format_month(month), rows=rows, totals=MonthTotals(**totals))


def worker_month(db: Session, worker: Profile, month: date) -> ConsolidatedMonth:
    """All households of this worker. Each employer only ever sees their own row elsewhere."""
    return _consolidated(db, EmploymentRepository(db).employments_for_worker(worker.id), month, Role.WORKER)


def employer_month(db: Session, employer: Profile, month: date) -> ConsolidatedMonth:
    return _consolidated(db, EmploymentRepository(db).employments_for_employer(employer.id), month, Role.EMPLOYER)


def statement(db: Session, profile: Profile, employment_id: uuid.UUID, month: date) -> SalaryStatement:
    employment = get_party_employment(db, profile, employment_id)
    repo = EmploymentRepository(db)
    worker_profile, _ = repo.worker_party(employment.worker_id)
    employer_profile, employer, _ = repo.employer_party(employment.employer_id)
    ledger = load_ledger(db, employment)
    today = business_today()
    return SalaryStatement(
        reference=f"{reference_for('SAL', employment.id)}-{format_month(month)}",
        generated_at=utc_now(),
        month=format_month(month),
        worker_name=worker_profile.full_name,
        worker_phone=worker_profile.phone,
        employer_name=employer_profile.full_name,
        household_name=employer.household_name,
        household_address=employer.household_address,
        work_description=employment.work_description,
        employment_status=employment.status,
        summary=month_summary(ledger.month(month, today)),
        transactions=[transaction_out(t) for t in ledger.transactions if t.period_month == month],
        advances_given=[
            advance_out(a, ledger.transactions) for a in ledger.advances if month_start(a.given_on) == month
        ],
        advance_balance=ledger.advance_balance(),
        total_outstanding_all_months=ledger.total_outstanding(today),
    )


RESPONSE_LABELS = {
    "pending": "waiting for the worker",
    "acknowledged": "confirmed by the worker",
    "disputed": "the worker does not agree",
}
TYPE_LABELS = {
    "salary_payment": "Salary payment",
    "advance_deduction": "Advance deducted from salary",
    "bonus": "Bonus (not part of salary)",
    "adjustment": "Adjustment",
    "overtime": "Overtime",
}


def _response_text(record: TransactionOut | AdvanceOut) -> str:
    text = RESPONSE_LABELS[record.worker_status]
    return f"{text} (says {record.worker_amount:.2f} arrived)" if record.worker_amount is not None else text


def _overtime_text(txn: TransactionOut) -> str | None:
    if txn.hours is None:
        return None
    return f"{txn.hours.normalize():f} hours x {txn.hourly_rate:.2f}"  # 2 hours, 1.5 hours


def statement_csv(data: SalaryStatement) -> str:
    """CSV version of the monthly statement."""
    rows: list[list[object]] = []
    s = data.summary
    rows.append(["BenefitShare monthly salary statement"])
    rows.append(["Reference", data.reference])
    rows.append(["Month", data.month])
    rows.append(["Worker", data.worker_name])
    rows.append(["Employer", data.employer_name])
    rows.append(["Household", data.household_name or ""])
    rows.append(["Work", data.work_description])
    rows.append([])
    rows.append(["Item", "Amount (INR)"])
    for label, value in [
        ("Agreed monthly salary", s.agreed_salary),
        ("Adjustments", s.adjustments),
        ("Overtime", s.overtime),
        ("Salary due", s.due),
        ("Salary payments recorded by the household", s.payments),
        ("Salary payments confirmed by the worker", s.confirmed),
        ("Advance deducted", s.advance_deductions),
        ("Outstanding salary", s.outstanding),
        ("Bonuses (separate from salary)", s.bonuses),
        ("Advances given this month", s.advances_given),
        ("Advance balance still to recover", data.advance_balance),
        ("Outstanding salary, all months", data.total_outstanding_all_months),
    ]:
        rows.append([label, f"{value:.2f}"])
    rows.append([])
    rows.append(["Date", "Type", "Amount (INR)", "Method", "Reason / notes", "Worker response", "Voided"])
    for txn in data.transactions:
        rows.append(
            [
                txn.transaction_date.isoformat(),
                TYPE_LABELS.get(txn.transaction_type, txn.transaction_type),
                f"{txn.amount:.2f}",
                txn.payment_method or "",
                " ".join(filter(None, [_overtime_text(txn), txn.reason, txn.notes])),
                _response_text(txn),
                f"yes: {txn.void_reason}" if txn.voided_at else "",
            ]
        )
    for advance in data.advances_given:
        rows.append(
            [
                advance.given_on.isoformat(),
                "Advance given",
                f"{advance.amount:.2f}",
                "",
                advance.reason or "",
                _response_text(advance),
                f"yes: {advance.void_reason}" if advance.voided_at else "",
            ]
        )
    return csv_text(rows)
