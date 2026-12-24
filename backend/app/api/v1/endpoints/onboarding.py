"""Create the application profile after the login was confirmed by Supabase Auth."""

from fastapi import APIRouter, status

from app.api.deps import ConfirmedContact, CurrentUser, DbSession
from app.schemas.onboarding import PublicOnboardingRequest, SocietyAdminOnboardingRequest
from app.schemas.organisation import ApplicationCreate, ApplicationOut, RecoveryCreate, RecoveryOut
from app.schemas.profile import ProfileOut
from app.services import applications, recovery
from app.services import onboarding as onboarding_service

router = APIRouter(prefix="/onboarding", tags=["onboarding"])


@router.post("", response_model=ProfileOut, status_code=status.HTTP_201_CREATED)
def onboard(request: PublicOnboardingRequest, user: CurrentUser, contact: ConfirmedContact, db: DbSession):
    """Worker (confirmed mobile number) or employer (confirmed email) only."""
    return ProfileOut.model_validate(onboarding_service.onboard_public_user(db, user, contact, request))


@router.post("/society-admin", response_model=ProfileOut, status_code=status.HTTP_201_CREATED)
def onboard_society_admin(
    request: SocietyAdminOnboardingRequest, user: CurrentUser, contact: ConfirmedContact, db: DbSession
):
    """With an invitation link sent to this email address."""
    return ProfileOut.model_validate(onboarding_service.onboard_society_admin(db, user, contact, request))


@router.post("/application", response_model=ApplicationOut, status_code=status.HTTP_201_CREATED)
def apply(request: ApplicationCreate, user: CurrentUser, contact: ConfirmedContact, db: DbSession):
    """A society or staffing agency asks to join. Gives no access until approved."""
    return ApplicationOut.model_validate(applications.submit(db, user, contact, request))


@router.post("/application/withdraw", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_application(user: CurrentUser, db: DbSession) -> None:
    applications.withdraw(db, user)


@router.post("/recovery", response_model=RecoveryOut, status_code=status.HTTP_201_CREATED)
def ask_for_old_account(request: RecoveryCreate, user: CurrentUser, contact: ConfirmedContact, db: DbSession):
    """A worker signed in with a new number and wants their old account back."""
    return RecoveryOut.model_validate(recovery.submit(db, user, contact, request))
