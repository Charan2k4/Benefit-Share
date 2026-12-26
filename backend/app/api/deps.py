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
from functools import lru_cache
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import AccountStatus, Role
from app.core.database import get_db
from app.core.errors import AuthenticationError, PermissionDeniedError
from app.core.security import AuthenticatedUser, TokenVerifier
from app.models import Profile
from app.repositories.auth_users import AuthContact, AuthUserRepository
from app.repositories.profiles import ProfileRepository
from app.services import demo_access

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
# Worker or employer: used by endpoints shared by both sides of an employment.
# The service additionally checks that the caller is a party to the record.
EmploymentPartyDep = Annotated[Profile, Depends(require_roles(Role.WORKER, Role.EMPLOYER))]
