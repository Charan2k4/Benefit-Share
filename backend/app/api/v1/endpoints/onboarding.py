"""Create the application profile after Supabase sign-up + email verification."""

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession, EmailConfirmed
from app.schemas.onboarding import PublicOnboardingRequest, SocietyAdminOnboardingRequest
from app.schemas.profile import ProfileOut
from app.services import onboarding as onboarding_service

router = APIRouter(prefix="/onboarding", tags=["onboarding"])


@router.post("", response_model=ProfileOut, status_code=status.HTTP_201_CREATED)
def onboard(request: PublicOnboardingRequest, user: CurrentUser, email_confirmed: EmailConfirmed, db: DbSession):
    """Worker or employer only. Society admins must use the invitation endpoint."""
    profile = onboarding_service.onboard_public_user(db, user, request, email_confirmed=email_confirmed)
    return ProfileOut.model_validate(profile)


@router.post("/society-admin", response_model=ProfileOut, status_code=status.HTTP_201_CREATED)
def onboard_society_admin(
    request: SocietyAdminOnboardingRequest, user: CurrentUser, email_confirmed: EmailConfirmed, db: DbSession
):
    profile = onboarding_service.onboard_society_admin(db, user, request, email_confirmed=email_confirmed)
    return ProfileOut.model_validate(profile)
