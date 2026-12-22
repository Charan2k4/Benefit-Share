"""Society-admin-only endpoints, always scoped to the admin's own society."""

from fastapi import APIRouter, status

from app.api.deps import DbSession, SocietyAdminProfileDep
from app.core.config import get_settings
from app.repositories.societies import InvitationRepository
from app.schemas.dashboard import SocietyDashboard
from app.schemas.profile import ProfileOut
from app.schemas.society import (
    InvitationCreatedResponse,
    InvitationCreateRequest,
    PendingInvitationOut,
    SocietyOut,
    SocietyUpdate,
)
from app.services import invitations as invitation_service
from app.services import societies as society_service

router = APIRouter(prefix="/society", tags=["society"])


@router.get("/profile", response_model=SocietyOut)
def read_society(profile: SocietyAdminProfileDep, db: DbSession) -> SocietyOut:
    return SocietyOut.model_validate(society_service.get_admin_society(db, profile))


@router.patch("/profile", response_model=SocietyOut)
def update_society(update: SocietyUpdate, profile: SocietyAdminProfileDep, db: DbSession) -> SocietyOut:
    society = society_service.get_admin_society(db, profile)
    return SocietyOut.model_validate(society_service.update_society(db, society, update))


@router.get("/dashboard", response_model=SocietyDashboard)
def society_dashboard(profile: SocietyAdminProfileDep, db: DbSession) -> SocietyDashboard:
    society = society_service.get_admin_society(db, profile)
    stats, households, alerts = society_service.society_overview(db, society)
    return SocietyDashboard(
        profile=ProfileOut.model_validate(profile),
        society=SocietyOut.model_validate(society),
        stats=stats,
        affiliated_households=households,
        alerts=alerts,
    )


@router.get("/invitations", response_model=list[PendingInvitationOut])
def list_invitations(profile: SocietyAdminProfileDep, db: DbSession) -> list[PendingInvitationOut]:
    society = society_service.get_admin_society(db, profile)
    pending = InvitationRepository(db).list_pending(society.id, invitation_service.utc_now())
    return [PendingInvitationOut.model_validate(i) for i in pending]


@router.post("/invitations", response_model=InvitationCreatedResponse, status_code=status.HTTP_201_CREATED)
def invite_co_admin(
    request: InvitationCreateRequest, profile: SocietyAdminProfileDep, db: DbSession
) -> InvitationCreatedResponse:
    """An existing admin invites a co-administrator to THEIR OWN society only."""
    society = society_service.get_admin_society(db, profile)
    settings = get_settings()
    created = invitation_service.create_invitation(
        db,
        society_id=society.id,
        email=str(request.email),
        created_by=profile.id,
        ttl_hours=settings.invitation_ttl_hours,
        frontend_url=settings.frontend_url,
    )
    return InvitationCreatedResponse(
        invitation_id=created.invitation.id,
        invited_email=created.invitation.invited_email,
        expires_at=created.invitation.expires_at,
        invitation_url=created.url,
    )
