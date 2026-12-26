"""Onboarding: turning a confirmed Supabase login into an application profile."""

from typing import Literal

from pydantic import Field, model_validator

from app.schemas.common import FullName, Language, Phone, StrictModel, optional_text


class PublicOnboardingRequest(StrictModel):
    """Workers and employers can join on their own. Societies and agencies apply
    instead (see ApplicationCreate); any other value fails with 422."""

    account_type: Literal["worker", "employer"]
    full_name: FullName
    preferred_language: Language = "en"
    # Ticked in the form. Without it the app asks on the first page after the login.
    accept_terms: bool = False
    # Employers may give a contact number. A worker's number is never taken from
    # here: it is the one Supabase confirmed with an SMS code.
    phone: Phone = None
    # Workers may already say where they work and what they do.
    general_location: optional_text(120) = None
    profile_information: optional_text(1000) = None

    @model_validator(mode="after")
    def _fields_match_account_type(self) -> "PublicOnboardingRequest":
        if self.account_type == "worker" and self.phone:
            raise ValueError("A worker's mobile number comes from the SMS code, not from this form.")
        if self.account_type == "employer" and (self.general_location or self.profile_information):
            raise ValueError("Work details are only for workers.")
        return self


class SocietyAdminOnboardingRequest(StrictModel):
    invitation_token: str = Field(min_length=20, max_length=200)
    full_name: FullName
    phone: Phone = None
    preferred_language: Language = "en"
    accept_terms: bool = False
