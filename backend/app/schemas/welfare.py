"""Government schemes, the short questions, applications and papers (M7)."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.core.constants import ApplyAt, DocumentKind, SchemeCategory, SchemeGroup, WelfareStatus
from app.schemas.common import StrictModel, optional_text

# "suits": every condition we can check fits. It is a hint, never a decision by the government.
Match = Literal["suits", "maybe", "not_now", "have"]


class Answers(StrictModel):
    """The short questions. Every answer may be left out: then the result is "maybe"."""

    age: Annotated[int | None, Field(ge=14, le=100)] = None
    gender: Literal["woman", "man", "other"] | None = None
    monthly_income: Annotated[int | None, Field(ge=0, le=1_000_000)] = None  # own income in rupees
    family_income: Literal["up_to_3_lakh", "up_to_8_lakh", "over_8_lakh"] | None = None  # whole family, a year
    high_earner: bool | None = None  # somebody in the household earns more than Rs. 10,000 a month
    pays_income_tax: bool | None = None
    has_pf_esi: bool | None = None
    has_bank_account: bool | None = None
    has_eshram: bool | None = None
    has_ayushman: bool | None = None
    has_ration_card: bool | None = None
    has_gas: bool | None = None
    lives_in_city: bool | None = None
    owns_house: bool | None = None
    expecting: Literal["first_child", "second_child", "no"] | None = None
    young_daughter: bool | None = None  # younger than 10
    elder_70: bool | None = None  # somebody in the family is 70 or older


class EligibilityOut(BaseModel):
    answers: Answers
    answered_at: datetime | None  # null: nothing answered yet
    # The agreed salaries added up, as a starting point for the question about income.
    income_in_app: int | None


# --------------------------------------------------------------------------- applications and papers
class ApplicationSave(StrictModel):
    status: WelfareStatus
    applied_on: date | None = None
    note: optional_text(300) = None
    # "Remind me on this day to ask again."
    follow_up_on: date | None = None


class ApplicationNote(BaseModel):
    """What the worker wrote down. The government decides, not this app."""

    status: WelfareStatus
    applied_on: date | None
    note: str | None
    follow_up_on: date | None
    updated_at: datetime


class DocumentSave(StrictModel):
    valid_until: date | None = None


class DocumentOut(BaseModel):
    kind: DocumentKind
    valid_until: date | None


# --------------------------------------------------------------------------- schemes
class SchemeSummary(BaseModel):
    slug: str
    group: SchemeGroup
    category: SchemeCategory
    name: str
    official_name: str
    purpose: str
    # Both only for workers who answered the questions.
    match: Match | None
    # The first condition that does not fit, or (maybe) the first one the answers do not tell.
    reason: str | None
    application: ApplicationNote | None
    last_verified_on: date
    needs_check: bool


class ConditionOut(BaseModel):
    text: str
    # true: fits, false: does not fit, null: cannot be known from the answers
    fits: bool | None


class SchemeDocumentOut(BaseModel):
    text: str
    kind: DocumentKind | None
    have: bool


class SchemeDetail(SchemeSummary):
    id: uuid.UUID
    language: str  # the language of the texts (English when there is no translation yet)
    benefits: list[str]
    conditions: list[ConditionOut]
    documents: list[SchemeDocumentOut]
    steps: list[str]
    notes: list[str]
    check_note: str | None
    phones: list[str]
    official_url: str
    apply_url: str | None
    apply_at: ApplyAt | None  # where people apply; null: ask at the office
    sources: list[str]
