"""The BenefitShare team's pages. Every endpoint needs an active account with the role `operator`.

Operator accounts are created only on the server (app/cli.py create-operator).
"""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import DbSession, OperatorProfileDep, get_supabase_admin, require_operator
from app.core.constants import AccountStatus, ApplicationStatus, Role
from app.schemas.operator import (
    AdminInvite,
    ApplicationForOperator,
    DecisionIn,
    DeletionForOperator,
    InvitationForOperator,
    InvitationLink,
    LogEntry,
    Overview,
    PeoplePage,
    PersonDetails,
    ReasonIn,
    RecoveryForOperator,
    SocietyCreate,
    SocietyForOperator,
    VolunteerForOperator,
)
from app.services import operators

# The dependency stands on the router, so that no endpoint can be added here without it.
router = APIRouter(prefix="/operator", tags=["operator"], dependencies=[Depends(require_operator)])

Offset = Annotated[int, Query(ge=0, le=100_000)]


@router.get("/overview", response_model=Overview)
def overview(db: DbSession) -> Overview:
    return operators.overview(db)


# --------------------------------------------------------------------------- applications
@router.get("/applications", response_model=list[ApplicationForOperator])
def list_applications(
    db: DbSession, status: ApplicationStatus = ApplicationStatus.PENDING
) -> list[ApplicationForOperator]:
    return operators.list_applications(db, status)


@router.post("/applications/{application_id}/decision", response_model=Overview)
def decide_application(
    application_id: uuid.UUID, data: DecisionIn, operator: OperatorProfileDep, db: DbSession
) -> Overview:
    """Approving creates the account with its role. A rejected applicant reads the reason and can send it again."""
    operators.decide_application(db, operator, application_id, approve=data.decision == "approve", reason=data.reason)
    return operators.overview(db)


@router.get("/volunteers", response_model=list[VolunteerForOperator])
def list_volunteers(db: DbSession) -> list[VolunteerForOperator]:
    return operators.list_volunteers(db)


@router.post("/volunteers/{user_id}/decision", response_model=list[VolunteerForOperator])
def decide_volunteer(
    user_id: uuid.UUID, data: DecisionIn, operator: OperatorProfileDep, db: DbSession
) -> list[VolunteerForOperator]:
    operators.decide_volunteer(
        db,
        operator,
        user_id,
        approve=data.decision == "approve",
        reason=data.reason,
        identity_checked=data.identity_checked,
    )
    return operators.list_volunteers(db)


@router.post("/volunteers/{user_id}/stop", response_model=list[VolunteerForOperator])
def stop_volunteer(
    user_id: uuid.UUID, data: ReasonIn, operator: OperatorProfileDep, db: DbSession
) -> list[VolunteerForOperator]:
    """Ends all help by this volunteer, for good. The workers are told."""
    operators.stop_volunteer(db, operator, user_id, data.reason)
    return operators.list_volunteers(db)


# --------------------------------------------------------------------------- lost numbers and closing accounts
@router.get("/recoveries", response_model=list[RecoveryForOperator])
def list_recoveries(db: DbSession) -> list[RecoveryForOperator]:
    return operators.list_recoveries(db)


@router.post("/recoveries/{request_id}/decision", response_model=list[RecoveryForOperator])
def decide_recovery(
    request_id: uuid.UUID,
    data: DecisionIn,
    operator: OperatorProfileDep,
    db: DbSession,
    supabase: Annotated[operators.SupabaseFactory, Depends(get_supabase_admin)],
) -> list[RecoveryForOperator]:
    """Moves the old account to the new number. Needs a check of the person's identity."""
    operators.decide_recovery(
        db,
        operator,
        request_id,
        approve=data.decision == "approve",
        reason=data.reason,
        identity_checked=data.identity_checked,
        supabase=supabase,
    )
    return operators.list_recoveries(db)


@router.get("/deletions", response_model=list[DeletionForOperator])
def list_deletions(db: DbSession) -> list[DeletionForOperator]:
    """Accounts that wait to be closed, and what is missing. The regular jobs close them."""
    return operators.list_deletions(db)


# --------------------------------------------------------------------------- societies and invitations
@router.get("/societies", response_model=list[SocietyForOperator])
def list_societies(db: DbSession) -> list[SocietyForOperator]:
    return operators.list_societies(db)


@router.post("/societies", response_model=list[SocietyForOperator], status_code=status.HTTP_201_CREATED)
def create_society(data: SocietyCreate, operator: OperatorProfileDep, db: DbSession) -> list[SocietyForOperator]:
    operators.create_society(db, data, operator=operator)
    return operators.list_societies(db)


@router.get("/invitations", response_model=list[InvitationForOperator])
def list_invitations(db: DbSession) -> list[InvitationForOperator]:
    return operators.list_invitations(db)


@router.post("/invitations", response_model=InvitationLink, status_code=status.HTTP_201_CREATED)
def invite_administrator(data: AdminInvite, operator: OperatorProfileDep, db: DbSession) -> InvitationLink:
    """The link is in this answer only. Nothing is sent: the operator passes it on."""
    return operators.invite_administrator(db, operator, data.society_id, str(data.email))


@router.post("/invitations/{invitation_id}/revoke", response_model=list[InvitationForOperator])
def revoke_invitation(
    invitation_id: uuid.UUID, operator: OperatorProfileDep, db: DbSession
) -> list[InvitationForOperator]:
    operators.revoke_invitation(db, operator, invitation_id)
    return operators.list_invitations(db)


# --------------------------------------------------------------------------- accounts
@router.get("/people", response_model=PeoplePage)
def search_people(
    db: DbSession,
    search: Annotated[str, Query(max_length=100)] = "",
    role: Role | None = None,
    status: AccountStatus | None = None,
    approval: Literal["pending", "active", "paused", "rejected", "stopped", "revoked"] | None = None,
    offset: Offset = 0,
) -> PeoplePage:
    return operators.people(db, search=search, role=role, status=status, approval=approval, offset=offset)


@router.get("/people/{user_id}", response_model=PersonDetails)
def read_person(user_id: uuid.UUID, db: DbSession) -> PersonDetails:
    return operators.person(db, user_id)


@router.post("/people/{user_id}/suspend", response_model=PersonDetails)
def suspend(user_id: uuid.UUID, data: ReasonIn, operator: OperatorProfileDep, db: DbSession) -> PersonDetails:
    return operators.set_suspended(db, operator, user_id, data.reason, suspended=True)


@router.post("/people/{user_id}/reactivate", response_model=PersonDetails)
def reactivate(user_id: uuid.UUID, data: ReasonIn, operator: OperatorProfileDep, db: DbSession) -> PersonDetails:
    return operators.set_suspended(db, operator, user_id, data.reason, suspended=False)


@router.post("/people/{user_id}/reset-setup", status_code=status.HTTP_204_NO_CONTENT)
def reset_setup(user_id: uuid.UUID, data: ReasonIn, operator: OperatorProfileDep, db: DbSession) -> None:
    """For a wrongly chosen kind of account that was never used. Refused as soon as there are records."""
    operators.reset_setup(db, operator, user_id, data.reason)


@router.get("/history", response_model=list[LogEntry])
def history(db: DbSession, offset: Offset = 0) -> list[LogEntry]:
    return operators.history(db, offset)
