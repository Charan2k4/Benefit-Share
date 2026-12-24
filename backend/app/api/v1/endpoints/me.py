"""Endpoints about the signed-in user, available to every role."""

from fastapi import APIRouter

from app.api.deps import ConfirmedContact, CurrentProfile, CurrentUser, DbSession
from app.core.constants import AccountStatus
from app.core.errors import PermissionDeniedError
from app.repositories.profiles import ProfileRepository
from app.schemas.organisation import ApplicationOut, RecoveryOut
from app.schemas.profile import MeResponse, ProfileOut, ProfileUpdate
from app.services import applications, recovery
from app.services import profiles as profile_service
from app.services.contacts import sync_contact

router = APIRouter(prefix="/me", tags=["me"])


@router.get("", response_model=MeResponse)
def read_me(user: CurrentUser, contact: ConfirmedContact, db: DbSession) -> MeResponse:
    """Returns the trusted role from the database. The frontend uses this, not
    anything stored in the browser, to decide which pages to show.

    A number or email confirmed since the last visit is copied into the profile."""
    profile = ProfileRepository(db).get(user.user_id)
    if profile is None:
        application = applications.latest_for(db, user.user_id)
        request = recovery.latest_for(db, user.user_id)
        return MeResponse(
            user_id=user.user_id,
            email=contact.email,
            phone=contact.phone,
            has_profile=False,
            profile=None,
            application=ApplicationOut.model_validate(application) if application else None,
            recovery=RecoveryOut.model_validate(request) if request else None,
        )
    if profile.account_status != AccountStatus.ACTIVE.value:
        raise PermissionDeniedError("Your account is not active. Please contact support.", code="account_inactive")
    profile = sync_contact(db, profile, contact)
    return MeResponse(
        user_id=user.user_id,
        email=contact.email,
        phone=contact.phone,
        has_profile=True,
        profile=ProfileOut.model_validate(profile),
    )


@router.patch("/profile", response_model=ProfileOut)
def update_my_profile(update: ProfileUpdate, profile: CurrentProfile, db: DbSession) -> ProfileOut:
    return ProfileOut.model_validate(profile_service.update_account(db, profile, update))
