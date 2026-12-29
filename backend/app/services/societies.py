"""Society administrator features.

A society admin can only reach data through their own active admin membership.
They receive names and counts, never a household's address or phone number, and
nothing about salaries, payments, help, welfare or papers.
"""

from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import CheckKind, HelperStatus, RosterStatus, SocietyHomeStatus
from app.core.dates import business_today
from app.core.errors import PermissionDeniedError
from app.models import Profile, Society, SocietyHelper
from app.repositories.societies import SocietyRepository
from app.schemas.dashboard import DashboardAlert, SocietyStats
from app.schemas.society import EndingCheck, SocietyUpdate
from app.services import audit, society_homes, society_links, society_reports, society_workers


def get_admin_society(db: Session, profile: Profile) -> Society:
    repo = SocietyRepository(db)
    membership = repo.get_admin_membership(profile.id)
    society = repo.get(membership.society_id) if membership else None
    if society is None:
        raise PermissionDeniedError("Your account is not linked to an active society.", code="no_society")
    return society


def update_society(db: Session, admin: Profile, society: Society, update: SocietyUpdate) -> Society:
    for field, value in update.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(society, field, value)
    if db.is_modified(society):
        audit.record(db, admin, "society_changed", "society", society.id, organisation_id=society.id)
    db.commit()
    db.refresh(society)
    return society


def _helpers(db: Session, society: Society) -> tuple[int, int]:
    """Office helpers who work, and those who wait for an administrator's answer."""
    statuses = Counter(db.scalars(select(SocietyHelper.status).where(SocietyHelper.society_id == society.id)))
    return statuses[HelperStatus.ACTIVE.value], statuses[HelperStatus.PENDING.value]


def society_overview(db: Session, society: Society) -> tuple[SocietyStats, list[DashboardAlert], list[EndingCheck]]:
    repo = SocietyRepository(db)
    homes = Counter(home.status for home in society_homes.homes(db, society))
    people = society_workers.workers(db, society)
    active = [person for person in people if person.status == RosterStatus.ACTIVE.value]
    staff = sum(person.relationship == society_workers.STAFF for person in active)
    helpers, helpers_waiting = _helpers(db, society)
    stats = SocietyStats(
        homes=homes[SocietyHomeStatus.CONFIRMED.value],
        workers=len(active) - staff,
        staff=staff,
        waiting_for_worker=sum(person.status == RosterStatus.INVITED.value for person in people),
        workers_in_homes=repo.count_workers_in_homes(society.id),
        administrators=repo.count_administrators(society.id),
        helpers=helpers,
        helpers_waiting=helpers_waiting,
    )
    today = business_today()
    unchecked = sum(society_reports.standing(person, CheckKind.IDENTITY) is None for person in active)
    ending = society_reports.ending_checks(active, today)
    waiting = [
        ("society_helpers_waiting", "warning", helpers_waiting, "/society/helpers"),
        (
            "society_homes_waiting",
            "warning",
            homes[SocietyHomeStatus.WAITING_SOCIETY.value],
            society_homes.SOCIETY_PAGE,
        ),
        ("society_checks_expired", "warning", sum(check.expired for check in ending), society_links.SOCIETY_PAGE),
        ("society_checks_ending", "warning", sum(not check.expired for check in ending), society_links.SOCIETY_PAGE),
        ("society_workers_waiting", "info", stats.waiting_for_worker, society_links.SOCIETY_PAGE),
        ("society_identity_missing", "info", unchecked, society_links.SOCIETY_PAGE),
    ]
    alerts = [
        DashboardAlert(code=code, level=level, params={"count": count}, link=link)
        for code, level, count, link in waiting
        if count
    ]
    if not homes[SocietyHomeStatus.CONFIRMED.value]:
        alerts.append(DashboardAlert(code="society_no_households", level="info", link=society_homes.SOCIETY_PAGE))
    return stats, alerts, ending
