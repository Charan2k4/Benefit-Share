"""Salary management (M5) request/response schemas.

Months travel as "YYYY-MM" strings in the API. Amounts are decimals (sent as
JSON numbers or strings, returned as strings to keep paise exact).
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.constants import MAX_AMOUNT, PaymentMethod
from app.schemas.common import StrictModel, optional_text

Month = Annotated[str, Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$", examples=["2026-12"])]
PositiveAmount = Annotated[Decimal, Field(gt=0, le=MAX_AMOUNT, max_digits=12, decimal_places=2)]
SignedAmount = Annotated[Decimal, Field(ge=-MAX_AMOUNT, le=MAX_AMOUNT, max_digits=12, decimal_places=2)]
RequiredReason = Annotated[str, Field(min_length=2, max_length=300)]


# --------------------------------------------------------------------------- requests
class SalaryArrangementCreate(StrictModel):
    monthly_amount: PositiveAmount
    effective_month: Month
    notes: optional_text(500) = None


class _Idempotent(StrictModel):
    # Generated once per form by the browser. Re-sending the same value (double
    # click, retry after a network error) never records the money twice.
    client_reference: uuid.UUID


class PaymentCreate(_Idempotent):
    amount: PositiveAmount
    payment_date: date
    period_month: Month
    payment_method: PaymentMethod
    notes: optional_text(500) = None


class AdvanceCreate(_Idempotent):
    amount: PositiveAmount
    given_on: date
    reason: optional_text(500) = None


class AdvanceDeductionCreate(_Idempotent):
    amount: PositiveAmount
    period_month: Month
    deduction_date: date
    notes: optional_text(500) = None


class BonusCreate(_Idempotent):
    amount: PositiveAmount
    bonus_date: date
    reason: RequiredReason
    payment_method: PaymentMethod | None = None
    notes: optional_text(500) = None


class AdjustmentCreate(_Idempotent):
    # Positive: more is due (e.g. arrears, extra days). Negative: less is due (e.g. unpaid leave).
    amount: SignedAmount
    period_month: Month
    reason: RequiredReason
    notes: optional_text(500) = None


class OvertimeCreate(_Idempotent):
    """Extra hours. The server multiplies hours x rate; the amount is never sent."""

    hours: Annotated[Decimal, Field(gt=0, le=300, max_digits=5, decimal_places=2)]
    hourly_rate: Annotated[Decimal, Field(gt=0, le=100_000, max_digits=8, decimal_places=2)]
    period_month: Month
    reason: optional_text(300) = None
    notes: optional_text(500) = None


class VoidRequest(StrictModel):
    reason: Annotated[str, Field(min_length=2, max_length=500)]


class WorkerResponseRequest(StrictModel):
    response: Literal["acknowledged", "disputed"]
    note: optional_text(500) = None
    # "I got a different amount" (0: nothing arrived). Only together with "disputed".
    received_amount: Annotated[
        Decimal | None, Field(default=None, ge=0, le=MAX_AMOUNT, max_digits=12, decimal_places=2)
    ] = None

    @model_validator(mode="after")
    def _amount_only_when_disputed(self) -> "WorkerResponseRequest":
        if self.received_amount is not None and self.response != "disputed":
            raise ValueError("An amount can only be given when something is not right.")
        return self


class RecordReply(StrictModel):
    """The household answers a worker who disagrees with a record."""

    reply: Annotated[str, Field(min_length=2, max_length=500)]


class RecordCorrection(_Idempotent):
    """Cancel a wrong payment and write down the right amount, in one step."""

    amount: PositiveAmount


# --------------------------------------------------------------------------- responses
class RecordStep(BaseModel):
    """One step in the history of a payment or an advance."""

    model_config = ConfigDict(from_attributes=True)

    action: str
    by_role: Literal["worker", "employer"]
    amount: Decimal | None
    note: str | None
    created_at: datetime


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    employment_id: uuid.UUID
    transaction_type: str
    amount: Decimal
    period_month: date
    transaction_date: date
    payment_method: str | None
    advance_id: uuid.UUID | None
    # Overtime only: amount = hours x hourly_rate.
    hours: Decimal | None
    hourly_rate: Decimal | None
    reason: str | None
    notes: str | None
    worker_status: str
    worker_note: str | None
    worker_amount: Decimal | None
    worker_responded_at: datetime | None
    employer_reply: str | None
    employer_replied_at: datetime | None
    voided_at: datetime | None
    void_reason: str | None
    created_at: datetime
    history: list[RecordStep] = []


class AdvanceOut(BaseModel):
    id: uuid.UUID
    employment_id: uuid.UUID
    amount: Decimal
    given_on: date
    reason: str | None
    status: str
    recovered: Decimal
    remaining: Decimal
    worker_status: str
    worker_note: str | None
    worker_amount: Decimal | None
    worker_responded_at: datetime | None
    employer_reply: str | None
    employer_replied_at: datetime | None
    voided_at: datetime | None
    void_reason: str | None
    created_at: datetime
    history: list[RecordStep] = []


class MonthSummary(BaseModel):
    """Everything about one employment in one salary month.

    due         = agreed_salary + adjustments + overtime
    outstanding = due - payments - advance_deductions   (never below 0)
    Bonuses and advances given are shown separately and never reduce what is due.

    A payment counts as received only after the worker confirmed it:
    to_receive  = due - confirmed - advance_deductions   (never below 0)
    """

    month: str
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
    total_received: Decimal  # payments + bonuses + advances given this month, as the household recorded them
    confirmed: Decimal  # salary payments the worker confirmed
    waiting: Decimal  # salary payments the worker has not answered yet
    to_receive: Decimal


class EmploymentSalaryOverview(BaseModel):
    employment_id: uuid.UUID
    viewer_role: Literal["worker", "employer"]
    current_salary: Decimal | None
    total_outstanding: Decimal  # all months up to now
    total_to_receive: Decimal
    advance_balance: Decimal  # advances not yet recovered
    months: list[MonthSummary]  # newest first
    transactions: list[TransactionOut]
    advances: list[AdvanceOut]


class HouseholdMonthRow(BaseModel):
    employment_id: uuid.UUID
    status: str
    counterpart_name: str  # employer name (worker view) or worker name (employer view)
    household_name: str | None
    work_description: str
    summary: MonthSummary
    total_outstanding: Decimal
    total_to_receive: Decimal


class MonthTotals(BaseModel):
    agreed_salary: Decimal
    adjustments: Decimal
    overtime: Decimal
    due: Decimal
    payments: Decimal
    advance_deductions: Decimal
    outstanding: Decimal
    bonuses: Decimal
    advances_given: Decimal
    total_received: Decimal
    confirmed: Decimal
    waiting: Decimal
    to_receive: Decimal
    total_outstanding_all_months: Decimal
    total_to_receive_all_months: Decimal


class ConsolidatedMonth(BaseModel):
    """A worker's earnings for one month across ALL their households,
    or an employer's salary bill for one month across their workers."""

    month: str
    rows: list[HouseholdMonthRow]
    totals: MonthTotals


class SalaryStatement(BaseModel):
    """Monthly salary statement for one employment (printable / CSV)."""

    reference: str
    generated_at: datetime
    month: str
    worker_name: str
    worker_phone: str | None
    employer_name: str
    household_name: str | None
    household_address: str | None
    work_description: str
    employment_status: str
    summary: MonthSummary
    transactions: list[TransactionOut]
    advances_given: list[AdvanceOut]
    advance_balance: Decimal
    total_outstanding_all_months: Decimal
