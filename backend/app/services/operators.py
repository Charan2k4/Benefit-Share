"""What the BenefitShare team can see and do.

* Every function is reached only by an active account with the role `operator`
  (api/deps.py), or by the command line on the server. Operator accounts are
  created only on the command line (`create`).
* Every change is written to the append-only history, with the operator's id.
* The team sees names, contact details and the state of accounts. There is no
  function here that reads wages, requests for help, scheme answers or papers.
"""

import uuid
from collections.abc import Callable

from sqlalchemy import Select, delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import (
    AccountStatus,
    ApplicationStatus,
    MembershipRole,
    MembershipStatus,
    OrganisationKind,
    Role,
    SocietyHomeStatus,
    VolunteerStatus,
)
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import (
    AccountDeletionRequest,
    AccountRecoveryRequest,
    AgencyProfile,
    AuditLog,
    Base,
    EmployerProfile,
    OrganisationApplication,
    Profile,
    Society,
    SocietyHelper,
    SocietyHousehold,
    SocietyInvitation,
    SocietyMember,
    VolunteerProfile,
    WorkerProfile,
)
from app.models.base import utcnow
from app.repositories.auth_users import AuthUserRepository
from app.repositories.profiles import ProfileRepository
from app.schemas.operator import (
    ApplicationForOperator,
    DeletionForOperator,
    InvitationForOperator,
    InvitationLink,
    LogEntry,
    Overview,
    PeoplePage,
    PersonDetails,
    PersonRow,
    PersonToAsk,
    RecoveryForOperator,
    SocietyCreate,
    SocietyForOperator,
    VolunteerForOperator,
)
from app.services import account_deletion, applications, audit, invitations, recovery, society_helpers, volunteers
from app.services.notifications import notify
from app.services.onboarding import build_profile
from app.services.rate_limits import limit_action

SupabaseFactory = Callable[[], SupabaseAdmin]
PAGE = 30
# Tables that do not make an account "used": they belong to the account itself.
_SETUP_ONLY = {
    "worker_profiles",
    "employer_profiles",
    "notifications",
    "notification_preferences",
    "message_deliveries",
    "account_recovery_requests",
}
# What an account's history may show. Work, money and help are not the team's business.
_ACCOUNT_TOPICS = ("profile", "volunteer", "society_helper", "society_invitation", "organisation_application")


# --------------------------------------------------------------------------- overview
def overview(db: Session) -> Overview:
    roles = dict(
        db.execute(select(Profile.role, func.count()).where(Profile.closed_at.is_(None)).group_by(Profile.role)).all()
    )

    def count(model: type[Base], *where) -> int:
        return db.scalar(select(func.count()).select_from(model).where(*where)) or 0

    pending, kind = OrganisationApplication.status == ApplicationStatus.PENDING.value, OrganisationApplication.kind
    agencies = count(OrganisationApplication, pending, kind == OrganisationKind.STAFFING_AGENCY.value)
    societies = count(OrganisationApplication, pending, kind == OrganisationKind.SOCIETY.value)
    offers = count(VolunteerProfile, VolunteerProfile.status == VolunteerStatus.PENDING.value)
    lost_numbers = count(AccountRecoveryRequest, AccountRecoveryRequest.status == "pending")
    delayed = count(
        AccountDeletionRequest,
        AccountDeletionRequest.status == "pending",
        AccountDeletionRequest.problem.is_not(None),
    )
    return Overview(
        users=sum(roles.values()),
        workers=roles.get(Role.WORKER.value, 0),
        employers=roles.get(Role.EMPLOYER.value, 0),
        societies=count(Society),
        society_admins=roles.get(Role.SOCIETY_ADMIN.value, 0),
        society_helpers=roles.get(Role.SOCIETY_HELPER.value, 0),
        agencies=roles.get(Role.STAFFING_AGENCY.value, 0),
        volunteers=count(
            VolunteerProfile, VolunteerProfile.status.in_((VolunteerStatus.ACTIVE.value, VolunteerStatus.PAUSED.value))
        ),
        suspended=count(Profile, Profile.account_status == AccountStatus.SUSPENDED.value),
        agency_applications=agencies,
        society_applications=societies,
        volunteer_applications=offers,
        recoveries=lost_numbers,
        delayed_deletions=delayed,
        open_invitations=count(
            SocietyInvitation,
            SocietyInvitation.used_at.is_(None),
            SocietyInvitation.revoked_at.is_(None),
            SocietyInvitation.expires_at > utcnow(),
        ),
        waiting=agencies + societies + offers + lost_numbers + delayed,
    )


