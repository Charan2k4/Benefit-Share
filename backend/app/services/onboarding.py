"""Onboarding = creating the application profile for a confirmed Supabase login.

This module, `applications.py`, `society_helpers.py` and `operators.py` are the
ONLY places a role is ever assigned, and it always happens on the server:

* Worker: needs a mobile number confirmed with an SMS code. The number is read
  from Supabase Auth, never from the form.
* Employer: needs a confirmed email address.
* Volunteer: needs a confirmed email address, and sees no worker before the
  BenefitShare team approved them.
* Society administrator: needs a valid, unexpired, unused invitation and the
  confirmed email address it was issued to.
* Office helper of a society: the same, and the administrator's approval.
* Staffing agency: only through an approved application.
* Operator: only with the command line on the server.

Profiles are created once. A second attempt returns 409 Conflict, so a worker
cannot "re-onboard" as an employer. Accounts that were created with a mobile
number before this rule keep working.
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
from app.schemas.onboarding import (
    PublicOnboardingRequest,
    SocietyAdminOnboardingRequest,
    VolunteerOnboardingRequest,
)
from app.services import audit, recovery, volunteers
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


class ProfileExistsError(ConflictError):
    """Only the signed-in owner of the account ever sees this."""

    code = "profile_exists"
    message = (
        "Your account is already set up, and one login has one role. "
        "For another role, use a different email address or mobile number."
    )


class InvitationEmailMismatchError(AppError):
    status_code = 400
    code = "invitation_email_mismatch"
    message = "This invitation was sent to a different email address. Log in with the invited email."


def require_new_account(db: Session, user_id: uuid.UUID, contact: AuthContact) -> None:
    if ProfileRepository(db).get(user_id) is not None:
        raise ProfileExistsError()
    release_stale_contact(db, contact, None)


def require_email(contact: AuthContact) -> None:
    """Everybody except workers joins with an email address that is really theirs."""
    if contact.email is None:
        raise EmailNotVerifiedError()


def build_profile(
    user_id: uuid.UUID,
    contact: AuthContact,
    role: Role,
    *,
    full_name: str,
    preferred_language: str,
    contact_phone: str | None = None,
    accept_terms: bool = False,
) -> Profile:
    """A profile whose email and verified number come from Supabase Auth."""
    profile = Profile(
        id=user_id,
        full_name=full_name,
        email=contact.email,
        phone=contact.phone or contact_phone,
        phone_verified_at=utcnow() if contact.phone else None,
        preferred_language=preferred_language,
        role=role.value,
        account_status=AccountStatus.ACTIVE.value,
    )
    if accept_terms:
        note_terms(profile)
    return profile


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
    if role is not Role.WORKER:
        require_email(contact)
    elif contact.phone is None:
        raise PhoneNotVerifiedError()
    require_new_account(db, user.user_id, contact)

    profile = build_profile(
        user.user_id,
        contact,
        role,
        full_name=request.full_name,
        preferred_language=request.preferred_language,
        contact_phone=request.phone,
        accept_terms=request.accept_terms,
    )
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


def onboard_volunteer(
    db: Session, user: AuthenticatedUser, contact: AuthContact, request: VolunteerOnboardingRequest
) -> Profile:
    """The account and the offer to help, in one step. The offer waits for the BenefitShare team."""
    require_email(contact)
    require_new_account(db, user.user_id, contact)
    profile = build_profile(
        user.user_id,
        contact,
        Role.VOLUNTEER,
        full_name=request.full_name,
        preferred_language=request.preferred_language,
        contact_phone=request.offer.contact_phone,
        accept_terms=request.accept_terms,
    )
    db.add(profile)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ProfileExistsError() from exc
    volunteers.write_offer(db, profile, request.offer)
    return commit_new_profile(db, profile)


def onboard_society_admin(
    db: Session, user: AuthenticatedUser, contact: AuthContact, request: SocietyAdminOnboardingRequest
) -> Profile:
    require_email(contact)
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
        accept_terms=request.accept_terms,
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
        raise InvalidInvitationError.used()
    audit.record(
        db,
        profile,
        "administrator_joined",
        "society_invitation",
        invitation.id,
        organisation_id=society.id,
        administrator=profile.full_name,
    )
    return commit_new_profile(db, profile)
