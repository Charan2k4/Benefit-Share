"""The worker's money plan: what came in, what went out, what is put aside.

* Money from households comes from the salary records and is never typed again.
  It counts on the day it was paid, and only as much as the worker confirmed:
  a payment written down by a household is not proof that the money arrived.
  What waits for the worker's answer is shown apart.
* Voluntary help from households (assistance.py) counts too, on its own line.
* Expenses and other income are written down by the worker.
* Nothing here is visible to employers, societies or agencies.
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import TransactionType, WorkerResponse
from app.core.dates import add_months, business_today, format_month, month_end, month_start
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import (
    AssistanceContribution,
    Employment,
    MoneyEntry,
    Profile,
    SalaryAdvance,
    SalaryTransaction,
    SavingsEntry,
    SavingsGoal,
    WorkerProfile,
)
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.repositories.salary import SalaryRepository
from app.schemas.planning import (
    CategoryTotal,
    ExpensesOut,
    HouseholdIncome,
    IncomeOut,
    MoneyEntryCreate,
    MoneyEntryOut,
    MoneyEntryValues,
    MoneyPlan,
    SavingsEntryCreate,
    SavingsEntryOut,
    SavingsGoalOut,
    SavingsGoalSave,
    SavingsOut,
    Suggestion,
    TrendMonth,
)
from app.services import assistance
from app.services.placement_events import household_label
from app.services.records import require_recent, save_once
from app.services.salary_calc import ZERO, money, received_by_worker

TREND_MONTHS = 6
NEWEST_ENTRIES = 10
MAX_OPEN_GOALS = 10
# Suggestions look at the last complete months and at a reserve for this many months.
AVERAGE_MONTHS = 3
RESERVE_MONTHS = 3

# A deduction moves no money: that part of the salary was paid earlier, as an advance.
_CASH = (TransactionType.SALARY_PAYMENT.value, TransactionType.BONUS.value)


@dataclass
class _Month:
    households: dict[uuid.UUID, Decimal] = field(default_factory=lambda: defaultdict(lambda: ZERO))
    help: Decimal = ZERO
    other: Decimal = ZERO
    waiting: Decimal = ZERO
    disputed: Decimal = ZERO
    expenses: dict[str, Decimal] = field(default_factory=lambda: defaultdict(lambda: ZERO))

    def arrived(self, record: SalaryTransaction | SalaryAdvance | AssistanceContribution) -> Decimal:
        """What the worker confirmed. Notes the rest as waiting for an answer, or as not agreed."""
        confirmed = received_by_worker(record)
        if record.worker_status == WorkerResponse.PENDING.value:
            self.waiting += money(record.amount)
        else:
            self.disputed += money(record.amount) - confirmed
        return confirmed

    @property
    def income(self) -> Decimal:
        return sum(self.households.values(), self.help + self.other)

    @property
    def spent(self) -> Decimal:
        return sum(self.expenses.values(), ZERO)


def _months(
    db: Session, worker: Profile, jobs: list[Employment], entries: Iterable[MoneyEntry], first: date, last: date
) -> dict[date, _Month]:
    """Every month from `first` to `last` (both are first days of a month)."""
    months: dict[date, _Month] = {}
    month = first
    while month <= last:
        months[month] = _Month()
        month = add_months(month, 1)

    salary = SalaryRepository(db)
    ids = [job.id for job in jobs]
    paid = [(t, t.transaction_date) for t in salary.transactions_for(ids) if t.transaction_type in _CASH]
    paid += [(a, a.given_on) for a in salary.advances_for(ids)]
    for record, day in paid:
        target = months.get(month_start(day))
        if target is None or record.voided_at is not None:
            continue
        if arrived := target.arrived(record):
            target.households[record.employment_id] += arrived

    for gift in assistance.received(db, worker.id):
        target = months.get(month_start(gift.given_on))
        if target is None:
            continue
        target.help += target.arrived(gift)

    for entry in entries:
        target = months.get(month_start(entry.entry_date))
        if target is None:
            continue
        if entry.kind == "income":
            target.other += money(entry.amount)
        else:
            target.expenses[entry.category] += money(entry.amount)
    return months


# --------------------------------------------------------------------------- savings
def _goals(db: Session, worker: Profile) -> list[SavingsGoal]:
    return list(
        db.scalars(select(SavingsGoal).where(SavingsGoal.worker_id == worker.id).order_by(SavingsGoal.created_at))
    )


def _savings_entries(db: Session, worker: Profile) -> list[SavingsEntry]:
    return list(
        db.scalars(
            select(SavingsEntry)
            .where(SavingsEntry.worker_id == worker.id)
            .order_by(SavingsEntry.entry_date.desc(), SavingsEntry.created_at.desc())
        )
    )


def _saved(entries: Iterable[SavingsEntry], goal_id: uuid.UUID | None) -> Decimal:
    return sum((money(entry.amount) for entry in entries if entry.goal_id == goal_id), ZERO)


def _savings(goals: list[SavingsGoal], entries: list[SavingsEntry]) -> SavingsOut:
    open_goals = []
    for goal in goals:
        saved = _saved(entries, goal.id)
        if goal.closed_at is None:
            target = money(goal.target_amount)
            open_goals.append(
                SavingsGoalOut(
                    id=goal.id,
                    name=goal.name,
                    target_amount=target,
                    target_date=goal.target_date,
                    saved=saved,
                    reached=saved >= target,
                )
            )
    return SavingsOut(
        total=sum((money(entry.amount) for entry in entries), ZERO),
        without_goal=_saved(entries, None),
        goals=open_goals,
        entries=[SavingsEntryOut.model_validate(entry, from_attributes=True) for entry in entries[:NEWEST_ENTRIES]],
    )


# --------------------------------------------------------------------------- suggestions
def _whole(amount: Decimal, rounding: str = ROUND_FLOOR) -> str:
    """Whole tens of rupees: an average to the paisa would look more exact than it is."""
    return str(money((amount / 10).to_integral_value(rounding) * 10))


def _months_until(day: date, today: date) -> int:
    return max((day.year - today.year) * 12 + day.month - today.month, 1)


def suggestions(months: dict[date, _Month], savings: SavingsOut, today: date) -> list[Suggestion]:
    """Simple arithmetic on complete months in which the worker wrote down expenses."""
    found = []
    this_month = month_start(today)
    recent = [months[add_months(this_month, -back)] for back in reversed(range(1, TREND_MONTHS))]
    complete = [month for month in recent if month.spent > ZERO][-AVERAGE_MONTHS:]
    if not complete:
        found.append(Suggestion(code="write_expenses"))
    else:
        spent = sum((m.spent for m in complete), ZERO) / len(complete)
        left = sum((m.income for m in complete), ZERO) / len(complete) - spent
        if left >= 10:
            found.append(Suggestion(code="left_each_month", params={"amount": _whole(left)}))
        elif left <= -10:
            found.append(Suggestion(code="spent_more", params={"amount": _whole(-left)}))
        reserve = spent * RESERVE_MONTHS
        if savings.total < reserve:
            params = {"amount": _whole(reserve, ROUND_CEILING), "saved_amount": str(savings.total)}
            found.append(Suggestion(code="reserve", params=params))
        else:
            found.append(Suggestion(code="reserve_ready"))
    for goal in savings.goals:
        if goal.target_date and goal.target_date > today and not goal.reached:
            each = (goal.target_amount - goal.saved) / _months_until(goal.target_date, today)
            params = {
                "goal": goal.name,
                "amount": _whole(each, ROUND_CEILING),
                "target_date": goal.target_date.isoformat(),
            }
            found.append(Suggestion(code="goal_each_month", params=params))
    return found


# --------------------------------------------------------------------------- the plan
def plan(db: Session, worker: Profile, month: date) -> MoneyPlan:
    today = business_today()
    this_month = month_start(today)
    # The trend ends with the chosen month; suggestions always look at the last complete months.
    first = add_months(min(month, this_month), -(TREND_MONTHS - 1))
    last = max(month, this_month)
    jobs = EmploymentRepository(db).employments_for_worker(worker.id)
    entries = list(
        db.scalars(
            select(MoneyEntry)
            .where(MoneyEntry.worker_id == worker.id, MoneyEntry.entry_date.between(first, month_end(last)))
            .order_by(MoneyEntry.entry_date.desc(), MoneyEntry.created_at.desc())
        )
    )
    months = _months(db, worker, jobs, entries, first, last)
    chosen = months[month]
    saved = _savings_entries(db, worker)
    savings = _savings(_goals(db, worker), saved)
    return MoneyPlan(
        month=format_month(month),
        income=IncomeOut(
            households=[
                HouseholdIncome(
                    employment_id=job.id, name=household_label(db, job.employer_id), amount=chosen.households[job.id]
                )
                for job in jobs
                if job.id in chosen.households
            ],
            help=chosen.help,
            other=chosen.other,
            total=chosen.income,
            waiting=chosen.waiting,
            disputed=chosen.disputed,
        ),
        expenses=ExpensesOut(
            categories=[
                CategoryTotal(category=category, amount=amount)
                for category, amount in sorted(chosen.expenses.items(), key=lambda item: -item[1])
            ],
            total=chosen.spent,
        ),
        left=chosen.income - chosen.spent,
        put_aside=sum((money(e.amount) for e in saved if month_start(e.entry_date) == month), ZERO),
        entries=[MoneyEntryOut.model_validate(e) for e in entries if month_start(e.entry_date) == month],
        trend=[
            TrendMonth(month=format_month(day), income=months[day].income, expenses=months[day].spent)
            for day in (add_months(month, -back) for back in reversed(range(TREND_MONTHS)))
        ],
        savings=savings,
        suggestions=suggestions(months, savings, today),
    )


# --------------------------------------------------------------------------- writing
def add_entry(db: Session, worker: Profile, data: MoneyEntryCreate) -> MoneyEntry:
    require_recent(data.entry_date)
    existing = select(MoneyEntry).where(
        MoneyEntry.worker_id == worker.id, MoneyEntry.client_reference == data.client_reference
    )
    return db.scalar(existing) or save_once(db, MoneyEntry(worker_id=worker.id, **data.model_dump()), existing)


def _get_entry(db: Session, worker: Profile, entry_id: uuid.UUID) -> MoneyEntry:
    entry = db.get(MoneyEntry, entry_id)
    if entry is None or entry.worker_id != worker.id:
        raise NotFoundError("This entry was not found.", code="money_entry_not_found")
    return entry


def change_entry(db: Session, worker: Profile, entry_id: uuid.UUID, data: MoneyEntryValues) -> MoneyEntry:
    entry = _get_entry(db, worker, entry_id)
    require_recent(data.entry_date)
    for name, value in data.model_dump().items():
        setattr(entry, name, value)
    db.commit()
    db.refresh(entry)
    return entry


def delete_entry(db: Session, worker: Profile, entry_id: uuid.UUID) -> None:
    db.delete(_get_entry(db, worker, entry_id))
    db.commit()


def _get_goal(db: Session, worker: Profile, goal_id: uuid.UUID) -> SavingsGoal:
    goal = db.get(SavingsGoal, goal_id)
    if goal is None or goal.worker_id != worker.id or goal.closed_at is not None:
        raise NotFoundError("This savings goal was not found.", code="savings_goal_not_found")
    return goal


def _require_future(target: date | None) -> None:
    if target is not None and target <= business_today():
        raise ValidationFailedError("Choose a day in the future.", code="target_in_past")


def add_goal(db: Session, worker: Profile, data: SavingsGoalSave) -> None:
    _require_future(data.target_date)
    if sum(goal.closed_at is None for goal in _goals(db, worker)) >= MAX_OPEN_GOALS:
        raise ConflictError("You have many savings goals already. Close one first.", code="too_many_goals")
    db.add(SavingsGoal(worker_id=worker.id, **data.model_dump()))
    db.commit()


def change_goal(db: Session, worker: Profile, goal_id: uuid.UUID, data: SavingsGoalSave) -> None:
    goal = _get_goal(db, worker, goal_id)
    if data.target_date != goal.target_date:
        _require_future(data.target_date)
    for name, value in data.model_dump().items():
        setattr(goal, name, value)
    db.commit()


def _lock_savings(db: Session, worker: Profile) -> None:
    """Two withdrawals at the same moment must not take out more than there is."""
    db.scalar(select(WorkerProfile.user_id).where(WorkerProfile.user_id == worker.id).with_for_update())


def close_goal(db: Session, worker: Profile, goal_id: uuid.UUID) -> None:
    """The goal is done or given up. What was saved for it stays, now without a goal."""
    _lock_savings(db, worker)
    goal = _get_goal(db, worker, goal_id)
    for entry in db.scalars(select(SavingsEntry).where(SavingsEntry.goal_id == goal.id)):
        entry.goal_id = None
    goal.closed_at = utcnow()
    db.commit()


def add_savings(db: Session, worker: Profile, data: SavingsEntryCreate) -> None:
    require_recent(data.entry_date)
    _lock_savings(db, worker)
    existing = select(SavingsEntry).where(
        SavingsEntry.worker_id == worker.id, SavingsEntry.client_reference == data.client_reference
    )
    if db.scalar(existing) is not None:
        return
    if data.goal_id is not None:
        _get_goal(db, worker, data.goal_id)
    amount = data.amount if data.direction == "put_in" else -data.amount
    if _saved(_savings_entries(db, worker), data.goal_id) + amount < ZERO:
        raise ValidationFailedError("That is more than you have saved here.", code="more_than_saved")
    entry = SavingsEntry(
        worker_id=worker.id,
        goal_id=data.goal_id,
        amount=amount,
        entry_date=data.entry_date,
        client_reference=data.client_reference,
    )
    save_once(db, entry, existing)


def delete_savings(db: Session, worker: Profile, entry_id: uuid.UUID) -> None:
    """Remove a mistake. The savings can never be less than zero afterwards."""
    _lock_savings(db, worker)
    entry = db.get(SavingsEntry, entry_id)
    if entry is None or entry.worker_id != worker.id:
        raise NotFoundError("This entry was not found.", code="money_entry_not_found")
    if _saved(_savings_entries(db, worker), entry.goal_id) - money(entry.amount) < ZERO:
        raise ConflictError("Some of this money was already taken out. Remove that first.", code="savings_already_used")
    db.delete(entry)
    db.commit()