# --------------------------------------------------------------------------- applications, volunteers, lost numbers
def _need_reason(reason: str | None) -> str:
    if not reason:
        raise ValidationFailedError("Write a reason. The person can read it.", code="reason_needed")
    return reason


def _need_identity(checked: bool) -> None:
    if not checked:
        raise ValidationFailedError(
            "First speak to this person and make sure who they are.", code="identity_not_checked"
        )


def list_applications(db: Session, status: ApplicationStatus) -> list[ApplicationForOperator]:
    return [ApplicationForOperator.model_validate(item) for item in applications.with_status(db, status)]


def decide_application(
    db: Session, operator: Profile, application_id: uuid.UUID, *, approve: bool, reason: str | None
) -> None:
    if approve:
        applications.approve(db, application_id, operator=operator)
    else:
        applications.reject(db, application_id, _need_reason(reason), operator=operator)


def list_volunteers(db: Session) -> list[VolunteerForOperator]:
    return [
        VolunteerForOperator(
            id=volunteer.user_id,
            status=volunteer.status,
            name=profile.full_name,
            role=profile.role,
            email=profile.email,
            contact_phone=volunteer.contact_phone,
            city=volunteer.city,
            areas=sorted(place.area for place in volunteer.areas),
            skills=sorted(skill.kind for skill in volunteer.skills),
            about=volunteer.about,
            created_at=volunteer.created_at,
            decided_at=volunteer.decided_at,
            decision_reason=volunteer.decision_reason,
            ended_by_workers=volunteers.ended_by_workers(db, volunteer),
        )
        for volunteer, profile in volunteers.everybody(db)
    ]


def decide_volunteer(
    db: Session, operator: Profile, user_id: uuid.UUID, *, approve: bool, reason: str | None, identity_checked: bool
) -> None:
    if approve:
        _need_identity(identity_checked)
        volunteers.decide(db, user_id, VolunteerStatus.ACTIVE, operator=operator)
    else:
        volunteers.decide(db, user_id, VolunteerStatus.REJECTED, _need_reason(reason), operator=operator)


def stop_volunteer(db: Session, operator: Profile, user_id: uuid.UUID, reason: str) -> None:
    volunteers.decide(db, user_id, VolunteerStatus.STOPPED, reason, operator=operator)


def list_recoveries(db: Session) -> list[RecoveryForOperator]:
    return [
        RecoveryForOperator(
            id=request.id,
            full_name=request.full_name,
            old_phone=request.old_phone,
            new_phone=request.new_phone,
            details=request.details,
            created_at=request.created_at,
            account_name=profile.full_name if profile else None,
            account_since=profile.created_at if profile else None,
            ask=[PersonToAsk(name=name, contact=contact) for name, contact in recovery.people_to_ask(db, profile)]
            if profile
            else [],
        )
        for request, profile in recovery.waiting(db)
    ]


def decide_recovery(
    db: Session,
    operator: Profile,
    request_id: uuid.UUID,
    *,
    approve: bool,
    reason: str | None,
    identity_checked: bool,
    supabase: SupabaseFactory,
) -> None:
    if approve:
        _need_identity(identity_checked)
        recovery.approve(db, request_id, supabase(), operator=operator)
    else:
        recovery.reject(db, request_id, _need_reason(reason), operator=operator)


