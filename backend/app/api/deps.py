"""Authentication and authorization dependencies.

How a protected request is checked, step by step:

1. `get_authenticated_user` reads the `Authorization: Bearer <token>` header and
   verifies the Supabase JWT (signature, issuer, audience, expiry).
2. `get_current_profile` loads that user's profile from the database. The role
   comes from here, never from the token's user_metadata or the request body.
   Suspended/deactivated accounts are rejected.
3. `require_roles(...)` allows only the listed roles to use an endpoint.

Every protected endpoint declares one of these dependencies, so authorization
is enforced on the server no matter what the frontend does.
"""

from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import AccountStatus, HelperRight, Role
from app.core.database import get_db
from app.core.errors import AuthenticationError, PermissionDeniedError
from app.core.security import AuthenticatedUser, TokenVerifier
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import Profile, Society
from app.repositories.auth_users import AuthContact, AuthUserRepository
from app.repositories.profiles import ProfileRepository
from app.services import demo_access, societies, society_helpers

_bearer = HTTPBearer(auto_error=False)

DbSession = Annotated[Session, Depends(get_db)]


@lru_cache
def get_token_verifier() -> TokenVerifier:
    return TokenVerifier(get_settings())


def get_authenticated_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    verifier: Annotated[TokenVerifier, Depends(get_token_verifier)],
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise AuthenticationError()
    visitor = demo_access.read_session(credentials.credentials, get_settings())
    if visitor is not None:  # only on the demo website
        demo_access.require_reading(request.method, request.url.path)
        return visitor
    return verifier.verify(credentials.credentials)


CurrentUser = Annotated[AuthenticatedUser, Depends(get_authenticated_user)]


def get_confirmed_contact(user: CurrentUser, db: DbSession) -> AuthContact:
    """The email and phone number Supabase has confirmed for this login."""
    return AuthUserRepository(db).confirmed_contact(user.user_id)


ConfirmedContact = Annotated[AuthContact, Depends(get_confirmed_contact)]


def get_current_profile(user: CurrentUser, db: DbSession) -> Profile:
    profile = ProfileRepository(db).get(user.user_id)
    if profile is None:
        raise PermissionDeniedError("Please finish setting up your account.", code="onboarding_required")
    if profile.account_status != AccountStatus.ACTIVE.value:
        raise PermissionDeniedError("Your account is not active. Please contact support.", code="account_inactive")
    return profile


CurrentProfile = Annotated[Profile, Depends(get_current_profile)]


def require_roles(*allowed: Role) -> Callable[[Profile], Profile]:
    allowed_values = {role.value for role in allowed}

    def dependency(profile: CurrentProfile) -> Profile:
        if profile.role not in allowed_values:
            raise PermissionDeniedError(code="role_forbidden")
        return profile

    return dependency


WorkerProfileDep = Annotated[Profile, Depends(require_roles(Role.WORKER))]
EmployerProfileDep = Annotated[Profile, Depends(require_roles(Role.EMPLOYER))]
SocietyAdminProfileDep = Annotated[Profile, Depends(require_roles(Role.SOCIETY_ADMIN))]
AgencyProfileDep = Annotated[Profile, Depends(require_roles(Role.STAFFING_AGENCY))]
HelperProfileDep = Annotated[Profile, Depends(require_roles(Role.SOCIETY_HELPER))]
require_operator = require_roles(Role.OPERATOR)
OperatorProfileDep = Annotated[Profile, Depends(require_operator)]
# Helping workers with papers. Not the team, which approves volunteers, and not office
# helpers, whose access depends on a society.
VolunteerProfileDep = Annotated[
    Profile,
    Depends(require_roles(Role.VOLUNTEER, Role.WORKER, Role.EMPLOYER, Role.SOCIETY_ADMIN, Role.STAFFING_AGENCY)),
]
# Worker or employer: used by endpoints shared by both sides of an employment.
# The service additionally checks that the caller is a party to the record.
EmploymentPartyDep = Annotated[Profile, Depends(require_roles(Role.WORKER, Role.EMPLOYER))]


# --------------------------------------------------------------------------- a society's office
@dataclass(frozen=True)
class SocietyOffice:
    """Who acts, and for which society. Always the caller's own society."""

    profile: Profile
    society: Society


def society_office(*rights: HelperRight) -> Callable[..., SocietyOffice]:
    """Administrators may do everything. An office helper needs the administrator's
    approval and one of `rights`."""

    def dependency(
        profile: Annotated[Profile, Depends(require_roles(Role.SOCIETY_ADMIN, Role.SOCIETY_HELPER))], db: DbSession
    ) -> SocietyOffice:
        if profile.role == Role.SOCIETY_ADMIN.value:
            return SocietyOffice(profile, societies.get_admin_society(db, profile))
        return SocietyOffice(profile, society_helpers.require_right(db, profile, *rights))

    return dependency


HomesOffice = Annotated[SocietyOffice, Depends(society_office(HelperRight.HOMES))]
WorkersOffice = Annotated[SocietyOffice, Depends(society_office(HelperRight.WORKERS))]
# The list of homes is also needed to say where a worker works.
HomesReader = Annotated[SocietyOffice, Depends(society_office(HelperRight.HOMES, HelperRight.WORKERS))]
ReportOffice = Annotated[SocietyOffice, Depends(society_office(HelperRight.REPORT))]


def get_supabase_admin() -> Callable[[], SupabaseAdmin]:
    """Made only when it is needed: without the secret key everything else still works."""
    return lambda: SupabaseAdmin(get_settings())
