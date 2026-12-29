"""Closing an account.

    asked for -> 7 days to change one's mind -> closed

What happens at the end:

* Running work, placements and list entries end today, and the other side is told.
* Everything only this person used is removed: money plan, scheme answers and
  applications, copies of papers (also in the storage), passport links, earlier
  work they wrote down, messages, preferences, volunteer profile.
* Name, email, phone number and address are removed from the profile.
* Work, attendance and salary records stay for the other side, who may need them
  as proof. Letters that were already created stay as they are.
* The login is closed in Supabase, not deleted: `profiles.id` refers to it, and a
  real deletion would take the other side's records with it.

`process_due` runs with the regular jobs. Without SUPABASE_SECRET_KEY nothing is
touched, and the request stays open with a note for the operator.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import (
    FILE_BUCKET,
    OPEN_PLACEMENTS,
    AccountStatus,
    ConnectionRequestStatus,
    EmploymentStatus,
    OrganisationKind,
    PlacementStatus,
    Role,
    RosterStatus,
)
from app.core.dates import business_today
from app.core.errors import AppError, ConflictError, PermissionDeniedError
from app.core.security import AuthenticatedUser
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import (
    AccountDeletionRequest,
    AccountRecoveryRequest,
    AgencyProfile,
    AgencyServiceArea,
    AssistanceRequest,
    ConnectionRequest,
    EligibilityAnswers,
    EmployerProfile,
    Employment,
    MessageDelivery,
    MoneyEntry,
    Notification,
    NotificationPreference,
    OrganisationApplication,
    PaperHelpRequest,
    PassportShare,
    PastJob,
    Placement,
    Profile,
    SavingsEntry,
    SavingsGoal,
    SocietyInvitation,
    SocietyMember,
    VolunteerProfile,
    WelfareApplication,
    WorkerDocument,
    WorkerFile,
    WorkerProfile,
)
from app.models.base import utcnow
from app.schemas.account import DeletionOut
from app.services import (
    audit,
    employment_endings,
    paper_help,
    placement_events,
    roster,
    society_helpers,
    society_homes,
    society_people,
    volunteers,
    work_records,
)
from app.services.notifications import notify
from app.services.salary import load_ledger

logger = logging.getLogger(__name__)

WAITING_TIME = timedelta(days=7)
FRESH_LOGIN = timedelta(minutes=10)
CLOSED_NAME = "Deleted account"
NO_KEY = "SUPABASE_SECRET_KEY is not set, so the login and the files cannot be removed."


# --------------------------------------------------------------------------- what it means
def _pending(db: Session, user_id: uuid.UUID, *, lock: bool = False) -> AccountDeletionRequest | None:
    statement = select(AccountDeletionRequest).where(
        AccountDeletionRequest.user_id == user_id, AccountDeletionRequest.status == "pending"
    )
    return db.scalar(statement.with_for_update() if lock else statement)


def planned_for(db: Session, profile: Profile) -> datetime | None:
    request = _pending(db, profile.id)
    return request.scheduled_for if request else None


def _jobs(db: Session, profile: Profile) -> list[Employment]:
    return list(
        db.scalars(
            select(Employment).where(or_(Employment.worker_id == profile.id, Employment.employer_id == profile.id))
        )
    )


def _blocked(db: Session, profile: Profile) -> str | None:
    """A society must not be left without anybody who can look after it.
    Accounts of the team are managed on the server (app/cli.py stop-operator)."""
    if profile.role == Role.OPERATOR.value:
        return "operator_account"
    if profile.role != Role.SOCIETY_ADMIN.value:
        return None
    for society_id in db.scalars(select(SocietyMember.society_id).where(SocietyMember.user_id == profile.id)):
        if society_people.administrators(db, society_id) == [profile.id]:
            return "last_administrator"
    return None


def view(db: Session, profile: Profile) -> DeletionOut:
    request = _pending(db, profile.id)
    jobs = _jobs(db, profile)
    today = business_today()
    return DeletionOut(
        status="pending" if request else "none",
        requested_at=request.created_at if request else None,
        scheduled_for=request.scheduled_for if request else None,
        delayed=request is not None and request.problem is not None,
        blocked=_blocked(db, profile),
        active_jobs=sum(job.status == EmploymentStatus.ACTIVE.value for job in jobs),
        running_placements=db.scalar(
            select(func.count()).where(
                or_(
                    Placement.agency_id == profile.id,
                    Placement.worker_id == profile.id,
                    Placement.employer_id == profile.id,
                ),
                Placement.status.in_((PlacementStatus.ACTIVE.value, PlacementStatus.ON_LEAVE.value)),
            )
        )
        or 0,
        money_open=sum((load_ledger(db, job).total_outstanding(today) for job in jobs), Decimal("0.00")),
    )


# --------------------------------------------------------------------------- asking and changing one's mind
def _require_fresh_login(user: AuthenticatedUser) -> None:
    """The token says when the password or the code was entered; renewing a session does not change that."""
    entered = [item.get("timestamp", 0) for item in user.claims.get("amr") or [] if isinstance(item, dict)]
    if not entered or datetime.now(UTC) - datetime.fromtimestamp(max(entered), UTC) > FRESH_LOGIN:
        raise PermissionDeniedError("Please confirm that it is you: log in again first.", code="login_again")


def ask(db: Session, user: AuthenticatedUser, profile: Profile) -> DeletionOut:
    _require_fresh_login(user)
    blocked = _blocked(db, profile)
    if blocked == "operator_account":
        raise ConflictError("Accounts of the team are managed on the server only.", code=blocked)
    if blocked:
        raise ConflictError(
            "You are the only administrator of your society. Invite another one first.", code="last_administrator"
        )
    if _pending(db, profile.id) is None:
        request = AccountDeletionRequest(user_id=profile.id, scheduled_for=utcnow() + WAITING_TIME)
        db.add(request)
        audit.record(db, profile, "account_deletion_asked", "profile", profile.id)
        try:
            db.commit()
        except IntegrityError:  # the button was pressed twice
            db.rollback()
    return view(db, profile)


def cancel(db: Session, profile: Profile) -> DeletionOut:
    request = _pending(db, profile.id, lock=True)
    if request is not None:
        request.status, request.finished_at = "cancelled", utcnow()
        audit.record(db, profile, "account_deletion_cancelled", "profile", profile.id)
        db.commit()
    return view(db, profile)


# --------------------------------------------------------------------------- closing
def _end_work(db: Session, profile: Profile) -> None:
    for job in _jobs(db, profile):
        if job.status != EmploymentStatus.ACTIVE.value:
            continue
        employment_endings.close_for_deleted_account(db, profile, job)
        other = work_records.other_side(work_records.role_in(profile, job))
        notify(
            db,
            work_records.person(job, other),
            "other_account_closed",
            {"name": profile.full_name},
            work_records.page(job, other),
        )
    now = utcnow()
    for request in db.scalars(
        select(ConnectionRequest).where(
            or_(ConnectionRequest.worker_id == profile.id, ConnectionRequest.employer_id == profile.id),
            ConnectionRequest.status == ConnectionRequestStatus.PENDING.value,
        )
    ):
        by_worker = request.worker_id == profile.id
        request.status = (ConnectionRequestStatus.CANCELLED if by_worker else ConnectionRequestStatus.REJECTED).value
        request.decided_at = now
        closed = PlacementStatus.CANCELLED if by_worker else PlacementStatus.DECLINED
        placement_events.request_closed(db, profile, request, closed)
    db.flush()


def _close_worker(db: Session, profile: Profile) -> None:
    roster.unlink_invitations(db, profile)  # an organisation is not told who has an account
    for entry in roster.for_worker(db, profile):
        if entry.status == RosterStatus.ACTIVE.value:
            roster.leave_list(db, profile, entry, None)
        entry.phone, entry.display_name, entry.note = None, CLOSED_NAME, None
    paper_help.close_all(db, profile)
    db.flush()

    mine = AssistanceRequest.worker_id == profile.id
    db.execute(delete(AssistanceRequest).where(mine, AssistanceRequest.status == "draft"))
    db.execute(
        update(AssistanceRequest)
        .where(mine, AssistanceRequest.status == "open")
        .values(status="closed", closed_at=utcnow())
    )
    # What other people gave stays with them; the private words do not.
    db.execute(update(AssistanceRequest).where(mine).values(message=None, repay_plan=None))
    db.execute(update(PaperHelpRequest).where(PaperHelpRequest.worker_id == profile.id).values(details=None))
    for private in (
        EligibilityAnswers,
        WelfareApplication,
        WorkerDocument,
        WorkerFile,
        MoneyEntry,
        SavingsEntry,
        SavingsGoal,
        PassportShare,
        PastJob,
    ):
        db.execute(delete(private).where(private.worker_id == profile.id))
    worker = db.get(WorkerProfile, profile.id)
    worker.general_location = worker.profile_information = None
    worker.share_location = worker.allow_invitations = False


def _close_household(db: Session, profile: Profile) -> None:
    employer = db.get(EmployerProfile, profile.id)
    society_homes.leave_society(db, profile, employer)
    placements = select(Placement).where(Placement.employer_id == profile.id, Placement.status.in_(OPEN_PLACEMENTS))
    for placement in db.scalars(placements):
        started = placement.activated_at is not None
        placement_events.close(placement, PlacementStatus.ENDED if started else PlacementStatus.CANCELLED)
        placement_events.close_open_replacements(db, placement, "closed")
        placement_events.tell_agency(db, "placement_ended" if started else "placement_cancelled", placement)
    employer.connection_code_revoked_at = employer.connection_code_revoked_at or utcnow()
    employer.household_name = employer.household_size = None
    employer.household_address = employer.additional_information = None


def _close_agency(db: Session, profile: Profile) -> None:
    agency = db.get(AgencyProfile, profile.id)
    organisation = roster.Organisation(OrganisationKind.STAFFING_AGENCY, profile.id, agency.company_name)
    for entry in roster.entries(db, organisation):
        if entry.status in (RosterStatus.INVITED.value, RosterStatus.ACTIVE.value):
            roster.remove(db, profile, organisation, entry, None)
        entry.phone, entry.note = None, None
    db.execute(delete(AgencyServiceArea).where(AgencyServiceArea.agency_id == profile.id))
    agency.contact_person, agency.contact_phone, agency.gst_number = CLOSED_NAME, None, None


def _close_profile(db: Session, profile: Profile) -> None:
    """Ends everything, removes what is private, and keeps the shared records without a name."""
    _end_work(db, profile)
    if db.get(VolunteerProfile, profile.id) is not None:
        volunteers.leave_all(db, profile.id)
        db.flush()
        db.execute(delete(VolunteerProfile).where(VolunteerProfile.user_id == profile.id))
    if profile.role == Role.WORKER.value:
        _close_worker(db, profile)
    elif profile.role == Role.EMPLOYER.value:
        _close_household(db, profile)
    elif profile.role == Role.STAFFING_AGENCY.value:
        _close_agency(db, profile)
    elif profile.role == Role.SOCIETY_HELPER.value:
        society_helpers.leave(db, profile)
    elif profile.role == Role.SOCIETY_ADMIN.value:
        db.execute(delete(SocietyMember).where(SocietyMember.user_id == profile.id))
        db.execute(delete(SocietyInvitation).where(SocietyInvitation.used_by == profile.id))
    db.flush()
    db.execute(delete(MessageDelivery).where(MessageDelivery.user_id == profile.id))
    db.execute(delete(Notification).where(Notification.user_id == profile.id))
    db.execute(delete(NotificationPreference).where(NotificationPreference.user_id == profile.id))
    db.execute(delete(OrganisationApplication).where(OrganisationApplication.user_id == profile.id))
    db.execute(
        delete(AccountRecoveryRequest).where(
            or_(
                AccountRecoveryRequest.profile_id == profile.id,
                AccountRecoveryRequest.requester_user_id == profile.id,
            )
        )
    )
    audit.record(db, profile, "account_deleted", "profile", profile.id)
    profile.closed_at = utcnow()
    profile.account_status = AccountStatus.DEACTIVATED.value
    profile.full_name = CLOSED_NAME
    profile.email = profile.phone = profile.phone_verified_at = None
    db.commit()


def _process(db: Session, request: AccountDeletionRequest, supabase: SupabaseAdmin) -> None:
    profile = db.get(Profile, request.user_id)
    if profile.closed_at is None:
        blocked = _blocked(db, profile)
        if blocked:
            raise AppError("This account cannot be closed yet.", code=blocked)
        files = list(db.scalars(select(WorkerFile.path).where(WorkerFile.worker_id == profile.id)))
        supabase.delete_files(FILE_BUCKET, files)
        _close_profile(db, profile)
    supabase.close_login(profile.id)
    request.status, request.finished_at, request.problem = "done", utcnow(), None
    db.commit()


def waiting(db: Session) -> list[AccountDeletionRequest]:
    """For the operator: open requests, the oldest first."""
    pending = select(AccountDeletionRequest).where(AccountDeletionRequest.status == "pending")
    return list(db.scalars(pending.order_by(AccountDeletionRequest.scheduled_for)))


def process_due(db: Session, supabase: SupabaseAdmin | None = None, now: datetime | None = None) -> int:
    """Close the accounts whose waiting time is over. Returns how many were closed."""
    due = select(AccountDeletionRequest.id).where(
        AccountDeletionRequest.status == "pending", AccountDeletionRequest.scheduled_for <= (now or utcnow())
    )
    closed = 0
    for request_id in list(db.scalars(due)):
        statement = select(AccountDeletionRequest).where(AccountDeletionRequest.id == request_id)
        request = db.scalar(statement.with_for_update(skip_locked=True))
        if request is None or request.status != "pending":
            db.rollback()
            continue
        settings = get_settings()
        if supabase is None and not settings.supabase_secret_key.get_secret_value():
            if request.problem != NO_KEY:
                logger.warning("An account should be closed, but %s", NO_KEY)
                request.problem = NO_KEY
            db.commit()
            continue
        try:
            _process(db, request, supabase or SupabaseAdmin(settings))
            closed += 1
        except Exception as exc:  # noqa: BLE001  (one account must not stop the others; the reason is kept)
            db.rollback()
            logger.exception("An account could not be closed. Trying again with the next run.")
            request = db.get(AccountDeletionRequest, request_id)
            request.problem = exc.message if isinstance(exc, AppError) else type(exc).__name__
            db.commit()
    return closed
