"""Onboarding = creating the application profile for a verified Supabase user.

This is the ONLY place a role is ever assigned, and it happens on the server:

* Worker / Employer: chosen by the user, but restricted to those two values by
  the request schema. Nothing the browser sends can produce "society_admin".
* Society admin: only by presenting a valid, unexpired, unused invitation that
  was issued to the same email address as the verified account.

Profiles are created once. A second attempt returns 409 Conflict, so a worker
cannot "re-onboard" as an employer.
"""

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import AccountStatus, MembershipRole, MembershipStatus, Role
from app.core.errors import AppError, ConflictError, PermissionDeniedError
from app.core.security import AuthenticatedUser
from app.models import EmployerProfile, Profile, SocietyMember, WorkerProfile
from app.repositories.profiles import ProfileRepository
from app.repositories.societies import InvitationRepository
from app.schemas.onboarding import PublicOnboardingRequest, SocietyAdminOnboardingRequest
from app.services.invitations import InvalidInvitationError, get_valid_invitation, utc_now

PROFILE_EXISTS_MESSAGE = "Your account is already set up."


class EmailNotVerifiedError(PermissionDeniedError):
    code = "email_not_verified"
    message = "Please verify your email address before continuing."


class InvitationEmailMismatchError(AppError):
    status_code = 400
    code = "invitation_email_mismatch"
    message = "This invitation was sent to a different email address. Log in with the invited email."


def _require_new_verified_user(db: Session, user: AuthenticatedUser, email_confirmed: bool) -> str:
    if not email_confirmed or not user.email:
        raise EmailNotVerifiedError()
    repo = ProfileRepository(db)
    if repo.get(user.user_id) is not None or repo.exists_with_email(user.email):
        raise ConflictError(PROFILE_EXISTS_MESSAGE, code="profile_exists")
    return user.email


def _commit_or_conflict(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        # Two simultaneous onboarding requests: the primary key / unique email
        # constraint lets exactly one win.
        db.rollback()
        raise ConflictError(PROFILE_EXISTS_MESSAGE, code="profile_exists") from exc


def onboard_public_user(
    db: Session, user: AuthenticatedUser, request: PublicOnboardingRequest, *, email_confirmed: bool
) -> Profile:
    email = _require_new_verified_user(db, user, email_confirmed)
    role = Role(request.account_type)
    profile = Profile(
        id=user.user_id,
        full_name=request.full_name,
        email=email,
        phone=request.phone,
        preferred_language=request.preferred_language,
        role=role.value,
        account_status=AccountStatus.ACTIVE.value,
    )
    detail = WorkerProfile(user_id=user.user_id) if role is Role.WORKER else EmployerProfile(user_id=user.user_id)
    db.add(profile)
    db.flush()  # the role-specific row references (profiles.id, profiles.role)
    db.add(detail)
    _commit_or_conflict(db)
    db.refresh(profile)
    return profile


def onboard_society_admin(
    db: Session, user: AuthenticatedUser, request: SocietyAdminOnboardingRequest, *, email_confirmed: bool
) -> Profile:
    email = _require_new_verified_user(db, user, email_confirmed)
    invitation, society = get_valid_invitation(db, request.invitation_token)
    if invitation.invited_email != email:
        raise InvitationEmailMismatchError()

    profile = Profile(
        id=user.user_id,
        full_name=request.full_name,
        email=email,
        phone=request.phone,
        preferred_language=request.preferred_language,
        role=Role.SOCIETY_ADMIN.value,
        account_status=AccountStatus.ACTIVE.value,
    )
    db.add(profile)
    db.flush()
    db.add(
        SocietyMember(
            society_id=society.id,
            user_id=user.user_id,
            membership_role=MembershipRole.ADMIN.value,
            status=MembershipStatus.ACTIVE.value,
        )
    )
    # Conditional UPDATE ... WHERE used_at IS NULL: only one request can claim it.
    if not InvitationRepository(db).mark_used(invitation.id, user.user_id, utc_now()):
        db.rollback()
        raise InvalidInvitationError()
    _commit_or_conflict(db)
    db.refresh(profile)
    return profile
