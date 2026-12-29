"""Societies: their details, administrators, buildings, homes, workers, checks and reports."""

import uuid
from datetime import date, datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator

from app.core.constants import CheckKind
from app.schemas.common import StrictModel, optional_text, required_text
from app.schemas.employment import HouseholdCode
from app.schemas.organisation import CheckOut, RosterInvite, RosterWorkerOut, WorkerHomeOut


class SocietyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    society_name: str
    address: str
    city: str
    state: str
    created_at: datetime


class SocietyUpdate(StrictModel):
    society_name: str | None = Field(default=None, min_length=2, max_length=150)
    address: str | None = Field(default=None, min_length=2, max_length=300)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    state: str | None = Field(default=None, min_length=2, max_length=100)


class SocietyDirectoryEntry(BaseModel):
    """Minimal public-to-members information used to pick a society."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    society_name: str
    city: str


class InvitationValidateRequest(StrictModel):
    kind: Literal["administrator", "office_helper"] = "administrator"
    token: str = Field(min_length=20, max_length=200)


class InvitationValidateResponse(BaseModel):
    valid: bool
    society_name: str
    invited_email: str
    invited_name: str | None = None
    expires_at: datetime


class InvitationCreateRequest(StrictModel):
    email: EmailStr


class InvitationCreatedResponse(BaseModel):
    """The raw token appears exactly once, here. Only its hash is stored."""

    invitation_id: uuid.UUID
    invited_email: str
    expires_at: datetime
    invitation_url: str


class PendingInvitationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    invited_email: str
    expires_at: datetime
    created_at: datetime


# --------------------------------------------------------------------------- buildings and homes
class BuildingSave(StrictModel):
    name: required_text(80, min_length=1)


class BuildingOut(BaseModel):
    id: uuid.UUID
    name: str
    homes: int


class HomePlace(StrictModel):
    building_id: uuid.UUID | None = None
    unit: optional_text(40) = None


class HomeInvite(HomePlace):
    code: HouseholdCode


class HomeAnswer(HomePlace):
    accept: bool


class YesNo(StrictModel):
    accept: bool


class SocietyHomeOut(BaseModel):
    """What a society sees of a home. No address, no phone number, nothing about money."""

    id: uuid.UUID
    status: str
    name: str
    contact: str
    building_id: uuid.UUID | None
    building: str | None
    unit: str | None
    asked_at: datetime
    confirmed_at: datetime | None
    closed_at: datetime | None
    closed_by: str | None
    active_workers: int | None  # a number only, and only while the home belongs to the society


class HouseholdWorkerOut(BaseModel):
    """For the household: "does this person work in your home?" """

    id: uuid.UUID
    worker: str
    status: str


class HouseholdSociety(BaseModel):
    """For the household: its society, and what the society wants to know."""

    society: str | None
    status: str | None
    place: str | None
    unit: str | None
    workers: list[HouseholdWorkerOut]


# --------------------------------------------------------------------------- workers and checks
class CheckCreate(StrictModel):
    kind: CheckKind
    checked_on: date
    valid_until: date | None = None
    note: optional_text(300) = None

    @model_validator(mode="after")
    def _only_police_checks_expire(self) -> Self:
        if self.valid_until is not None and (self.kind is not CheckKind.POLICE or self.valid_until < self.checked_on):
            raise ValueError("Only a police check has a last day, and it cannot be before the day of the check.")
        return self


class StaffUpdate(StrictModel):
    job_title: required_text(100)
    work_schedule: optional_text(300) = None
    start_date: date | None = None


class StaffInvite(RosterInvite, StaffUpdate):
    """The society's own housekeeping staff. They must agree, like everybody else."""


class SocietyWorkerOut(RosterWorkerOut):
    relationship: str
    job_title: str | None
    work_schedule: str | None
    start_date: date | None
    homes: list[WorkerHomeOut]
    checks: list[CheckOut]


class HomeProposal(StrictModel):
    home_id: uuid.UUID


class EndingCheck(BaseModel):
    worker_id: uuid.UUID  # the entry on the society's list
    worker: str
    valid_until: date
    expired: bool


# --------------------------------------------------------------------------- report
class HomeNumbers(BaseModel):
    confirmed: int
    waiting: int
    joined: int
    left: int


class BuildingNumbers(BaseModel):
    name: str | None  # None: homes without a building
    homes: int
    workers: int


class WorkerNumbers(BaseModel):
    on_list: int
    staff: int
    waiting: int
    joined: int
    left: int
    identity_checked: int
    identity_missing: int
    police_valid: int
    police_ends_soon: int
    police_expired: int
    police_missing: int


class StaffNumbers(BaseModel):
    job_title: str
    people: int


class SocietyReport(BaseModel):
    month: date
    homes: HomeNumbers
    buildings: list[BuildingNumbers]
    workers: WorkerNumbers
    staff: list[StaffNumbers]
