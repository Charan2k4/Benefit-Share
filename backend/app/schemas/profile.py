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
from app.schemas.organisation import ApplicationOut, RecoveryOut


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: str | None
    phone: str | None
    # True after an SMS code sent to this number was entered.
    phone_verified: bool
    preferred_language: str
    role: Role
    account_status: str
    # The person still has to agree to the current terms and privacy policy.
    needs_terms: bool
    terms_accepted_at: datetime | None
    created_at: datetime
    updated_at: datetime


class MeResponse(BaseModel):
    """Who am I? Returned for any signed-in user, even before onboarding."""

    user_id: uuid.UUID
    # Confirmed by Supabase Auth: the email link was opened / the SMS code was entered.
    email: str | None
    phone: str | None
    has_profile: bool
    profile: ProfileOut | None
    # The version of the terms and the privacy policy that counts now.
    terms_version: str
    # Set while the account waits to be closed.
    deletion_on: datetime | None = None
    # Only for users without a profile: what they are waiting for.
    application: ApplicationOut | None = None
    recovery: RecoveryOut | None = None


class ProfileUpdate(StrictModel):
    """Fields a user may change about themselves. Role, status and email are absent
    on purpose. A phone number used for login changes only through an SMS code."""

    full_name: FullName | None = None
    phone: Phone = None
    preferred_language: Language | None = None


class WorkerProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    general_location: str | None
    profile_information: str | None
    verification_status: str
    # Privacy choices: may households and organisations see the area, may organisations send invitations?
    share_location: bool
    allow_invitations: bool
    updated_at: datetime


class WorkerProfileUpdate(StrictModel):
    general_location: optional_text(120) = None
    profile_information: optional_text(1000) = None
    share_location: bool | None = None
    allow_invitations: bool | None = None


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
    # Shared with workers so they can send a request to join the household.
    # (Database column: employer_profiles.connection_code.)
    household_code: str
    # False: it expired or the household switched it off.
    household_code_works: bool
    household_code_expires_at: datetime | None
    updated_at: datetime


class EmployerProfileUpdate(StrictModel):
    household_name: Annotated[str | None, Field(default=None, min_length=2, max_length=100)] = None
    household_size: Annotated[int | None, Field(default=None, ge=1, le=50)] = None
    household_address: optional_text(300) = None
    additional_information: optional_text(1000) = None
    # null clears the affiliation; omitted leaves it unchanged. The society confirms it.
    society_id: uuid.UUID | None = None
    # Building and flat, for the society (kept with the affiliation, not here).
    society_unit: optional_text(40) = None


class WorkerProfileResponse(BaseModel):
    profile: ProfileOut
    worker: WorkerProfileOut


class EmployerProfileResponse(BaseModel):
    profile: ProfileOut
    employer: EmployerProfileOut
