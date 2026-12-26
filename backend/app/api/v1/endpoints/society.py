"""Society-admin-only endpoints, always scoped to the admin's own society."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.deps import DbSession, SocietyAdminProfileDep
from app.api.files import csv_file
from app.api.params import MonthQuery, chosen_month
from app.core.config import get_settings
from app.models import Society
from app.repositories.societies import InvitationRepository
from app.schemas.dashboard import SocietyDashboard
from app.schemas.organisation import AuditEntryOut, EndReason, RosterInvite
from app.schemas.profile import ProfileOut
from app.schemas.salary import VoidRequest
from app.schemas.society import (
    BuildingOut,
    BuildingSave,
    CheckCreate,
    HomeAnswer,
    HomeInvite,
    HomePlace,
    HomeProposal,
    InvitationCreatedResponse,
    InvitationCreateRequest,
    PendingInvitationOut,
    SocietyHomeOut,
    SocietyOut,
    SocietyReport,
    SocietyUpdate,
    SocietyWorkerOut,
    StaffInvite,
    StaffUpdate,
)
from app.services import audit, roster, society_homes, society_reports, society_workers
from app.services import invitations as invitation_service
from app.services import notifications as notification_service
from app.services import societies as society_service

router = APIRouter(prefix="/society", tags=["society"])


def _my_society(profile: SocietyAdminProfileDep, db: DbSession) -> Society:
    return society_service.get_admin_society(db, profile)


MySociety = Annotated[Society, Depends(_my_society)]


@router.get("/profile", response_model=SocietyOut)
def read_society(profile: SocietyAdminProfileDep, db: DbSession) -> SocietyOut:
    return SocietyOut.model_validate(society_service.get_admin_society(db, profile))


@router.patch("/profile", response_model=SocietyOut)
def update_society(update: SocietyUpdate, profile: SocietyAdminProfileDep, db: DbSession) -> SocietyOut:
    society = society_service.get_admin_society(db, profile)
    return SocietyOut.model_validate(society_service.update_society(db, profile, society, update))


@router.get("/dashboard", response_model=SocietyDashboard)
def society_dashboard(profile: SocietyAdminProfileDep, db: DbSession) -> SocietyDashboard:
    society = society_service.get_admin_society(db, profile)
    stats, alerts, ending = society_service.society_overview(db, society)
    return SocietyDashboard(
        profile=ProfileOut.model_validate(profile),
        society=SocietyOut.model_validate(society),
        stats=stats,
        alerts=alerts,
        ending_checks=ending,
        notifications=notification_service.list_for(db, profile.id, limit=5),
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


# --------------------------------------------------------------------------- buildings
@router.get("/buildings", response_model=list[BuildingOut])
def list_buildings(society: MySociety, db: DbSession) -> list[BuildingOut]:
    return society_homes.buildings_out(db, society)


@router.post("/buildings", response_model=list[BuildingOut], status_code=status.HTTP_201_CREATED)
def add_building(
    data: BuildingSave, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> list[BuildingOut]:
    society_homes.add_building(db, profile, society, data.name)
    return society_homes.buildings_out(db, society)


@router.patch("/buildings/{building_id}", response_model=list[BuildingOut])
def rename_building(
    building_id: uuid.UUID, data: BuildingSave, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> list[BuildingOut]:
    society_homes.rename_building(db, profile, society, building_id, data.name)
    return society_homes.buildings_out(db, society)


@router.delete("/buildings/{building_id}", response_model=list[BuildingOut])
def remove_building(
    building_id: uuid.UUID, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> list[BuildingOut]:
    """Only a building that no home ever used."""
    society_homes.remove_building(db, profile, society, building_id)
    return society_homes.buildings_out(db, society)


# --------------------------------------------------------------------------- homes
@router.get("/households", response_model=list[SocietyHomeOut])
def list_homes(society: MySociety, db: DbSession) -> list[SocietyHomeOut]:
    return society_homes.homes_out(db, society)


@router.post("/households", response_model=list[SocietyHomeOut], status_code=status.HTTP_201_CREATED)
def invite_home(
    data: HomeInvite, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> list[SocietyHomeOut]:
    """Ask a household, by its Household Code, whether it belongs to this society."""
    society_homes.invite_home(db, profile, society, data)
    return society_homes.homes_out(db, society)


@router.post("/households/{home_id}/answer", response_model=list[SocietyHomeOut])
def answer_home(
    home_id: uuid.UUID, data: HomeAnswer, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> list[SocietyHomeOut]:
    """A household chose this society in its profile. Does it belong here?"""
    society_homes.answer_home(db, profile, society, home_id, accept=data.accept, where=data)
    return society_homes.homes_out(db, society)


@router.patch("/households/{home_id}", response_model=list[SocietyHomeOut])
def change_place(home_id: uuid.UUID, data: HomePlace, society: MySociety, db: DbSession) -> list[SocietyHomeOut]:
    society_homes.change_place(db, society, home_id, data)
    return society_homes.homes_out(db, society)


@router.post("/households/{home_id}/end", response_model=list[SocietyHomeOut])
def remove_home(
    home_id: uuid.UUID, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> list[SocietyHomeOut]:
    society_homes.remove_home(db, profile, society, home_id)
    return society_homes.homes_out(db, society)


# --------------------------------------------------------------------------- workers and housekeeping staff
@router.get("/workers", response_model=list[SocietyWorkerOut])
def list_workers(society: MySociety, db: DbSession) -> list[SocietyWorkerOut]:
    return society_workers.workers(db, society)


@router.post("/workers", response_model=SocietyWorkerOut, status_code=status.HTTP_201_CREATED)
def invite_worker(
    data: RosterInvite, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    """Ask a worker, by mobile number, to be on the society's list. The worker decides."""
    entry = roster.invite(db, profile, society_workers.as_organisation(society), data)
    return society_workers.worker_out(db, entry)


