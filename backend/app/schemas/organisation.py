"""Applications to join, staffing agencies, worker lists and placements.

What an agency sees about a worker: the name and number the agency entered,
and (after the worker accepted) their own name, area and verification status.
Never salary, payments, other households, attendance or documents.
"""

import re
import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from app.core.constants import OrganisationKind
from app.schemas.common import (
    FullName,
    Language,
    MobilePhone,
    RequiredPhone,
    StrictModel,
    optional_text,
    required_text,
)
from app.schemas.employment import HouseholdCode, HouseholdPreview

_GST = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$")


def _gst_number(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    value = value.replace(" ", "").upper()
    if not _GST.match(value):
        raise ValueError("A GST number has 15 letters and digits, like 27ABCDE1234F1Z5.")
    return value


def _unique_areas(value: list[str]) -> list[str]:
    """Trimmed, without empty entries or repeats (ignoring upper/lower case)."""
    seen: dict[str, str] = {}
    for area in value:
        area = area.strip()
        if area:
            seen.setdefault(area.casefold(), area)
    return list(seen.values())


GstNumber = Annotated[str | None, Field(default=None, max_length=20), AfterValidator(_gst_number)]
ServiceAreas = Annotated[
    list[Annotated[str, Field(min_length=2, max_length=80)]], Field(max_length=20), AfterValidator(_unique_areas)
]


# --------------------------------------------------------------------------- applications
class ApplicationCreate(StrictModel):
    """A society or a staffing agency asks to join. No role is given until it is approved."""

    kind: OrganisationKind
    applicant_name: FullName
    contact_phone: RequiredPhone
    preferred_language: Language = "en"
    organisation_name: required_text(150)
    address: optional_text(300) = None
    city: required_text(100)
    state: optional_text(100) = None
    service_areas: ServiceAreas = []
    gst_number: GstNumber = None
    message: optional_text(500) = None

    @model_validator(mode="after")
    def _society_needs_address(self) -> "ApplicationCreate":
        if self.kind is OrganisationKind.SOCIETY and not (self.address and self.state):
            raise ValueError("Enter the address and state of the society.")
        return self


class ApplicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: str
    status: str
    organisation_name: str
    city: str
    decision_note: str | None
    created_at: datetime
    decided_at: datetime | None


# --------------------------------------------------------------------------- agency profile
class AgencyProfileOut(BaseModel):
    company_name: str
    contact_person: str
    contact_phone: str
    city: str
    service_areas: list[str]
    gst_number: str | None
    account_status: str
    updated_at: datetime


class AgencyProfileUpdate(StrictModel):
    company_name: Annotated[str | None, Field(default=None, min_length=2, max_length=150)] = None
    contact_person: Annotated[str | None, Field(default=None, min_length=2, max_length=100)] = None
    contact_phone: RequiredPhone | None = None
    city: Annotated[str | None, Field(default=None, min_length=2, max_length=100)] = None
    service_areas: ServiceAreas | None = None
    gst_number: GstNumber = None


# --------------------------------------------------------------------------- worker list
class RosterInvite(StrictModel):
    name: FullName
    phone: MobilePhone
    note: optional_text(500) = None


class RosterWorkerOut(BaseModel):
    """One worker on the organisation's own list."""

    id: uuid.UUID
    name: str
    phone: str
    status: str
    note: str | None
    invited_at: datetime
    responded_at: datetime | None
    ended_at: datetime | None
    ended_by: str | None
    end_reason: str | None
    # Only after the worker accepted:
    general_location: str | None = None
    verification_status: str | None = None


class EndReason(StrictModel):
    reason: optional_text(500) = None


class WorkerHomeOut(BaseModel):
    id: uuid.UUID
    household: str
    place: str | None
    status: str
    confirmed_at: datetime | None


class CheckOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: str
    checked_on: date
    valid_until: date | None
    note: str | None
    voided_at: datetime | None
    void_reason: str | None


class WorkerOrganisationOut(BaseModel):
    """An agency or society that has (or wants) the worker on its list."""

    id: uuid.UUID
    kind: str
    organisation_name: str
    city: str
    contact_person: str | None
    contact_phone: str | None
    relationship: str
    job_title: str | None
    work_schedule: str | None
    start_date: date | None
    status: str
    invited_at: datetime
    ended_at: datetime | None
    # Everything a society has written down about this worker. Always empty for an agency.
    homes: list[WorkerHomeOut]
    checks: list[CheckOut]


# --------------------------------------------------------------------------- placements
class PlacementCreate(StrictModel):
    roster_id: uuid.UUID
    household_code: HouseholdCode
    work_description: required_text(300)
    work_schedule: optional_text(300) = None
    start_date: date | None = None
    message: optional_text(500) = None
    # Set when this worker is the answer to a household's replacement request.
    replacement_request_id: uuid.UUID | None = None


class PlacementLeave(StrictModel):
    leave_from: date
    leave_until: date | None = None

    @model_validator(mode="after")
    def _in_order(self) -> "PlacementLeave":
        if self.leave_until is not None and self.leave_until < self.leave_from:
            raise ValueError("The last day cannot be before the first day.")
        return self


class ReplacementRequestCreate(StrictModel):
    reason: required_text(500)
    needed_from: date | None = None


class ReplacementRequestOut(BaseModel):
    id: uuid.UUID
    placement_id: uuid.UUID
    status: str
    reason: str
    needed_from: date | None
    created_at: datetime
    closed_at: datetime | None
    worker_name: str
    household: HouseholdPreview


class PlacementOut(BaseModel):
    """Same facts for the agency, the worker and the household. No address, no salary."""

    id: uuid.UUID
    status: str
    agency_name: str
    agency_phone: str
    worker_name: str
    household: HouseholdPreview
    work_description: str
    work_schedule: str | None
    start_date: date | None
    message: str | None
    leave_from: date | None
    leave_until: date | None
    created_at: datetime
    activated_at: datetime | None
    closed_at: datetime | None
    close_reason: str | None
    open_replacement: bool
    # For the worker and the household only (null for the agency).
    employment_id: uuid.UUID | None = None
    # For the agency only: which entry of its worker list this is.
    roster_id: uuid.UUID | None = None


class AuditEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    action: str
    actor_role: str
    details: dict
    created_at: datetime


# --------------------------------------------------------------------------- lost number
class RecoveryCreate(StrictModel):
    full_name: FullName
    old_phone: MobilePhone
    details: optional_text(500) = None


class RecoveryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: Literal["pending", "approved", "rejected", "withdrawn"]
    old_phone: str
    decision_note: str | None
    created_at: datetime


class AgencyStats(BaseModel):
    workers_on_list: int
    waiting_for_worker: int
    placed: int
    on_leave: int
    waiting_for_household: int
    open_replacements: int


class HouseholdPlacements(BaseModel):
    household: HouseholdPreview
    placements: list[PlacementOut]
