"""The staffing agency's own profile and home page."""

from collections import defaultdict

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.constants import OrganisationKind, PlacementStatus, Role, RosterStatus
from app.core.dates import business_today, month_start
from app.core.errors import NotFoundError
from app.models import AgencyProfile, AgencyServiceArea, Profile
from app.schemas.dashboard import AgencyDashboard, DashboardAlert
from app.schemas.organisation import (
    AgencyProfileOut,
    AgencyProfileUpdate,
    AgencyStats,
    HouseholdPlacements,
)
from app.schemas.profile import ProfileOut
from app.services import notifications as notification_service
from app.services import placements, roster


def get_agency(db: Session, profile: Profile) -> AgencyProfile:
    agency = db.get(AgencyProfile, profile.id)
    if agency is None:
        raise NotFoundError("Agency profile not found.")
    return agency


def as_organisation(db: Session, profile: Profile) -> roster.Organisation:
    return roster.Organisation(OrganisationKind.STAFFING_AGENCY, profile.id, get_agency(db, profile).company_name)


def _areas(db: Session, agency: AgencyProfile) -> list[str]:
    return list(
        db.scalars(
            select(AgencyServiceArea.area)
            .where(AgencyServiceArea.agency_id == agency.user_id)
            .order_by(AgencyServiceArea.area)
        )
    )


def agency_out(db: Session, profile: Profile, agency: AgencyProfile) -> AgencyProfileOut:
    return AgencyProfileOut(
        company_name=agency.company_name,
        contact_person=agency.contact_person,
        contact_phone=agency.contact_phone,
        city=agency.city,
        service_areas=_areas(db, agency),
        gst_number=agency.gst_number,
        account_status=profile.account_status,
        updated_at=agency.updated_at,
    )


def update_agency(db: Session, profile: Profile, update: AgencyProfileUpdate) -> AgencyProfile:
    agency = get_agency(db, profile)
    changes = update.model_dump(exclude_unset=True)
    areas = changes.pop("service_areas", None)
    for field, value in changes.items():
        if value is not None or field == "gst_number":  # only the GST number may be emptied
            setattr(agency, field, value)
    if areas is not None:
        db.execute(delete(AgencyServiceArea).where(AgencyServiceArea.agency_id == agency.user_id))
        db.add_all(AgencyServiceArea(agency_id=agency.user_id, area=area) for area in areas)
    db.commit()
    db.refresh(agency)
    return agency


def dashboard(db: Session, profile: Profile) -> AgencyDashboard:
    agency = get_agency(db, profile)
    organisation = as_organisation(db, profile)
    listed = roster.entries(db, organisation)
    all_placements = placements.for_agency(db, profile.id, limit=None)
    replacements = placements.open_replacements(db, profile.id)
    today = business_today()
    running = [p for p in all_placements if p.status in placements.RUNNING]

    def count(status: PlacementStatus) -> int:
        return sum(1 for p in all_placements if p.status == status.value)

    by_household: dict = defaultdict(list)
    for placement in running:
        by_household[placement.employer_id].append(placements.placement_out(db, placement, Role.STAFFING_AGENCY))

    on_list = sum(1 for entry in listed if entry.status == RosterStatus.ACTIVE.value)
    alerts: list[DashboardAlert] = []
    if replacements:
        alerts.append(
            DashboardAlert(
                code="agency_replacements",
                level="warning",
                params={"count": len(replacements)},
                link="/agency/replacements",
            )
        )
    alerts += [
        DashboardAlert(
            code="agency_leave_over",
            level="warning",
            params={"worker": placements.names(db, p)["worker"], "last_date": p.leave_until.isoformat()},
            link="/agency/placements",
        )
        for p in running
        if p.leave_until is not None and p.leave_until < today
    ]
    alerts += [
        DashboardAlert(
            code="agency_stand_in_over",
            level="warning",
            params={"worker": placements.names(db, p)["worker"], "last_date": p.stand_in_until.isoformat()},
            link="/agency/placements",
        )
        for p in running
        if p.stand_in_until is not None and p.stand_in_until < today
    ]
    if days_missing := sum(p.work_days is None for p in running):
        alerts.append(
            DashboardAlert(
                code="agency_days_missing",
                level="info",
                params={"count": days_missing},
                link="/agency/working-today",
            )
        )
    if not listed:
        alerts.append(DashboardAlert(code="agency_add_workers", level="info", link="/agency/workers"))

    return AgencyDashboard(
        profile=ProfileOut.model_validate(profile),
        agency=agency_out(db, profile, agency),
        stats=AgencyStats(
            workers_on_list=on_list,
            waiting_for_worker=sum(1 for entry in listed if entry.status == RosterStatus.INVITED.value)
            + count(PlacementStatus.PROPOSED),
            placed=count(PlacementStatus.ACTIVE),
            on_leave=count(PlacementStatus.ON_LEAVE),
            waiting_for_household=count(PlacementStatus.ACCEPTED),
            open_replacements=len(replacements),
            working_today=placements.count_planned(all_placements, today),
            placed_this_month=placements.count_placed(all_placements, month_start(today)),
        ),
        households=[
            HouseholdPlacements(household=items[0].household, placements=items) for items in by_household.values()
        ],
        alerts=alerts,
        notifications=notification_service.list_for(db, profile.id, limit=5),
    )
