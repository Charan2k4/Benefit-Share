"""Society administrator features.

A society admin can only reach data through their own active admin membership.
They receive aggregate counts and display names, never other users' emails,
phone numbers, addresses, salary, welfare or financial data.
"""

from sqlalchemy.orm import Session

from app.core.constants import MembershipRole, MembershipStatus
from app.core.errors import PermissionDeniedError
from app.models import Profile, Society
from app.repositories.societies import SocietyRepository
from app.schemas.dashboard import AffiliatedHousehold, DashboardAlert, SocietyStats
from app.schemas.society import SocietyUpdate


def get_admin_society(db: Session, profile: Profile) -> Society:
    repo = SocietyRepository(db)
    membership = repo.get_admin_membership(profile.id)
    society = repo.get(membership.society_id) if membership else None
    if society is None:
        raise PermissionDeniedError("Your account is not linked to an active society.", code="no_society")
    return society


def update_society(db: Session, society: Society, update: SocietyUpdate) -> Society:
    for field, value in update.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(society, field, value)
    db.commit()
    db.refresh(society)
    return society


def society_overview(
    db: Session, society: Society
) -> tuple[SocietyStats, list[AffiliatedHousehold], list[DashboardAlert]]:
    repo = SocietyRepository(db)
    counts = repo.member_counts(society.id)

    def count(role: MembershipRole, status: MembershipStatus | None = None) -> int:
        return sum(n for (r, s), n in counts.items() if r == role.value and (status is None or s == status.value))

    households_total, households = repo.affiliated_households(society.id)
    workers_in_households, active_employments = repo.employment_counts(society.id)
    stats = SocietyStats(
        registered_workers=count(MembershipRole.WORKER),
        active_workers=count(MembershipRole.WORKER, MembershipStatus.ACTIVE),
        pending_workers=count(MembershipRole.WORKER, MembershipStatus.PENDING),
        housekeeping_staff=count(MembershipRole.HOUSEKEEPING_STAFF, MembershipStatus.ACTIVE),
        affiliated_households=households_total,
        administrators=count(MembershipRole.ADMIN, MembershipStatus.ACTIVE),
        workers_in_households=workers_in_households,
        active_employments=active_employments,
    )
    alerts: list[DashboardAlert] = []
    if stats.pending_workers:
        alerts.append(DashboardAlert(code="society_pending_workers", level="warning"))
    if households_total == 0:
        alerts.append(DashboardAlert(code="society_no_households", level="info"))
    return (
        stats,
        [AffiliatedHousehold(full_name=n, affiliated_since=d, active_workers=c) for n, d, c in households],
        alerts,
    )
