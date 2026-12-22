"""Onboarding: turning a verified Supabase account into an application profile."""

from typing import Literal

from pydantic import Field

from app.schemas.common import FullName, Language, Phone, StrictModel


class PublicOnboardingRequest(StrictModel):
    # Only the two publicly available roles can be requested here. Anything else
    # (including "society_admin") fails validation with 422.
    account_type: Literal["worker", "employer"]
    full_name: FullName
    phone: Phone = None
    preferred_language: Language = "en"


class SocietyAdminOnboardingRequest(StrictModel):
    invitation_token: str = Field(min_length=20, max_length=200)
    full_name: FullName
    phone: Phone = None
    preferred_language: Language = "en"
