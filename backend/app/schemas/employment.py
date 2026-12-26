"""Employment management (M4) request/response schemas.

Response models list their fields explicitly. What each side sees:
* Before approval, a worker previewing a Household Code sees only the
  employer's name, the household name and the society/city. No address or phone.
* After approval, both sides see each other's name and phone, and the worker
  sees the household address (needed to get to work).
* An employer never sees a worker's OTHER employments.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.constants import MAX_AMOUNT, QuestionTopic
from app.schemas.common import StrictModel, optional_text, required_text
from app.schemas.schedule import Clash, ScheduleChangeOut, ScheduleOut, ScheduleTimes

HouseholdCode = Annotated[str, Field(min_length=6, max_length=20)]
PositiveAmount = Annotated[Decimal, Field(gt=0, le=MAX_AMOUNT, max_digits=12, decimal_places=2)]


# --------------------------------------------------------------------------- requests
class HouseholdLookupRequest(StrictModel):
    code: HouseholdCode


class ConnectionRequestCreate(StrictModel):
    code: HouseholdCode
    message: optional_text(500) = None


class ConnectionApproval(StrictModel):
    """The employer fills in (and confirms) the employment terms when approving."""

    work_description: Annotated[str, Field(min_length=2, max_length=300)]
    start_date: date
    work_schedule: optional_text(300) = None
    # Optional: working days and times, from the first day of work.
    schedule: ScheduleTimes | None = None
    payment_day: Annotated[int | None, Field(default=None, ge=1, le=31)] = None
    # Optional: set the first agreed monthly salary in the same step.
    monthly_salary: PositiveAmount | None = None
    # The employer must explicitly confirm the details are correct.
    confirm_details: Literal[True]


class ConnectionRejection(StrictModel):
    response_note: optional_text(500) = None


class EmploymentUpdate(StrictModel):
    work_description: Annotated[str | None, Field(default=None, min_length=2, max_length=300)] = None
    start_date: date | None = None
    # Only for work that has ended: correct the last day.
    end_date: date | None = None
    work_schedule: optional_text(300) = None
    payment_day: Annotated[int | None, Field(default=None, ge=1, le=31)] = None
    confirm_details: Literal[True]


class EmploymentEnd(StrictModel):
    end_date: date
    reason: optional_text(500) = None
    # Only for the household: record the difference when the last month was not a full one.
    part_month_salary: PositiveAmount | None = None


class QuestionCreate(StrictModel):
    """The worker says that a detail is not right."""

    topic: QuestionTopic
    message: optional_text(500) = None
    # What is right in the worker's eyes: an amount, a date (YYYY-MM-DD), a day of the month or words.
    suggested_value: optional_text(200) = None


class QuestionAnswer(StrictModel):
    result: Literal["corrected", "kept"]
    # Take over what the worker suggested (dates, payment day and work only).
    use_suggestion: bool = False
    answer: optional_text(500) = None


class PastJobCreate(StrictModel):
    household: required_text(100)
    city: optional_text(100) = None
    work_description: required_text(300)
    start_month: Annotated[str, Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")]
    end_month: Annotated[str, Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")]


# --------------------------------------------------------------------------- responses
class HouseholdPreview(BaseModel):
    """What a worker sees after entering a Household Code (before any approval)."""

    employer_name: str
    household_name: str | None
    society_name: str | None
    city: str | None


class PartyWorker(BaseModel):
    id: uuid.UUID
    full_name: str
    phone: str | None
    general_location: str | None
    verification_status: str


class PartyEmployer(BaseModel):
    id: uuid.UUID
    full_name: str
    phone: str | None
    household_name: str | None
    household_address: str | None
    society_name: str | None
    city: str | None


class SuggestedTerms(BaseModel):
    """What the agency and the worker already agreed; the employer can change it."""

    agency_name: str
    work_description: str
    work_schedule: str | None
    start_date: date | None


class ConnectionRequestOut(BaseModel):
    id: uuid.UUID
    status: str
    message: str | None
    response_note: str | None
    created_at: datetime
    decided_at: datetime | None
    worker: PartyWorker | None = None  # filled for the employer
    household: HouseholdPreview | None = None  # filled for the worker
    employment_id: uuid.UUID | None = None
    # Filled when the worker comes through a staffing agency.
    suggested: SuggestedTerms | None = None


class SalaryArrangementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    monthly_amount: Decimal
    effective_from: date
    notes: str | None
    created_at: datetime


class AgreementOut(BaseModel):
    """Who entered these details, and whether the other side agreed."""

    model_config = ConfigDict(from_attributes=True)

    state: Literal["waiting", "confirmed", "disputed"]
    entered_by: Literal["worker", "employer"]
    waiting_for: Literal["worker", "employer"] | None


class QuestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    topic: str
    message: str | None
    suggested_value: str | None
    status: str
    answer: str | None
    created_at: datetime
    closed_at: datetime | None


class EmploymentSummary(BaseModel):
    """One row in a list of employments."""

    id: uuid.UUID
    status: str
    work_description: str
    start_date: date
    end_date: date | None
    work_schedule: str | None
    # Agreed days and times. `work_schedule` is a free text from before these existed.
    schedule: ScheduleOut | None
    payment_day: int | None
    current_salary: Decimal | None
    # Monthly salary / (hours per week x 52 / 12). Only for comparing households.
    hourly_pay: Decimal | None
    agreement: AgreementOut
    worker: PartyWorker | None = None  # filled for the employer
    employer: PartyEmployer | None = None  # filled for the worker


class EmploymentDetail(EmploymentSummary):
    viewer_role: Literal["worker", "employer"]
    employer_confirmed_at: datetime
    worker_acknowledged_at: datetime | None
    ended_reason: str | None
    created_at: datetime
    salary_history: list[SalaryArrangementOut]
    # The newest letter, and whether a detail changed since then.
    letter_issued_at: datetime | None
    letter_is_current: bool
    questions: list[QuestionOut]  # newest first
    schedule_change: ScheduleChangeOut | None  # new times that wait for an answer
    # Only for the worker: agreed times that overlap with work in another home.
    clashes: list[Clash]
    ended_by: str | None
    end_confirmed_at: datetime | None
    closing_summary: "ClosingSummary | None"
    # Only for the household: messages when this worker has not checked in on time. Null for the worker.
    arrival_alerts: bool | None


class OpenMonth(BaseModel):
    month: str
    outstanding: Decimal


class OpenAdvance(BaseModel):
    id: uuid.UUID
    given_on: date
    amount: Decimal
    remaining: Decimal


class ClosingSummary(BaseModel):
    """The money and the open points on the last day of work."""

    end_date: date
    total_due: Decimal  # the whole salary for all months, up to the last day
    total_paid: Decimal
    total_deducted: Decimal
    outstanding: Decimal
    months: list[OpenMonth]  # months with salary that is still to be paid
    advances: list[OpenAdvance]
    advance_balance: Decimal
    waiting_payments: int  # payments the worker has not confirmed
    disputed_records: int
    waiting_attendance: int
    waiting_leave: int
    open_questions: int


class EndingPreview(ClosingSummary):
    """Everything to look at before the work ends. Nothing is saved yet."""

    salary_set: bool
    final_month: str
    final_month_salary: Decimal  # what is due for the last month as recorded now
    part_month: bool  # the work ended before the last day of the month
    days_in_employment: int  # calendar days of the last month up to the last day
    days_in_month: int
    # The salary for these days only. A proposal: the household decides, the worker can question it.
    part_month_salary: Decimal | None
    still_at_work: bool


class TimelineEntry(BaseModel):
    """One step in the history of a job. The frontend writes the sentence for `kind`."""

    at: datetime
    kind: str
    by: Literal["worker", "employer"] | None
    params: dict[str, str | None] = {}


class PastJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    household: str
    city: str | None
    work_description: str
    start_month: date
    end_month: date


class WorkHistoryEntry(BaseModel):
    """One job of the worker, from the app or written down by the worker."""

    id: uuid.UUID
    source: Literal["employment", "past_job"]
    household: str
    city: str | None
    work_description: str
    start_date: date
    end_date: date | None
    entered_by: Literal["worker", "employer"]
    # "own": only the worker says so. Nobody was asked to confirm it.
    state: Literal["waiting", "confirmed", "disputed", "own"]
    waiting_for: Literal["worker", "employer"] | None


class LetterContent(BaseModel):
    """What stands in an employment letter. Saved exactly like this when the letter is created."""

    reference: str
    generated_at: datetime
    status: str
    worker_name: str
    employer_name: str
    household_name: str | None
    household_address: str | None
    society_name: str | None
    city: str | None
    work_description: str
    work_schedule: str | None
    schedule: ScheduleOut | None
    payment_day: int | None
    start_date: date
    end_date: date | None
    monthly_salary: Decimal | None
    salary_effective_from: date | None
    employer_confirmed_at: datetime
    worker_acknowledged_at: datetime | None


class EmploymentLetterOut(LetterContent):
    issued_at: datetime | None  # null: not created yet, this is only how it would look
    is_current: bool  # false: a detail changed after the letter was created
