"""Endpoints about the signed-in user, available to every role."""

from fastapi import APIRouter

from app.api.deps import CurrentProfile, CurrentUser, DbSession
from app.core.constants import AccountStatus
from app.core.errors import PermissionDeniedError
from app.repositories.profiles import ProfileRepository
from app.schemas.profile import MeResponse, ProfileOut, ProfileUpdate
from app.services import profiles as profile_service

router = APIRouter(prefix="/me", tags=["me"])


@router.get("", response_model=MeResponse)
def read_me(user: CurrentUser, db: DbSession) -> MeResponse:
    """Returns the trusted role from the database. The frontend uses this, not
    anything stored in the browser, to decide which dashboard to show."""
    profile = ProfileRepository(db).get(user.user_id)
    if profile is not None and profile.account_status != AccountStatus.ACTIVE.value:
        raise PermissionDeniedError("Your account is not active. Please contact support.", code="account_inactive")
    return MeResponse(
        user_id=user.user_id,
        email=user.email,
        has_profile=profile is not None,
        profile=ProfileOut.model_validate(profile) if profile else None,
    )


@router.patch("/profile", response_model=ProfileOut)
def update_my_profile(update: ProfileUpdate, profile: CurrentProfile, db: DbSession) -> ProfileOut:
    return ProfileOut.model_validate(profile_service.update_account(db, profile, update))
