"""Office helpers of a society.

    invited -> pending -> active -> revoked
                       -> rejected

* Only an administrator of the society invites, approves, changes or stops them.
* The invitation link belongs to one email address, works once, and expires.
* Joining gives no access. A helper reaches the society's data only after the
  administrator approved them, and only the parts the administrator ticked.
* Wages, other helpers and the society's own details always stay out of reach.
"""

import uuid
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import HelperRight, HelperStatus, Role
from app.core.errors import ConflictError, NotFoundError, PermissionDeniedError
from app.core.security import AuthenticatedUser
from app.models import Profile, Society, SocietyHelper
from app.models.base import utcnow
from app.repositories.auth_users import AuthContact
from app.schemas.office import (
    HelperAnswer,
    HelperInvite,
    HelperInvited,
    HelperOnboardingRequest,
    HelperOut,
    HelperRights,
    OfficeHome,
)
from app.schemas.profile import ProfileOut
from app.services import audit, notifications, onboarding, societies, society_links, society_people
from app.services.invitations import InvalidInvitationError, as_aware, generate_token, hash_token
from app.services.rate_limits import limit_action

SOCIETY_PAGE = "/society/helpers"
OFFICE_PAGE = "/office/dashboard"
OPEN = (HelperStatus.INVITED.value, HelperStatus.PENDING.value, HelperStatus.ACTIVE.value)
WORKING = (HelperStatus.PENDING.value, HelperStatus.ACTIVE.value)


# --------------------------------------------------------------------------- reading
def rights_of(helper: SocietyHelper) -> set[HelperRight]:
    given = {
        HelperRight.HOMES: helper.can_homes,
        HelperRight.WORKERS: helper.can_workers,
        HelperRight.REPORT: helper.can_report,
    }
    return {right for right, allowed in given.items() if allowed}


def _out(helper: SocietyHelper) -> HelperOut:
    expired = helper.status == HelperStatus.INVITED.value and as_aware(helper.expires_at) <= utcnow()
    return HelperOut(
        id=helper.id,
        name=helper.invited_name,
        email=helper.invited_email,
        status="expired" if expired else helper.status,
        rights=HelperRights(homes=helper.can_homes, workers=helper.can_workers, report=helper.can_report),
        invited_at=helper.created_at,
        expires_at=helper.expires_at,
        joined_at=helper.accepted_at,
        decided_at=helper.decided_at,
        note=helper.decision_note,
    )


def _of_society(db: Session, society: Society) -> list[SocietyHelper]:
    return list(
        db.scalars(
            select(SocietyHelper)
            .where(SocietyHelper.society_id == society.id)
            .order_by(SocietyHelper.created_at.desc(), SocietyHelper.id)
        )
    )


def for_society(db: Session, society: Society) -> list[HelperOut]:
    return [_out(helper) for helper in _of_society(db, society)]


def latest_for(db: Session, user_id: uuid.UUID) -> SocietyHelper | None:
    """What this person is, or was last, in a society's office."""
    mine = list(
        db.scalars(
            select(SocietyHelper).where(SocietyHelper.user_id == user_id).order_by(SocietyHelper.accepted_at.desc())
        )
    )
    return next((helper for helper in mine if helper.status in WORKING), mine[0] if mine else None)


def require_right(db: Session, profile: Profile, *any_of: HelperRight) -> Society:
    """The society of an approved helper who has one of these rights."""
    helper = latest_for(db, profile.id)
    if helper is None or helper.status != HelperStatus.ACTIVE.value:
        raise PermissionDeniedError("The society's administrator has not approved you yet.", code="helper_not_active")
    if not rights_of(helper) & set(any_of):
        raise PermissionDeniedError("The society's administrator did not allow you this.", code="helper_no_right")
    return db.get(Society, helper.society_id)


# --------------------------------------------------------------------------- the administrator's side
def _get(db: Session, society: Society, helper_id: uuid.UUID) -> SocietyHelper:
    helper = db.get(SocietyHelper, helper_id, with_for_update=True, populate_existing=True)
    if helper is None or helper.society_id != society.id:
        raise NotFoundError("This office helper was not found.", code="helper_not_found")
    return helper


def _set_rights(helper: SocietyHelper, rights: HelperRights) -> None:
    helper.can_homes, helper.can_workers, helper.can_report = rights.homes, rights.workers, rights.report


