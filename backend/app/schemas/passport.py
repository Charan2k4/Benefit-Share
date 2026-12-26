"""Employment Passport (M7): a worker's confirmed work, shown only through links the worker makes."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field

from app.schemas.common import StrictModel, optional_text

# What a worker can add to a link. The name, the member date and the chosen jobs are always there.
PassportSection = Literal["location", "about", "attendance"]


class PassportJob(BaseModel):
    """Name and city of the household only: never its address, phone number or email."""

    id: uuid.UUID
    reference: str | None  # the same number as on the employment letter; null: not from the app
    entered_by: Literal["worker", "employer"]
    # "own": only the worker says so. "confirmed": worker and household agree.
    state: Literal["waiting", "confirmed", "disputed", "own"]
    household: str
    city: str | None
    work_description: str
    start_date: date
    end_date: date | None  # null: still works there
    confirmed_on: date | None  # when the household last confirmed the details
    worker_agreed: bool
    days_confirmed: int | None  # work days the household confirmed in the app
    monthly_salary: Decimal | None  # only if the worker chose to show it


class Passport(BaseModel):
    worker_name: str
    location: str | None
    about: str | None
    phone_verified: bool
    member_since: date
    # Months with at least one of these jobs, without the ones only the worker wrote down.
    # Two jobs in one month count once.
    months_of_work: int
    includes_salary: bool
    jobs: list[PassportJob]
    expires_at: datetime | None  # null: the worker looks at their own passport


class PassportChoice(StrictModel):
    """Exactly what a link shows. Nothing is added that the worker did not choose."""

    job_ids: Annotated[
        list[uuid.UUID], Field(min_length=1, max_length=80), AfterValidator(lambda ids: list(dict.fromkeys(ids)))
    ]
    sections: Annotated[list[PassportSection], AfterValidator(lambda items: sorted(set(items)))] = []
    include_salary: bool = False


class PassportShareCreate(PassportChoice):
    days: Literal[1, 7, 30] = 7
    shared_with: optional_text(100) = None


class PassportShareOut(BaseModel):
    id: uuid.UUID
    shared_with: str | None
    includes_salary: bool
    sections: list[str]
    jobs: int  # how many jobs it shows
    created_at: datetime
    expires_at: datetime
    revoked_at: datetime | None
    works: bool  # false: switched off by the worker, or its time is over
    views: int
    last_viewed_at: datetime | None


class PassportShareCreated(PassportShareOut):
    # Shown once: only a fingerprint of it is stored.
    token: str
