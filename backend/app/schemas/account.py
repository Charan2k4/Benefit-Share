"""Closing an account, the agreement to the terms, and "Your Numbers"."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel

from app.schemas.common import StrictModel


class TermsAccept(StrictModel):
    version: str


class DeletionCreate(StrictModel):
    # The person ticked: "I understand what is deleted and what is kept".
    understood: Literal[True]


class DeletionOut(BaseModel):
    """The state of the request, and what closing this account means today."""

    status: Literal["none", "pending"]
    requested_at: datetime | None
    # Until then the person can keep the account.
    scheduled_for: datetime | None
    # Pending, but the BenefitShare team still has to do something.
    delayed: bool
    # Why this account cannot be closed now (for example "last_administrator").
    blocked: str | None
    active_jobs: int
    running_placements: int
    # Salary that is still open in the records of this person's jobs.
    money_open: Decimal


class NumberOut(BaseModel):
    code: str
    count: int


class NumbersOut(BaseModel):
    """Counted from the person's own records. Nothing is estimated."""

    since: datetime
    items: list[NumberOut]