def _decide(helper: SocietyHelper, admin: Profile, status: HelperStatus, note: str | None = None) -> None:
    helper.status = status.value
    helper.decided_by, helper.decided_at, helper.decision_note = admin.id, utcnow(), note


def _log(db: Session, actor: Profile, action: str, helper: SocietyHelper) -> None:
    audit.record(
        db,
        actor,
        action,
        "society_helper",
        helper.id,
        organisation_id=helper.society_id,
        helper=helper.invited_name,
    )


def invite(db: Session, admin: Profile, society: Society, data: HelperInvite) -> HelperInvited:
    limit_action(db, "helper_invitation", admin.id, tries=20, minutes=24 * 60)
    email = str(data.email).strip().lower()
    for helper in _of_society(db, society):
        if helper.invited_email == email and helper.status in WORKING:
            raise ConflictError("This person is already on your list.", code="helper_exists")
        if helper.invited_email == email and helper.status == HelperStatus.INVITED.value:
            _decide(helper, admin, HelperStatus.REVOKED)  # the older link stops working
    db.flush()
    settings = get_settings()
    token = generate_token()
    helper = SocietyHelper(
        id=uuid.uuid4(),
        society_id=society.id,
        invited_name=data.name,
        invited_email=email,
        invitation_token_hash=hash_token(token),
        expires_at=utcnow() + timedelta(hours=settings.invitation_ttl_hours),
        status=HelperStatus.INVITED.value,
        invited_by=admin.id,
    )
    _set_rights(helper, data.rights)
    db.add(helper)
    _log(db, admin, "helper_invited", helper)
    try:
        db.commit()
    except IntegrityError as exc:  # invited twice in the same moment
        db.rollback()
        raise ConflictError("This person is already on your list.", code="helper_exists") from exc
    db.refresh(helper)
    return HelperInvited(helper=_out(helper), invitation_url=f"{settings.frontend_url}/register/office?token={token}")


def answer(db: Session, admin: Profile, society: Society, helper_id: uuid.UUID, data: HelperAnswer) -> None:
    helper = _get(db, society, helper_id)
    if helper.status != HelperStatus.PENDING.value:
        raise ConflictError("You have already answered this.", code="already_answered")
    params = {"society": society.society_name}
    if data.accept:
        _set_rights(helper, data.rights)
        _decide(helper, admin, HelperStatus.ACTIVE)
        notifications.notify(db, helper.user_id, "helper_approved", params, OFFICE_PAGE)
        _log(db, admin, "helper_approved", helper)
    else:
        _decide(helper, admin, HelperStatus.REJECTED, data.note)
        notifications.notify(db, helper.user_id, "helper_rejected", params, OFFICE_PAGE)
        _log(db, admin, "helper_rejected", helper)
    db.commit()


def change_rights(db: Session, admin: Profile, society: Society, helper_id: uuid.UUID, rights: HelperRights) -> None:
    helper = _get(db, society, helper_id)
    if helper.status != HelperStatus.ACTIVE.value:
        raise ConflictError("This person does not help in your office now.", code="helper_closed")
    _set_rights(helper, rights)
    _log(db, admin, "helper_rights_changed", helper)
    db.commit()


def end(db: Session, admin: Profile, society: Society, helper_id: uuid.UUID, reason: str | None) -> None:
    """Takes back an unused invitation, or ends the access at once."""
    helper = _get(db, society, helper_id)
    if helper.status not in OPEN:
        raise ConflictError("This person does not help in your office now.", code="helper_closed")
    was_there = helper.status != HelperStatus.INVITED.value
    _decide(helper, admin, HelperStatus.REVOKED, reason)
    if was_there:
        notifications.notify(db, helper.user_id, "helper_ended", {"society": society.society_name}, OFFICE_PAGE)
    _log(db, admin, "helper_ended" if was_there else "helper_invitation_revoked", helper)
    db.commit()


# --------------------------------------------------------------------------- the helper's side
def get_valid_invitation(db: Session, token: str, *, lock: bool = False) -> tuple[SocietyHelper, Society]:
    statement = select(SocietyHelper).where(SocietyHelper.invitation_token_hash == hash_token(token))
    helper = db.scalar(statement.with_for_update() if lock else statement)
    if helper is None:
        raise InvalidInvitationError()
    if helper.status == HelperStatus.REVOKED.value and helper.accepted_at is None:
        raise InvalidInvitationError.revoked()
    if helper.status != HelperStatus.INVITED.value:
        raise InvalidInvitationError.used()
    if as_aware(helper.expires_at) <= utcnow():
        raise InvalidInvitationError.expired()
    return helper, db.get(Society, helper.society_id)


