"""Employment Passport (M7): a worker's confirmed work, shown only through links the worker makes."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel

from app.schemas.common import StrictModel, optional_text


class PassportJob(BaseModel):
    """Name and city of the household only: never its address, phone number or email."""

    reference: str  # the same number as on the employment letter
    household: str
    city: str | None
    work_description: str
    start_date: date
    end_date: date | None  # null: still works there
    confirmed_on: date  # when the household last confirmed the details
    worker_agreed: bool
    days_confirmed: int  # work days the household confirmed in the app
    monthly_salary: Decimal | None  # only if the worker chose to show it


class Passport(BaseModel):
    worker_name: str
    location: str | None
    about: str | None
    phone_verified: bool
    member_since: date
    months_of_work: int  # months with at least one job; two jobs in one month count once
    includes_salary: bool
    jobs: list[PassportJob]
    expires_at: datetime | None  # null: the worker looks at their own passport


class PassportShareCreate(StrictModel):
    days: Literal[1, 7, 30] = 7
    include_salary: bool = False
    shared_with: optional_text(100) = None


class PassportShareOut(BaseModel):
    id: uuid.UUID
    shared_with: str | None
    includes_salary: bool
    created_at: datetime
    expires_at: datetime
    works: bool  # false: switched off by the worker, or its time is over
    views: int
    last_viewed_at: datetime | None


class PassportShareCreated(PassportShareOut):
    # Shown once: only a fingerprint of it is stored.
    token: str