@router.post("/staff", response_model=SocietyWorkerOut, status_code=status.HTTP_201_CREATED)
def invite_staff(
    data: StaffInvite, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    """Someone who works for the society itself. They agree first, like everybody else."""
    return society_workers.worker_out(db, society_workers.invite_staff(db, profile, society, data))


@router.patch("/staff/{entry_id}", response_model=SocietyWorkerOut)
def update_staff(
    entry_id: uuid.UUID, data: StaffUpdate, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    return society_workers.worker_out(db, society_workers.update_staff(db, profile, society, entry_id, data))


@router.post("/workers/{entry_id}/end", response_model=SocietyWorkerOut)
def remove_worker(
    entry_id: uuid.UUID, data: EndReason, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    organisation = society_workers.as_organisation(society)
    return society_workers.worker_out(db, roster.end_entry(db, profile, organisation, entry_id, data.reason))


@router.post("/workers/{entry_id}/homes", response_model=SocietyWorkerOut, status_code=status.HTTP_201_CREATED)
def propose_home(
    entry_id: uuid.UUID, data: HomeProposal, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    """ "This worker works in this home": the worker is asked first, then the household."""
    entry = society_workers.propose_home(db, profile, society, entry_id, data.home_id)
    return society_workers.worker_out(db, entry)


@router.post("/home-links/{link_id}/end", response_model=SocietyWorkerOut)
def end_home_link(
    link_id: uuid.UUID, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    return society_workers.worker_out(db, society_workers.end_link(db, profile, society, link_id))


@router.post("/workers/{entry_id}/checks", response_model=SocietyWorkerOut, status_code=status.HTTP_201_CREATED)
def record_check(
    entry_id: uuid.UUID, data: CheckCreate, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    """What was looked at and when. Never the number of a document."""
    return society_workers.worker_out(db, society_workers.record_check(db, profile, society, entry_id, data))


@router.post("/checks/{check_id}/void", response_model=SocietyWorkerOut)
def void_check(
    check_id: uuid.UUID, data: VoidRequest, profile: SocietyAdminProfileDep, society: MySociety, db: DbSession
) -> SocietyWorkerOut:
    return society_workers.worker_out(db, society_workers.void_check(db, profile, society, check_id, data.reason))


# --------------------------------------------------------------------------- report and history
@router.get("/report", response_model=SocietyReport)
def read_report(society: MySociety, db: DbSession, month: MonthQuery = None) -> SocietyReport:
    return society_reports.report(db, society, chosen_month(month))


@router.get("/report/workers.csv", response_class=Response)
def workers_file(society: MySociety, db: DbSession) -> Response:
    return csv_file(society_reports.workers_csv(db, society), "workers")


@router.get("/report/households.csv", response_class=Response)
def homes_file(society: MySociety, db: DbSession) -> Response:
    return csv_file(society_reports.homes_csv(db, society), "households")


@router.get("/history", response_model=list[AuditEntryOut])
def history(
    society: MySociety, db: DbSession, offset: Annotated[int, Query(ge=0, le=10_000)] = 0
) -> list[AuditEntryOut]:
    """Who changed what on the society's lists."""
    return [AuditEntryOut.model_validate(entry) for entry in audit.history(db, society.id, offset=offset)]
