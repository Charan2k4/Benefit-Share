"""Help with money (from households) and with papers (from volunteers), M8.

What each side may see is decided here:

* A household sees one request and its own answers. Not who else was asked, and
  not what others promised or gave, only how much is still needed.
* A volunteer sees what kind of help is needed, where and when. The worker's
  name and number appear only after the worker accepted the volunteer.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.core.constants import AssistancePurpose, HelpTime, PaperHelpKind, PaymentMethod
from app.schemas.common import RequiredPhone, StrictModel, optional_text, required_text
from app.schemas.organisation import ServiceAreas
from app.schemas.salary import PositiveAmount


def _unique(values: list) -> list:
    return list(dict.fromkeys(values))


HelpKinds = Annotated[list[PaperHelpKind], Field(min_length=1), AfterValidator(_unique)]


# --------------------------------------------------------------------------- money: requests
class AssistanceCreate(StrictModel):
    purpose: AssistancePurpose
    amount: PositiveAmount
    message: optional_text(500) = None
    needed_by: date | None = None
    # The worker chooses who is asked, by the work they do there.
    employment_ids: Annotated[list[uuid.UUID], Field(min_length=1, max_length=20), AfterValidator(_unique)]
    client_reference: uuid.UUID


class AssistanceShare(StrictModel):
    employment_id: uuid.UUID


class PledgeCreate(StrictModel):
    amount: PositiveAmount
    note: optional_text(300) = None


class ContributionCreate(StrictModel):
    amount: PositiveAmount
    given_on: date
    payment_method: PaymentMethod
    note: optional_text(300) = None
    client_reference: uuid.UUID


# --------------------------------------------------------------------------- money: responses
class ContributionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    amount: Decimal
    given_on: date
    payment_method: str
    note: str | None
    worker_status: str
    worker_note: str | None
    voided_at: datetime | None
    void_reason: str | None
    created_at: datetime


class _HouseholdPart(BaseModel):
    """What one household promised and gave for one request."""

    id: uuid.UUID
    declined: bool
    promised: Decimal  # not given yet
    promise_note: str | None
    given: Decimal
    contributions: list[ContributionOut]


class AskedHousehold(_HouseholdPart):
    """For the worker."""

    employer_id: uuid.UUID
    name: str
    removed: bool  # does not see the request any more


class AssistanceOut(BaseModel):
    """For the worker."""

    id: uuid.UUID
    purpose: str
    amount: Decimal
    message: str | None
    needed_by: date | None
    open: bool
    created_at: datetime
    closed_at: datetime | None
    given: Decimal
    promised: Decimal
    still_needed: Decimal
    households: list[AskedHousehold]


class SharedAssistance(_HouseholdPart):
    """For a household. `id` is the household's own part, not the worker's request."""

    worker_name: str
    purpose: str
    amount: Decimal
    message: str | None  # only while the request is open
    needed_by: date | None
    open: bool
    created_at: datetime
    still_needed: Decimal


# --------------------------------------------------------------------------- papers: requests
class VolunteerSave(StrictModel):
    contact_phone: RequiredPhone
    city: required_text(100)
    areas: ServiceAreas = []  # empty: the whole city
    skills: HelpKinds
    times: Annotated[list[HelpTime], Field(min_length=1)]
    about: optional_text(300) = None


class VolunteerPause(StrictModel):
    paused: bool


class PaperHelpCreate(StrictModel):
    kind: PaperHelpKind
    details: optional_text(500) = None
    city: required_text(100)
    area: optional_text(80) = None
    times: list[HelpTime] = []  # empty: any time


class OfferCreate(StrictModel):
    message: optional_text(300) = None


class MatchEnd(StrictModel):
    reason: optional_text(300) = None


# --------------------------------------------------------------------------- papers: responses
class Contact(BaseModel):
    name: str
    phone: str | None


class Offer(BaseModel):
    """A volunteer, as the worker sees them."""

    id: uuid.UUID
    status: str
    name: str
    about: str | None
    city: str
    areas: list[str]
    times: list[HelpTime]
    message: str | None
    phone: str | None  # only while accepted


class _PaperHelp(BaseModel):
    id: uuid.UUID
    kind: str
    details: str | None
    city: str
    area: str | None
    times: list[HelpTime]
    created_at: datetime


class PaperHelpOut(_PaperHelp):
    """For the worker."""

    status: str
    closed_at: datetime | None
    offers: list[Offer]


class PaperHelpHome(BaseModel):
    requests: list[PaperHelpOut]
    # A starting point for the next request.
    suggested_city: str | None
    suggested_area: str | None


class OpenPaperHelp(_PaperHelp):
    """For volunteers: no name, no number."""

    near: bool  # in one of the areas the volunteer named


class VolunteerMatchOut(_PaperHelp):
    """For the volunteer who offered. `id` is the offer."""

    status: str
    message: str | None
    worker: Contact | None  # only while accepted


class VolunteerOut(BaseModel):
    status: str
    contact_phone: str
    city: str
    areas: list[str]
    skills: list[str]
    times: list[HelpTime]
    about: str | None
    decision_reason: str | None


class VolunteerHome(BaseModel):
    profile: VolunteerOut | None  # None: not a volunteer yet
    open_requests: list[OpenPaperHelp]
    matches: list[VolunteerMatchOut]  # newest first
