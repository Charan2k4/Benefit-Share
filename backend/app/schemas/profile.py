"""Profile request/response schemas.

Response models list fields explicitly, so internal columns can never leak by
accident when a model gains new columns.
"""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from app.core.constants import Role
from app.schemas.common import FullName, Language, Phone, StrictModel, optional_text


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: str
    phone: str | None
    preferred_language: str
    role: Role
    account_status: str
    created_at: datetime
    updated_at: datetime


class MeResponse(BaseModel):
    """Who am I? Returned for any signed-in user, even before onboarding."""

    user_id: uuid.UUID
    email: str | None
    has_profile: bool
    profile: ProfileOut | None


class ProfileUpdate(StrictModel):
    """Fields a user may change about themselves. Role/status/email are absent on purpose."""

    full_name: FullName | None = None
    phone: Phone = None
    preferred_language: Language | None = None


class WorkerProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    general_location: str | None
    profile_information: str | None
    verification_status: str
    updated_at: datetime


class WorkerProfileUpdate(StrictModel):
    general_location: optional_text(120) = None
    profile_information: optional_text(1000) = None


class SocietySummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    society_name: str
    city: str


class EmployerProfileOut(BaseModel):
    household_name: str | None
    household_size: int | None
    household_address: str | None
    additional_information: str | None
    society: SocietySummary | None
    # Shared with workers so they can send a connection request (M4).
    connection_code: str
    updated_at: datetime


class EmployerProfileUpdate(StrictModel):
    household_name: Annotated[str | None, Field(default=None, min_length=2, max_length=100)] = None
    household_size: Annotated[int | None, Field(default=None, ge=1, le=50)] = None
    household_address: optional_text(300) = None
    additional_information: optional_text(1000) = None
    # null clears the affiliation; omitted leaves it unchanged.
    society_id: uuid.UUID | None = None


class WorkerProfileResponse(BaseModel):
    profile: ProfileOut
    worker: WorkerProfileOut


class EmployerProfileResponse(BaseModel):
    profile: ProfileOut
    employer: EmployerProfileOut
