"""The worker's money plan (M7): money in, money out, savings. Private to the worker."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.constants import ExpenseCategory, IncomeCategory
from app.schemas.common import StrictModel, optional_text
from app.schemas.salary import PositiveAmount

GoalName = Annotated[str, Field(min_length=2, max_length=60)]


# --------------------------------------------------------------------------- requests
class MoneyEntryValues(StrictModel):
    kind: Literal["expense", "income"]
    category: str
    amount: PositiveAmount
    entry_date: date
    note: optional_text(200) = None

    @model_validator(mode="after")
    def _category_belongs_to_kind(self) -> "MoneyEntryValues":
        allowed = ExpenseCategory if self.kind == "expense" else IncomeCategory
        if self.category not in list(allowed):
            raise ValueError("Choose what the money was for.")
        return self


class MoneyEntryCreate(MoneyEntryValues):
    # Made once per form: a double tap or a retry never writes the same money twice.
    client_reference: uuid.UUID


class SavingsGoalSave(StrictModel):
    name: GoalName
    target_amount: PositiveAmount
    target_date: date | None = None


class SavingsEntryCreate(StrictModel):
    direction: Literal["put_in", "take_out"]
    amount: PositiveAmount
    entry_date: date
    goal_id: uuid.UUID | None = None  # left out: savings without a goal
    client_reference: uuid.UUID


# --------------------------------------------------------------------------- responses
class MoneyEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: str
    category: str
    amount: Decimal
    entry_date: date
    note: str | None


class HouseholdIncome(BaseModel):
    employment_id: uuid.UUID
    name: str
    amount: Decimal


class IncomeOut(BaseModel):
    """Money the worker confirmed as received during the month, by the day it was paid.

    The Earnings page shows salary by the month it was earned for, so the two can differ.
    """

    households: list[HouseholdIncome]
    help: Decimal  # voluntary help from households, apart from the salary
    other: Decimal  # written down by the worker
    total: Decimal
    # Written down by a household, but the worker has not answered yet. Not counted.
    waiting: Decimal
    # The part of payments the worker does not agree with. Not counted.
    disputed: Decimal


class CategoryTotal(BaseModel):
    category: str
    amount: Decimal


class ExpensesOut(BaseModel):
    categories: list[CategoryTotal]  # largest first
    total: Decimal


class TrendMonth(BaseModel):
    month: str
    income: Decimal
    expenses: Decimal


class SavingsGoalOut(BaseModel):
    id: uuid.UUID
    name: str
    target_amount: Decimal
    target_date: date | None
    saved: Decimal
    reached: bool


class SavingsEntryOut(BaseModel):
    id: uuid.UUID
    goal_id: uuid.UUID | None
    amount: Decimal  # less than zero: taken out
    entry_date: date
    created_at: datetime


class SavingsOut(BaseModel):
    total: Decimal
    without_goal: Decimal
    goals: list[SavingsGoalOut]
    entries: list[SavingsEntryOut]  # the newest ones


class Suggestion(BaseModel):
    """Worked out from the worker's own numbers. The frontend writes the sentence."""

    code: str
    params: dict[str, str] = {}


class MoneyPlan(BaseModel):
    month: str
    income: IncomeOut
    expenses: ExpensesOut
    left: Decimal  # income - expenses
    put_aside: Decimal  # savings of this month (less than zero: taken out)
    entries: list[MoneyEntryOut]  # what the worker wrote down this month
    trend: list[TrendMonth]  # six months, oldest first
    savings: SavingsOut
    suggestions: list[Suggestion]