def list_deletions(db: Session) -> list[DeletionForOperator]:
    return [
        DeletionForOperator(
            user_id=request.user_id,
            asked_at=request.created_at,
            scheduled_for=request.scheduled_for,
            problem=request.problem,
        )
        for request in account_deletion.waiting(db)
    ]


# --------------------------------------------------------------------------- societies and their administrators
def create_society(db: Session, data: SocietyCreate, *, operator: Profile | None = None) -> Society:
    society = Society(id=uuid.uuid4(), **data.model_dump())
    db.add(society)
    audit.record(
        db, operator, "society_created", "society", society.id, organisation_id=society.id, society=data.society_name
    )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("A society with this name already exists in this city.", code="society_exists") from exc
    db.refresh(society)
    return society


def list_societies(db: Session) -> list[SocietyForOperator]:
    administrators = dict(
        db.execute(
            select(SocietyMember.society_id, func.count())
            .where(
                SocietyMember.membership_role == MembershipRole.ADMIN.value,
                SocietyMember.status == MembershipStatus.ACTIVE.value,
            )
            .group_by(SocietyMember.society_id)
        ).all()
    )
    homes = dict(
        db.execute(
            select(SocietyHousehold.society_id, func.count())
            .where(SocietyHousehold.status == SocietyHomeStatus.CONFIRMED.value)
            .group_by(SocietyHousehold.society_id)
        ).all()
    )
    return [
        SocietyForOperator(
            id=society.id,
            society_name=society.society_name,
            address=society.address,
            city=society.city,
            state=society.state,
            administrators=administrators.get(society.id, 0),
            homes=homes.get(society.id, 0),
            created_at=society.created_at,
        )
        for society in db.scalars(select(Society).order_by(func.lower(Society.society_name)))
    ]


def _invitation_status(invitation: SocietyInvitation) -> str:
    if invitation.used_at is not None:
        return "used"
    if invitation.revoked_at is not None:
        return "revoked"
    return "active" if invitations.as_aware(invitation.expires_at) > utcnow() else "expired"


def list_invitations(db: Session) -> list[InvitationForOperator]:
    rows = db.execute(
        select(SocietyInvitation, Society.society_name, Profile.role)
        .join(Society, Society.id == SocietyInvitation.society_id)
        .outerjoin(Profile, Profile.id == SocietyInvitation.created_by)
        .order_by(SocietyInvitation.created_at.desc(), SocietyInvitation.id)
        .limit(applications.MOST_SHOWN)
    )
    return [
        InvitationForOperator(
            id=invitation.id,
            society=society,
            email=invitation.invited_email,
            status=_invitation_status(invitation),
            invited_by_society=creator == Role.SOCIETY_ADMIN.value,
            created_at=invitation.created_at,
            expires_at=invitation.expires_at,
            used_at=invitation.used_at,
        )
        for invitation, society, creator in rows
    ]


def invite_administrator(db: Session, operator: Profile, society_id: uuid.UUID, email: str) -> InvitationLink:
    limit_action(db, "admin_invitation", operator.id, tries=60, minutes=24 * 60)
    holder = ProfileRepository(db).by_email(email.strip().lower())
    if holder is not None:
        # One login has one role. The invitation could never be used.
        raise ConflictError(
            "This email address already has a BenefitShare account. One login has one role, "
            "so ask the person for another email address.",
            code="email_has_account",
        )
    settings = get_settings()
    created = invitations.create_invitation(
        db,
        society_id=society_id,
        email=email,
        created_by=operator,
        ttl_hours=settings.invitation_ttl_hours,
        frontend_url=settings.frontend_url,
    )
    return InvitationLink(
        society=db.get(Society, society_id).society_name,
        email=created.invitation.invited_email,
        expires_at=created.invitation.expires_at,
        url=created.url,
    )


