"""The BenefitShare team's pages: who asked to join, invitations and accounts.

Nothing here holds wages, requests for help, scheme answers or papers.
"""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.core.constants import Role
from app.schemas.common import StrictModel, required_text

Reason = Annotated[str, Field(min_length=3, max_length=500)]
Decision = Literal["approve", "reject"]


class Overview(BaseModel):
    """Open accounts by role, and what waits for the team."""

    users: int
    workers: int
    employers: int
    societies: int
    society_admins: int
    society_helpers: int
    agencies: int
    volunteers: int
    suspended: int
    # Waiting for the team:
    agency_applications: int
    society_applications: int
    volunteer_applications: int
    recoveries: int
    delayed_deletions: int
    open_invitations: int
    waiting: int  # everything the team has to answer


class DecisionIn(StrictModel):
    """`identity_checked`: the operator spoke to the person and knows who they are."""

    decision: Decision
    reason: Reason | None = None
    identity_checked: bool = False


class ReasonIn(StrictModel):
    reason: Reason


# --------------------------------------------------------------------------- applications
class ApplicationForOperator(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: str
    status: str
    applicant_name: str
    applicant_email: str | None
    contact_phone: str
    organisation_name: str
    address: str | None
    city: str
    state: str | None
    service_areas: str | None
    gst_number: str | None
    message: str | None
    created_at: datetime
    decided_at: datetime | None
    decision_note: str | None


class VolunteerForOperator(BaseModel):
    id: uuid.UUID
    status: str
    name: str
    role: str
    email: str | None
    contact_phone: str
    city: str
    areas: list[str]
    skills: list[str]
    about: str | None
    created_at: datetime
    decided_at: datetime | None
    decision_reason: str | None
    ended_by_workers: list[str]  # why workers stopped working with them


class PersonToAsk(BaseModel):
    name: str
    contact: str | None


class RecoveryForOperator(BaseModel):
    id: uuid.UUID
    full_name: str
    old_phone: str
    new_phone: str
    details: str | None
    created_at: datetime
    account_name: str | None  # None: no account uses the old number
    account_since: datetime | None
    ask: list[PersonToAsk]  # households that know the worker


class DeletionForOperator(BaseModel):
    user_id: uuid.UUID
    asked_at: datetime
    scheduled_for: datetime
    problem: str | None


# --------------------------------------------------------------------------- societies and invitations
class SocietyCreate(StrictModel):
    society_name: required_text(150)
    address: required_text(300)
    city: required_text(100)
    state: required_text(100)


class SocietyForOperator(BaseModel):
    id: uuid.UUID
    society_name: str
    address: str
    city: str
    state: str
    administrators: int
    homes: int
    created_at: datetime


class AdminInvite(StrictModel):
    society_id: uuid.UUID
    email: EmailStr


class InvitationForOperator(BaseModel):
    id: uuid.UUID
    society: str
    email: str
    status: Literal["active", "used", "expired", "revoked"]
    invited_by_society: bool  # by another administrator, not by the team
    created_at: datetime
    expires_at: datetime
    used_at: datetime | None


class InvitationLink(BaseModel):
    """The link appears exactly once, here. Only a hash of its token is stored."""

    society: str
    email: str
    expires_at: datetime
    url: str


# --------------------------------------------------------------------------- accounts
class PersonRow(BaseModel):
    id: uuid.UUID
    full_name: str
    role: Role
    account_status: str
    # For volunteers and office helpers: pending, active, rejected... None: this role needs no approval.
    approval: str | None
    created_at: datetime


class PeoplePage(BaseModel):
    total: int
    people: list[PersonRow]


class LogEntry(BaseModel):
    """One step of an account's or the team's history."""

    id: uuid.UUID
    action: str
    by: str  # the name of the operator, or the role of somebody else
    details: dict
    created_at: datetime


class PersonDetails(PersonRow):
    email: str | None
    phone: str | None
    phone_verified: bool
    organisation: str | None
    closed: bool
    closes_on: datetime | None
    can_suspend: bool
    can_reactivate: bool
    # Why the setup cannot be started again. None: it can.
    reset_problem: str | None
    history: list[LogEntry]
