"""Help with money (from households) and with papers (from volunteers), M8.

What each side may see is decided here:

* A household sees one request and its own answers. Not who else was asked, and
  not what others promised or gave, only how much is still needed.
* A volunteer sees what kind of help is needed, where and when. The worker's
  name, number and own words appear only after the worker accepted the volunteer.
* Copies of papers are never part of a request. The worker shares each one with
  one person and can take the permission back.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from app.core.constants import AssistanceKind, AssistancePurpose, HelpTime, PaperHelpKind, PaymentMethod
from app.schemas.common import RequiredPhone, StrictModel, optional_text, required_text
from app.schemas.files import SharedFile
from app.schemas.organisation import ServiceAreas
from app.schemas.salary import PositiveAmount


def _unique(values: list) -> list:
    return list(dict.fromkeys(values))


HelpKinds = Annotated[list[PaperHelpKind], Field(min_length=1), AfterValidator(_unique)]


# --------------------------------------------------------------------------- money: requests
class AssistanceDetails(StrictModel):
    """`gift`: money that is not paid back, `loan`: money to pay back, `other`: something else, for example a bed."""

    kind: AssistanceKind = AssistanceKind.GIFT
    purpose: AssistancePurpose
    amount: PositiveAmount | None = None
    repay_plan: optional_text(300) = None  # only for a loan
    message: optional_text(500) = None
    needed_by: date | None = None
    # The worker chooses who is asked, by the work they do there. A draft may still be without.
    employment_ids: Annotated[list[uuid.UUID], Field(max_length=20), AfterValidator(_unique)] = []

    @model_validator(mode="after")
    def _fields_match_the_kind(self) -> "AssistanceDetails":
        if self.repay_plan is not None and self.kind is not AssistanceKind.LOAN:
            raise ValueError("Paying back is only for a loan.")
        if self.amount is not None and self.kind is AssistanceKind.OTHER:
            raise ValueError("An amount is only for help with money.")
        return self


class AssistanceCreate(AssistanceDetails):
    draft: bool = False  # true: only saved, nobody is asked yet
    client_reference: uuid.UUID


class AssistanceShare(StrictModel):
    employment_id: uuid.UUID


class PledgeCreate(StrictModel):
    amount: PositiveAmount | None = None  # may be left out only for "other" help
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
    worker_amount: Decimal | None
    employer_reply: str | None
    voided_at: datetime | None
    void_reason: str | None
    created_at: datetime


class _HouseholdPart(BaseModel):
    """What one household promised and gave for one request."""

    id: uuid.UUID
    declined: bool
    offered: bool  # there is an open promise, with or without an amount
    promised: Decimal  # not given yet
    promise_note: str | None
    given: Decimal  # written down by the household
    received: Decimal  # confirmed by the worker
    contributions: list[ContributionOut]
    files: list[SharedFile]  # copies of papers the worker shared with this household


class AskedHousehold(_HouseholdPart):
    """For the worker."""

    employer_id: uuid.UUID
    name: str
    removed: bool  # does not see the request any more


class AssistanceOut(BaseModel):
    """For the worker."""

    id: uuid.UUID
    # draft, shared (nobody answered), offered, partly (some money confirmed), received (all of it), closed
    state: str
    kind: str
    purpose: str
    amount: Decimal | None
    repay_plan: str | None
    message: str | None
    needed_by: date | None
    open: bool
    created_at: datetime
    shared_at: datetime | None
    closed_at: datetime | None
    given: Decimal
    received: Decimal
    promised: Decimal
    still_needed: Decimal | None  # null: no amount was asked for
    households: list[AskedHousehold]
    draft_homes: list[uuid.UUID]  # the jobs a draft is meant for; they cannot see it


class SharedAssistance(_HouseholdPart):
    """For a household. `id` is the household's own part, not the worker's request."""

    worker_name: str
    kind: str
    purpose: str
    amount: Decimal | None
    repay_plan: str | None
    message: str | None  # only while the request is open
    needed_by: date | None
    open: bool
    created_at: datetime
    still_needed: Decimal | None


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
    city: str
    area: str | None
    times: list[HelpTime]
    created_at: datetime


class PaperHelpOut(_PaperHelp):
    """For the worker."""

    status: str
    details: str | None
    closed_at: datetime | None
    offers: list[Offer]


class PaperHelpHome(BaseModel):
    requests: list[PaperHelpOut]
    # A starting point for the next request.
    suggested_city: str | None
    suggested_area: str | None


class OpenPaperHelp(_PaperHelp):
    """For volunteers: no name, no number, none of the worker's own words."""

    near: bool  # in one of the areas the volunteer named


class VolunteerMatchOut(_PaperHelp):
    """For the volunteer who offered. `id` is the offer."""

    status: str
    message: str | None
    # Only while accepted:
    worker: Contact | None
    details: str | None
    files: list[SharedFile]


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
