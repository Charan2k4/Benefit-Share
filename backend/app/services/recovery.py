"""Helping a worker who lost the mobile number they log in with.

Three ways back in, from easiest to slowest:

1. Still logged in on the phone: change the number on the profile page. The new
   number is confirmed with an SMS code.
2. A backup email was added to the profile: log in with the email link, then
   change the number the same way.
3. Neither: sign in with the NEW number and ask for the old account back. The
   operator checks who the person is (for example by calling a household they
   work for) and then moves the old account to the new number.

Knowing somebody's old number is never enough: step 3 always needs a human
check, and it needs the backend-only Supabase secret key.
"""

import uuid

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError, PermissionDeniedError, ValidationFailedError
from app.core.security import AuthenticatedUser
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import AccountRecoveryRequest, Employment, Profile
from app.models.base import utcnow
from app.repositories.auth_users import AuthContact
from app.repositories.profiles import ProfileRepository
from app.schemas.organisation import RecoveryCreate
from app.services import audit
from app.services.notifications import notify
from app.services.rate_limits import limit_action


def submit(db: Session, user: AuthenticatedUser, contact: AuthContact, data: RecoveryCreate) -> AccountRecoveryRequest:
    if contact.phone is None:
        raise PermissionDeniedError("Please confirm your new mobile number first.", code="phone_not_verified")
    if ProfileRepository(db).get(user.user_id) is not None:
        raise ConflictError("Your account is already set up.", code="profile_exists")
    if data.old_phone == contact.phone:
        raise ValidationFailedError("Enter your old number, not the new one.", code="same_phone")
    limit_action(db, "recovery", user.user_id, tries=5, minutes=24 * 60)
    # The answer is the same whether or not the old number has an account.
    request = AccountRecoveryRequest(
        requester_user_id=user.user_id,
        new_phone=contact.phone,
        old_phone=data.old_phone,
        full_name=data.full_name,
        details=data.details,
    )
    db.add(request)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("We are already checking your request.", code="recovery_pending") from exc
    db.refresh(request)
    return request


def latest_for(db: Session, user_id: uuid.UUID) -> AccountRecoveryRequest | None:
    return db.scalar(
        select(AccountRecoveryRequest)
        .where(AccountRecoveryRequest.requester_user_id == user_id, AccountRecoveryRequest.status != "withdrawn")
        .order_by(AccountRecoveryRequest.created_at.desc())
        .limit(1)
    )


def withdraw_for(db: Session, user_id: uuid.UUID) -> None:
    """The person starts a new account instead. Adds to the caller's transaction."""
    db.execute(
        update(AccountRecoveryRequest)
        .where(AccountRecoveryRequest.requester_user_id == user_id, AccountRecoveryRequest.status == "pending")
        .values(status="withdrawn", decided_at=utcnow())
        .execution_options(synchronize_session=False)
    )


# --------------------------------------------------------------------------- operator only
def waiting(db: Session) -> list[tuple[AccountRecoveryRequest, Profile | None]]:
    """Open requests with the account that uses the old number, if there is one."""
    requests = db.scalars(
        select(AccountRecoveryRequest)
        .where(AccountRecoveryRequest.status == "pending")
        .order_by(AccountRecoveryRequest.created_at)
    )
    repo = ProfileRepository(db)
    return [(request, repo.by_verified_phone(request.old_phone)) for request in requests]


def _pending(db: Session, request_id: uuid.UUID) -> AccountRecoveryRequest:
    request = db.scalar(select(AccountRecoveryRequest).where(AccountRecoveryRequest.id == request_id).with_for_update())
    if request is None:
        raise NotFoundError("Request not found.", code="recovery_not_found")
    if request.status != "pending":
        raise ConflictError(f"This request is already {request.status}.", code="already_answered")
    return request


def people_to_ask(db: Session, profile: Profile) -> list[tuple[str, str | None]]:
    """Households that know this worker, with a number or an email, to check who is asking."""
    employers = db.scalars(
        select(Profile)
        .join(Employment, Employment.employer_id == Profile.id)
        .where(Employment.worker_id == profile.id, Profile.closed_at.is_(None))
        .order_by(Employment.start_date.desc())
    )
    # Twice in the same home counts once.
    return list(dict.fromkeys((employer.full_name, employer.phone or employer.email) for employer in employers))


def approve(db: Session, request_id: uuid.UUID, admin: SupabaseAdmin, *, operator: Profile | None = None) -> Profile:
    """Move the old account to the new number. Run only after checking the person's identity."""
    request = _pending(db, request_id)
    repo = ProfileRepository(db)
    profile = repo.by_verified_phone(request.old_phone)
    if profile is None:
        raise ConflictError("No account uses the old number.", code="no_old_account")
    if repo.get(request.requester_user_id) is not None:
        raise ConflictError("The new number already has its own account.", code="new_number_has_account")

    # The new number belongs to an empty login (no profile). Supabase allows a
    # number on one login only, so that empty login is removed first. Both calls
    # can be repeated safely if the second one fails.
    admin.delete_user(request.requester_user_id)
    admin.set_phone(profile.id, request.new_phone)

    profile.phone = request.new_phone
    profile.phone_verified_at = utcnow()
    request.status = "approved"
    request.decided_at = utcnow()
    request.profile_id = profile.id
    audit.record(db, operator, "account_recovered", "profile", profile.id, person=profile.full_name)
    notify(db, profile.id, "phone_changed")
    db.commit()
    db.refresh(profile)
    return profile


def reject(db: Session, request_id: uuid.UUID, note: str, *, operator: Profile | None = None) -> AccountRecoveryRequest:
    request = _pending(db, request_id)
    request.status = "rejected"
    request.decided_at = utcnow()
    request.decision_note = note
    audit.record(db, operator, "recovery_rejected", "account_recovery_request", request.id, person=request.full_name)
    db.commit()
    db.refresh(request)
    return request