def revoke_invitation(db: Session, operator: Profile, invitation_id: uuid.UUID) -> None:
    invitation = db.get(SocietyInvitation, invitation_id)
    if invitation is None:
        raise NotFoundError("This invitation was not found.", code="invitation_not_found")
    revoked = db.execute(
        update(SocietyInvitation)
        .where(
            SocietyInvitation.id == invitation_id,
            SocietyInvitation.used_at.is_(None),
            SocietyInvitation.revoked_at.is_(None),
        )
        .values(revoked_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    if revoked.rowcount != 1:
        db.rollback()
        raise ConflictError("This invitation was already used or taken back.", code="invitation_closed")
    society = db.get(Society, invitation.society_id)
    audit.record(
        db,
        operator,
        "invitation_revoked",
        "society_invitation",
        invitation.id,
        organisation_id=society.id,
        society=society.society_name,
    )
    db.commit()


# --------------------------------------------------------------------------- accounts
_APPROVAL_HELPER = (
    select(SocietyHelper.status)
    .where(SocietyHelper.user_id == Profile.id)
    .order_by(SocietyHelper.accepted_at.desc())
    .limit(1)
    .correlate(Profile)
    .scalar_subquery()
)
_APPROVAL_VOLUNTEER = (
    select(VolunteerProfile.status).where(VolunteerProfile.user_id == Profile.id).correlate(Profile).scalar_subquery()
)
# A volunteer's own status, for accounts of every role that offered to help.
_APPROVAL = func.coalesce(_APPROVAL_HELPER, _APPROVAL_VOLUNTEER)


def _like(words: str) -> str:
    escaped = words.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _filtered(statement: Select, search: str, role: Role | None, status: str | None, approval: str | None) -> Select:
    words = search.strip()
    if words:
        found = [
            Profile.full_name.ilike(_like(words), escape="\\"),
            Profile.email.ilike(_like(words), escape="\\"),
        ]
        digits = "".join(character for character in words if character.isdigit())
        if len(digits) >= 4:
            found.append(Profile.phone.like(_like(digits), escape="\\"))
        statement = statement.where(or_(*found))
    if role is not None:
        statement = statement.where(Profile.role == role.value)
    if status:
        statement = statement.where(Profile.account_status == status)
    if approval:
        statement = statement.where(_APPROVAL == approval)
    return statement


def people(
    db: Session,
    *,
    search: str = "",
    role: Role | None = None,
    status: AccountStatus | None = None,
    approval: str | None = None,
    offset: int = 0,
) -> PeoplePage:
    chosen = (search, role, status.value if status else None, approval)
    total = db.scalar(_filtered(select(func.count()).select_from(Profile), *chosen)) or 0
    rows = db.execute(
        _filtered(select(Profile, _APPROVAL), *chosen)
        .order_by(Profile.created_at.desc(), Profile.id)
        .offset(offset)
        .limit(PAGE)
    )
    return PeoplePage(total=total, people=[_row(profile, approved) for profile, approved in rows])


def _row(profile: Profile, approval: str | None) -> PersonRow:
    return PersonRow(
        id=profile.id,
        full_name=profile.full_name,
        role=Role(profile.role),
        account_status=profile.account_status,
        approval=approval,
        created_at=profile.created_at,
    )


def _organisation(db: Session, profile: Profile) -> str | None:
    if profile.role == Role.STAFFING_AGENCY.value:
        return db.scalar(select(AgencyProfile.company_name).where(AgencyProfile.user_id == profile.id))
    if profile.role == Role.SOCIETY_ADMIN.value:
        return db.scalar(
            select(Society.society_name)
            .join(SocietyMember, SocietyMember.society_id == Society.id)
            .where(SocietyMember.user_id == profile.id, SocietyMember.membership_role == MembershipRole.ADMIN.value)
        )
    if profile.role == Role.SOCIETY_HELPER.value:
        helper = society_helpers.latest_for(db, profile.id)
        return db.get(Society, helper.society_id).society_name if helper else None
    return None


def _records(db: Session, user_id: uuid.UUID) -> list[str]:
    """Tables that hold something about this account besides its own setup."""
    found = []
    for table in Base.metadata.sorted_tables:
        if table.name in _SETUP_ONLY:
            continue
        columns = {
            foreign.parent
            for foreign in table.foreign_keys
            if foreign.column.table.name == "profiles" and foreign.column.name == "id"
        }
        # Records of a worker or a household refer to the role's own table.
        columns |= {
            foreign.parent
            for foreign in table.foreign_keys
            if foreign.column.table.name in ("worker_profiles", "employer_profiles")
            and foreign.column.name == "user_id"
        }
        if any(db.scalar(select(func.count()).select_from(table).where(column == user_id)) for column in columns):
            found.append(table.name)
    return found


def _reset_problem(db: Session, profile: Profile) -> str | None:
    if profile.role not in (Role.WORKER.value, Role.EMPLOYER.value):
        return "role"  # societies, agencies, helpers and volunteers were approved by somebody
    if profile.closed_at is not None:
        return "closed"
    return "records" if _records(db, profile.id) else None


def _by(db: Session, entry: AuditLog) -> str:
    if entry.actor_role != audit.OPERATOR:
        return entry.actor_role
    actor = db.get(Profile, entry.actor_id) if entry.actor_id else None
    return actor.full_name if actor else "command line"


def _entries(db: Session, statement: Select) -> list[LogEntry]:
    return [
        LogEntry(id=e.id, action=e.action, by=_by(db, e), details=e.details, created_at=e.created_at)
        for e in db.scalars(statement.order_by(AuditLog.created_at.desc(), AuditLog.id))
    ]


def _history_of(db: Session, profile: Profile) -> list[LogEntry]:
    mine = [profile.id]
    mine += db.scalars(select(OrganisationApplication.id).where(OrganisationApplication.user_id == profile.id))
    mine += db.scalars(select(SocietyHelper.id).where(SocietyHelper.user_id == profile.id))
    mine += db.scalars(select(SocietyInvitation.id).where(SocietyInvitation.used_by == profile.id))
    return _entries(
        db, select(AuditLog).where(AuditLog.entity_type.in_(_ACCOUNT_TOPICS), AuditLog.entity_id.in_(mine)).limit(50)
    )


def history(db: Session, offset: int = 0) -> list[LogEntry]:
    """What the team did, newest first."""
    return _entries(db, select(AuditLog).where(AuditLog.actor_role == audit.OPERATOR).offset(offset).limit(PAGE))


def _get(db: Session, user_id: uuid.UUID, *, lock: bool = False) -> Profile:
    profile = db.get(Profile, user_id, with_for_update=lock, populate_existing=lock)
    if profile is None:
        raise NotFoundError("This account was not found.", code="account_not_found")
    return profile


def person(db: Session, user_id: uuid.UUID) -> PersonDetails:
    profile = _get(db, user_id)
    approval = db.scalar(select(_APPROVAL).select_from(Profile).where(Profile.id == user_id))
    team = profile.role == Role.OPERATOR.value
    return PersonDetails(
        **_row(profile, approval).model_dump(),
        email=profile.email,
        phone=profile.phone,
        phone_verified=profile.phone_verified,
        organisation=_organisation(db, profile),
        closed=profile.closed_at is not None,
        closes_on=account_deletion.planned_for(db, profile),
        can_suspend=not team and profile.account_status == AccountStatus.ACTIVE.value,
        can_reactivate=not team and profile.account_status == AccountStatus.SUSPENDED.value,
        reset_problem=_reset_problem(db, profile),
        history=_history_of(db, profile),
    )


def set_suspended(db: Session, operator: Profile, user_id: uuid.UUID, reason: str, *, suspended: bool) -> PersonDetails:
    """Stops or restores the access. No record is changed, and nothing is deleted."""
    profile = _get(db, user_id, lock=True)
    if profile.role == Role.OPERATOR.value:
        raise ConflictError("Accounts of the team are managed on the server only.", code="operator_account")
    before, after = AccountStatus.ACTIVE.value, AccountStatus.SUSPENDED.value
    if not suspended:
        before, after = after, before
    if profile.account_status != before:
        raise ConflictError("The account has changed in the meantime. Open the page again.", code="account_changed")
    profile.account_status = after
    action = "account_suspended" if suspended else "account_reactivated"
    audit.record(db, operator, action, "profile", profile.id, person=profile.full_name, reason=reason)
    if not suspended:
        notify(db, profile.id, "account_reactivated")
    db.commit()
    return person(db, user_id)


def reset_setup(db: Session, operator: Profile, user_id: uuid.UUID, reason: str) -> None:
    """Somebody chose the wrong kind of account and has not used it yet.

    Removes only the empty setup (the profile), so that they can choose again with
    the same login. The login itself stays. As soon as there is any record, this
    is refused: work, money and history are never deleted to change a role.
    """
    profile = _get(db, user_id, lock=True)
    if _reset_problem(db, profile) is not None:
        raise ConflictError(
            "This account already has records, or was approved by somebody, so its role stays.", code="account_in_use"
        )
    audit.record(db, operator, "account_setup_reset", "profile", profile.id, person=profile.full_name, reason=reason)
    db.flush()
    # Direct statements: the setup and its empty details go together (on delete cascade in the database).
    for details in (WorkerProfile, EmployerProfile):
        db.execute(delete(details).where(details.user_id == user_id))
    db.execute(delete(Profile).where(Profile.id == user_id))
    db.commit()


# --------------------------------------------------------------------------- operator accounts (command line only)
def create(db: Session, *, email: str, full_name: str) -> Profile:
    """Turns a confirmed login into an account of the team, or restores one that was stopped.

    The login itself is made in the Supabase Dashboard, so that no password ever
    passes through this program."""
    user_id = AuthUserRepository(db).find_confirmed_email(email)
    if user_id is None:
        raise NotFoundError(
            f"There is no confirmed login with the email {email}. Create it first: Supabase Dashboard > "
            "Authentication > Users > Add user > Create new user, with 'Auto Confirm User' ticked."
        )
    profile = ProfileRepository(db).get(user_id)
    if profile is not None and profile.role != Role.OPERATOR.value:
        raise ConflictError(
            f"This login already has an account ({profile.role}). One login has one role. Use another email address."
        )
    if profile is None:
        contact = AuthUserRepository(db).confirmed_contact(user_id)
        profile = build_profile(user_id, contact, Role.OPERATOR, full_name=full_name, preferred_language="en")
        db.add(profile)
    elif profile.account_status == AccountStatus.ACTIVE.value:
        raise ConflictError("This person already is an operator.")
    profile.account_status = AccountStatus.ACTIVE.value
    db.flush()
    audit.record(db, None, "operator_created", "profile", profile.id, person=profile.full_name)
    db.commit()
    db.refresh(profile)
    return profile


def stop(db: Session, *, email: str) -> Profile:
    """Ends the access of an operator at once. The history keeps the name."""
    profile = ProfileRepository(db).by_email(email.strip().lower())
    if profile is None or profile.role != Role.OPERATOR.value:
        raise NotFoundError("No operator uses this email address.")
    profile.account_status = AccountStatus.SUSPENDED.value
    audit.record(db, None, "operator_stopped", "profile", profile.id, person=profile.full_name)
    db.commit()
    return profile


def team(db: Session) -> list[Profile]:
    return list(db.scalars(select(Profile).where(Profile.role == Role.OPERATOR.value).order_by(Profile.created_at)))
