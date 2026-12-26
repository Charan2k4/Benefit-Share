"""Pure salary arithmetic. No database access, so it is easy to test and audit.

For one employment and one salary month M:

    agreed_salary      = monthly amount of the arrangement in force for M
                         (latest effective_from <= M; ties: newest row), or 0 if none
    adjustments        = sum of non-voided 'adjustment' rows for M (signed)
    overtime           = sum of non-voided 'overtime' rows for M (hours x hourly rate)
    due                = agreed_salary + adjustments + overtime
    payments           = sum of non-voided 'salary_payment' rows for M
    advance_deductions = sum of non-voided 'advance_deduction' rows for M
    outstanding        = max(due - payments - advance_deductions, 0)

What the household wrote down is not proof that the money arrived, so the
worker's side is counted separately:

    confirmed          = payments the worker confirmed. If the worker says "I got a
                         different amount", that amount counts (never more than recorded)
    waiting            = payments the worker has not answered yet
    to_receive         = max(due - confirmed - advance_deductions, 0)

    bonuses            = sum of non-voided 'bonus' rows for M     (NOT part of salary)
    advances_given     = advances handed over during M            (shown, not deducted)
    total_received     = payments + bonuses + advances_given      (cash the worker got in M)

Example from the specification: agreed 5000, payment 2000, advance deducted
1000 -> outstanding 2000.

A month counts only while the employment is active: from the start month to
the end month (or the current month for an active employment). The full
monthly salary applies to the first and last month; part-month differences
are recorded as adjustments, so nothing is pro-rated silently.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.core.constants import TransactionType, WorkerResponse
from app.core.dates import format_month, month_range, month_start
from app.models import Employment, SalaryAdvance, SalaryArrangement, SalaryTransaction

ZERO = Decimal("0.00")
CENT = Decimal("0.01")


def money(value: Decimal | int | float | str | None) -> Decimal:
    """Normalise to 2 decimal places (SQLite returns floats in tests)."""
    if value is None:
        return ZERO
    return Decimal(str(value)).quantize(CENT)


@dataclass(frozen=True)
class MonthFigures:
    month: date
    active: bool
    salary_set: bool
    agreed_salary: Decimal
    adjustments: Decimal
    overtime: Decimal
    due: Decimal
    payments: Decimal
    advance_deductions: Decimal
    outstanding: Decimal
    bonuses: Decimal
    advances_given: Decimal
    confirmed: Decimal
    waiting: Decimal

    @property
    def total_received(self) -> Decimal:
        return self.payments + self.bonuses + self.advances_given

    @property
    def to_receive(self) -> Decimal:
        """Salary the worker has not confirmed as received, whatever was written down."""
        return max(self.due - self.confirmed - self.advance_deductions, ZERO)

    @property
    def settled(self) -> Decimal:
        """Salary already covered for the month (cash paid + advance recovered)."""
        return self.payments + self.advance_deductions

    def as_dict(self) -> dict:
        return {
            "month": format_month(self.month),
            "active": self.active,
            "salary_set": self.salary_set,
            "agreed_salary": self.agreed_salary,
            "adjustments": self.adjustments,
            "overtime": self.overtime,
            "due": self.due,
            "payments": self.payments,
            "advance_deductions": self.advance_deductions,
            "outstanding": self.outstanding,
            "bonuses": self.bonuses,
            "advances_given": self.advances_given,
            "total_received": self.total_received,
            "confirmed": self.confirmed,
            "waiting": self.waiting,
            "to_receive": self.to_receive,
        }


def received_by_worker(record: SalaryTransaction | SalaryAdvance) -> Decimal:
    """How much of a recorded amount really arrived, in the worker's own words."""
    if record.voided_at is not None:
        return ZERO
    if record.worker_status == WorkerResponse.ACKNOWLEDGED.value:
        return money(record.amount)
    if record.worker_status == WorkerResponse.DISPUTED.value and record.worker_amount is not None:
        return min(money(record.worker_amount), money(record.amount))
    return ZERO


def arrangement_for_month(arrangements: Iterable[SalaryArrangement], month: date) -> SalaryArrangement | None:
    best: SalaryArrangement | None = None
    for arrangement in arrangements:
        if arrangement.effective_from > month:
            continue
        if best is None or (arrangement.effective_from, arrangement.created_at) > (
            best.effective_from,
            best.created_at,
        ):
            best = arrangement
    return best


def salary_for_month(arrangements: Iterable[SalaryArrangement], month: date) -> Decimal | None:
    arrangement = arrangement_for_month(arrangements, month)
    return money(arrangement.monthly_amount) if arrangement else None


def employment_months(employment: Employment, today: date) -> list[date]:
    """Salary months of an employment up to today (empty if it starts in the future)."""
    return month_range(employment.start_date, last_salary_day(employment, today))


def last_salary_day(employment: Employment, today: date) -> date:
    """Salary accrues up to the end date of an ended employment, never beyond today."""
    return min(employment.end_date or today, today)


def is_active_month(employment: Employment, month: date, today: date) -> bool:
    return month_start(employment.start_date) <= month <= month_start(last_salary_day(employment, today))


def compute_month(
    employment: Employment,
    month: date,
    arrangements: list[SalaryArrangement],
    transactions: Iterable[SalaryTransaction],
    advances: Iterable[SalaryAdvance],
    today: date,
) -> MonthFigures:
    active = is_active_month(employment, month, today)
    agreed = salary_for_month(arrangements, month) if active else None
    sums = {t.value: ZERO for t in TransactionType}
    confirmed = waiting = ZERO
    for txn in transactions:
        if txn.voided_at is None and txn.period_month == month:
            sums[txn.transaction_type] += money(txn.amount)
            if txn.transaction_type == TransactionType.SALARY_PAYMENT.value:
                confirmed += received_by_worker(txn)
                if txn.worker_status == WorkerResponse.PENDING.value:
                    waiting += money(txn.amount)
    advances_given = sum(
        (money(a.amount) for a in advances if a.voided_at is None and month_start(a.given_on) == month), ZERO
    )
    agreed_value = agreed if agreed is not None else ZERO
    adjustments = sums[TransactionType.ADJUSTMENT.value]
    overtime = sums[TransactionType.OVERTIME.value]
    due = agreed_value + adjustments + overtime
    payments = sums[TransactionType.SALARY_PAYMENT.value]
    deductions = sums[TransactionType.ADVANCE_DEDUCTION.value]
    return MonthFigures(
        month=month,
        active=active,
        salary_set=agreed is not None,
        agreed_salary=agreed_value,
        adjustments=adjustments,
        overtime=overtime,
        due=due,
        payments=payments,
        advance_deductions=deductions,
        outstanding=max(due - payments - deductions, ZERO),
        bonuses=sums[TransactionType.BONUS.value],
        advances_given=advances_given,
        confirmed=confirmed,
        waiting=waiting,
    )


def advance_recovered(advance: SalaryAdvance, transactions: Iterable[SalaryTransaction]) -> Decimal:
    return sum(
        (
            money(t.amount)
            for t in transactions
            if t.voided_at is None
            and t.transaction_type == TransactionType.ADVANCE_DEDUCTION.value
            and t.advance_id == advance.id
        ),
        ZERO,
    )


def advance_remaining(advance: SalaryAdvance, transactions: Iterable[SalaryTransaction]) -> Decimal:
    """What is still to be recovered (0 if voided or waived)."""
    if advance.voided_at is not None or advance.status == "waived":
        return ZERO
    return max(money(advance.amount) - advance_recovered(advance, transactions), ZERO)
