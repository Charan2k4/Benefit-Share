"""Onboarding = creating the application profile for a confirmed Supabase login.

This module and `applications.py` are the ONLY places a role is ever assigned,
and it always happens on the server:

* Worker: needs a mobile number confirmed with an SMS code. The number is read
  from Supabase Auth, never from the form.
* Employer: needs a confirmed mobile number or a confirmed email address.
* Society administrator: needs a valid, unexpired, unused invitation and the
  confirmed email address it was issued to (or an approved application).
* Staffing agency: only through an approved application.

Profiles are created once. A second attempt returns 409 Conflict, so a worker
cannot "re-onboard" as an employer.
"""

import uuid

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import AccountStatus, MembershipRole, MembershipStatus, Role
from app.core.errors import AppError, ConflictError, PermissionDeniedError
from app.core.security import AuthenticatedUser
from app.models import EmployerProfile, Profile, SocietyMember, WorkerProfile
from app.models.base import utcnow
from app.repositories.auth_users import AuthContact
from app.repositories.profiles import ProfileRepository
from app.repositories.societies import InvitationRepository
from app.schemas.onboarding import PublicOnboardingRequest, SocietyAdminOnboardingRequest
from app.services import recovery
from app.services.contacts import release_stale_contact
from app.services.invitations import InvalidInvitationError, get_valid_invitation, utc_now
from app.services.profiles import note_terms
from app.services.roster import link_invitations


class EmailNotVerifiedError(PermissionDeniedError):
    code = "email_not_verified"
    message = "Please verify your email address before continuing."


class PhoneNotVerifiedError(PermissionDeniedError):
    code = "phone_not_verified"
    message = "Please confirm your mobile number with the SMS code before continuing."


class ContactNotVerifiedError(PermissionDeniedError):
    code = "contact_not_verified"
    message = "Please confirm your mobile number or your email address before continuing."


class ProfileExistsError(ConflictError):
    code = "profile_exists"
    message = "Your account is already set up."


class InvitationEmailMismatchError(AppError):
    status_code = 400
    code = "invitation_email_mismatch"
    message = "This invitation was sent to a different email address. Log in with the invited email."


def require_new_account(db: Session, user_id: uuid.UUID, contact: AuthContact) -> None:
    if ProfileRepository(db).get(user_id) is not None:
        raise ProfileExistsError()
    release_stale_contact(db, contact, None)


def require_confirmed(contact: AuthContact) -> None:
    """Everybody can be reached: by a number or an email address that is really theirs."""
    if contact.phone is None and contact.email is None:
        raise ContactNotVerifiedError()


def build_profile(
    user_id: uuid.UUID,
    contact: AuthContact,
    role: Role,
    *,
    full_name: str,
    preferred_language: str,
    contact_phone: str | None = None,
) -> Profile:
    """A profile whose email and verified number come from Supabase Auth."""
    return Profile(
        id=user_id,
        full_name=full_name,
        email=contact.email,
        phone=contact.phone or contact_phone,
        phone_verified_at=utcnow() if contact.phone else None,
        preferred_language=preferred_language,
        role=role.value,
        account_status=AccountStatus.ACTIVE.value,
    )


def commit_new_profile(db: Session, profile: Profile) -> Profile:
    try:
        db.commit()
    except IntegrityError as exc:
        # Two simultaneous requests: the primary key / unique contact lets exactly one win.
        db.rollback()
        raise ProfileExistsError() from exc
    db.refresh(profile)
    return profile


def onboard_public_user(
    db: Session, user: AuthenticatedUser, contact: AuthContact, request: PublicOnboardingRequest
) -> Profile:
    role = Role(request.account_type)
    if role is Role.WORKER and contact.phone is None:
        raise PhoneNotVerifiedError()
    require_confirmed(contact)
    require_new_account(db, user.user_id, contact)

    profile = build_profile(
        user.user_id,
        contact,
        role,
        full_name=request.full_name,
        preferred_language=request.preferred_language,
        contact_phone=request.phone,
    )
    if request.accept_terms:
        note_terms(profile)
    if role is Role.WORKER:
        detail: WorkerProfile | EmployerProfile = WorkerProfile(
            user_id=user.user_id,
            general_location=request.general_location,
            profile_information=request.profile_information,
        )
    else:
        detail = EmployerProfile(user_id=user.user_id)
    db.add(profile)
    try:
        db.flush()  # the role-specific row references (profiles.id, profiles.role)
    except IntegrityError as exc:
        db.rollback()
        raise ProfileExistsError() from exc
    db.add(detail)
    db.flush()
    link_invitations(db, profile)
    recovery.withdraw_for(db, user.user_id)
    return commit_new_profile(db, profile)


def onboard_society_admin(
    db: Session, user: AuthenticatedUser, contact: AuthContact, request: SocietyAdminOnboardingRequest
) -> Profile:
    if contact.email is None:
        raise EmailNotVerifiedError()
    require_new_account(db, user.user_id, contact)
    invitation, society = get_valid_invitation(db, request.invitation_token)
    if invitation.invited_email != contact.email:
        raise InvitationEmailMismatchError()

    profile = build_profile(
        user.user_id,
        contact,
        Role.SOCIETY_ADMIN,
        full_name=request.full_name,
        preferred_language=request.preferred_language,
        contact_phone=request.phone,
    )
    if request.accept_terms:
        note_terms(profile)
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
    return commit_new_profile(db, profile)
