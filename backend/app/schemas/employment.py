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

from app.core.constants import MAX_AMOUNT
from app.schemas.common import StrictModel, optional_text
from app.schemas.schedule import ScheduleOut, ScheduleTimes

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
    work_schedule: optional_text(300) = None
    payment_day: Annotated[int | None, Field(default=None, ge=1, le=31)] = None
    confirm_details: Literal[True]


class EmploymentEnd(StrictModel):
    end_date: date
    reason: optional_text(500) = None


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
    worker: PartyWorker | None = None  # filled for the employer
    employer: PartyEmployer | None = None  # filled for the worker


class EmploymentDetail(EmploymentSummary):
    viewer_role: Literal["worker", "employer"]
    employer_confirmed_at: datetime
    worker_acknowledged_at: datetime | None
    ended_reason: str | None
    created_at: datetime
    salary_history: list[SalaryArrangementOut]
    letter_available: bool
    # Only for the household: messages when this worker has not checked in on time. Null for the worker.
    arrival_alerts: bool | None


class EmploymentLetter(BaseModel):
    """Data for the employment confirmation letter. Only for approved employments."""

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