def _claim(db: Session, profile: Profile, contact: AuthContact, token: str) -> None:
    """The invited person takes the invitation. The administrator still has to approve them."""
    helper, society = get_valid_invitation(db, token, lock=True)
    if helper.invited_email != contact.email:
        raise onboarding.InvitationEmailMismatchError()
    # Decided by the database: only one request can use the invitation.
    claimed = db.execute(
        update(SocietyHelper)
        .where(SocietyHelper.id == helper.id, SocietyHelper.status == HelperStatus.INVITED.value)
        .values(status=HelperStatus.PENDING.value, user_id=profile.id, accepted_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    if claimed.rowcount != 1:
        db.rollback()
        raise InvalidInvitationError.used()
    db.refresh(helper)
    society_people.tell(db, society.id, "helper_joined", {"helper": helper.invited_name}, SOCIETY_PAGE)
    _log(db, profile, "helper_joined", helper)


def join(db: Session, user: AuthenticatedUser, contact: AuthContact, request: HelperOnboardingRequest) -> Profile:
    """A new account for an invited helper. It waits for the administrator's approval."""
    if contact.email is None:
        raise onboarding.EmailNotVerifiedError()
    onboarding.require_new_account(db, user.user_id, contact)
    get_valid_invitation(db, request.invitation_token)
    profile = onboarding.build_profile(
        user.user_id,
        contact,
        Role.SOCIETY_HELPER,
        full_name=request.full_name,
        preferred_language=request.preferred_language,
        contact_phone=request.phone,
        accept_terms=request.accept_terms,
    )
    db.add(profile)
    db.flush()
    _claim(db, profile, contact, request.invitation_token)
    return onboarding.commit_new_profile(db, profile)


def join_again(db: Session, profile: Profile, contact: AuthContact, token: str) -> OfficeHome:
    """A helper whose work for a society ended, or who was rejected, got a new invitation."""
    current = latest_for(db, profile.id)
    if current is not None and current.status in WORKING:
        raise ConflictError("You already help in a society's office.", code="helper_busy")
    _claim(db, profile, contact, token)
    db.commit()
    return home(db, profile)


def leave(db: Session, profile: Profile) -> None:
    """The account is closed. Adds to the caller's transaction."""
    for helper in db.scalars(select(SocietyHelper).where(SocietyHelper.user_id == profile.id)):
        if helper.status in WORKING:
            society_people.tell(db, helper.society_id, "helper_left", {"helper": helper.invited_name}, SOCIETY_PAGE)
            helper.status, helper.decided_at = HelperStatus.REVOKED.value, utcnow()
        helper.invited_name, helper.invited_email, helper.decision_note = "Deleted account", "", None


def home(db: Session, profile: Profile) -> OfficeHome:
    helper = latest_for(db, profile.id)
    society = db.get(Society, helper.society_id) if helper else None
    active = helper is not None and helper.status == HelperStatus.ACTIVE.value
    rights = rights_of(helper) if active else set()
    numbers: dict[str, int | None] = {"homes": None, "workers": None, "staff": None}
    alerts = []
    if rights:
        stats, all_alerts, _ = societies.society_overview(db, society)
        pages = {}
        if HelperRight.HOMES in rights:
            numbers["homes"] = stats.homes
            pages["/society/households"] = "/office/households"
        if HelperRight.WORKERS in rights:
            numbers["workers"], numbers["staff"] = stats.workers, stats.staff
            pages[society_links.SOCIETY_PAGE] = "/office/workers"
        alerts = [alert.model_copy(update={"link": pages[alert.link]}) for alert in all_alerts if alert.link in pages]
    return OfficeHome(
        profile=ProfileOut.model_validate(profile),
        society=society.society_name if society else None,
        city=society.city if society else None,
        status=helper.status if helper else HelperStatus.REVOKED.value,
        note=helper.decision_note if helper else None,
        rights=sorted(rights),
        alerts=alerts,
        notifications=notifications.list_for(db, profile.id, limit=5),
        **numbers,
    )
