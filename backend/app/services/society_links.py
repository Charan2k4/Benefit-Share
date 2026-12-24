"""Which worker works in which home, as a society knows it (M9).

The society suggests it, the worker is asked first and then the household. Only
after both said yes does the society see it as a fact. It is a note for the
society and gives nobody any right: work, salary and attendance stay between the
worker and the household.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import HomeWorkerStatus, Role
from app.core.errors import ConflictError, NotFoundError
from app.models import (
    Employment,
    OrganisationWorker,
    Profile,
    Society,
    SocietyBuilding,
    SocietyHomeWorker,
    SocietyHousehold,
    WorkerCheck,
)
from app.models.base import utcnow
from app.schemas.society import CheckOut, HouseholdWorkerOut, WorkerHomeOut
from app.services import audit, society_people
from app.services.notifications import notify
from app.services.placement_events import household_label

WORKER_PAGE = "/worker/organisations"
HOUSEHOLD_PAGE = "/employer/requests"
SOCIETY_PAGE = "/society/workers"
OPEN = (
    HomeWorkerStatus.WAITING_WORKER.value,
    HomeWorkerStatus.WAITING_HOUSEHOLD.value,
    HomeWorkerStatus.CONFIRMED.value,
)


def place(home: SocietyHousehold, building: SocietyBuilding | None) -> str | None:
    """For example: Tower A, 402"""
    return ", ".join(part for part in (building.name if building else None, home.unit) if part) or None


def names(db: Session, link: SocietyHomeWorker) -> dict[str, str]:
    entry = db.get(OrganisationWorker, link.roster_id)
    home = db.get(SocietyHousehold, link.household_id)
    return {
        "worker": db.get(Profile, entry.worker_id).full_name,
        "household": household_label(db, home.employer_id),
    }


# --------------------------------------------------------------------------- reading
def _for_entry(db: Session, entry: OrganisationWorker) -> list[SocietyHomeWorker]:
    return list(
        db.scalars(
            select(SocietyHomeWorker)
            .where(SocietyHomeWorker.roster_id == entry.id)
            .order_by(SocietyHomeWorker.created_at, SocietyHomeWorker.id)
        )
    )


def homes_of(db: Session, entry: OrganisationWorker) -> list[WorkerHomeOut]:
    """For the society and for the worker: the homes that are open or confirmed."""
    result = []
    for link in _for_entry(db, entry):
        if link.status not in OPEN:
            continue
        home = db.get(SocietyHousehold, link.household_id)
        building = db.get(SocietyBuilding, home.building_id) if home.building_id else None
        result.append(
            WorkerHomeOut(
                id=link.id,
                household=household_label(db, home.employer_id),
                place=place(home, building),
                status=link.status,
                confirmed_at=link.confirmed_at,
            )
        )
    return result


def checks_of(db: Session, entry: OrganisationWorker) -> list[CheckOut]:
    checks = db.scalars(
        select(WorkerCheck)
        .where(WorkerCheck.roster_id == entry.id)
        .order_by(WorkerCheck.checked_on.desc(), WorkerCheck.created_at.desc())
    )
    return [CheckOut.model_validate(check) for check in checks]


def for_household(db: Session, employer: Profile) -> list[HouseholdWorkerOut]:
    """What the household is asked, and what it has confirmed. Nothing before the worker said yes."""
    rows = db.scalars(
        select(SocietyHomeWorker)
        .join(SocietyHousehold, SocietyHousehold.id == SocietyHomeWorker.household_id)
        .where(
            SocietyHousehold.employer_id == employer.id,
            SocietyHomeWorker.status.in_((HomeWorkerStatus.WAITING_HOUSEHOLD.value, HomeWorkerStatus.CONFIRMED.value)),
        )
        .order_by(SocietyHomeWorker.created_at, SocietyHomeWorker.id)
    )
    return [HouseholdWorkerOut(id=link.id, worker=names(db, link)["worker"], status=link.status) for link in rows]


# --------------------------------------------------------------------------- answers
def _society_id(db: Session, link: SocietyHomeWorker) -> uuid.UUID:
    return db.get(SocietyHousehold, link.household_id).society_id


def _mine(db: Session, user: Profile, link_id: uuid.UUID) -> SocietyHomeWorker:
    link = db.get(SocietyHomeWorker, link_id, with_for_update=True, populate_existing=True)
    if link is not None:
        if user.role == Role.WORKER.value:
            owner = db.get(OrganisationWorker, link.roster_id).worker_id
        else:
            owner = db.get(SocietyHousehold, link.household_id).employer_id
            # The household is not asked, and learns nothing, before the worker said yes.
            if link.status == HomeWorkerStatus.WAITING_WORKER.value:
                owner = None
        if owner == user.id:
            return link
    raise NotFoundError("This question was not found.", code="home_link_not_found")


def answer(db: Session, user: Profile, link_id: uuid.UUID, *, accept: bool) -> None:
    """The worker answers first, then the household."""
    link = _mine(db, user, link_id)
    is_worker = user.role == Role.WORKER.value
    expected = HomeWorkerStatus.WAITING_WORKER if is_worker else HomeWorkerStatus.WAITING_HOUSEHOLD
    if link.status != expected.value:
        raise ConflictError("You have already answered this.", code="already_answered")
    society_id = _society_id(db, link)
    who = names(db, link)
    if not accept:
        _close(link, HomeWorkerStatus.DECLINED, "worker" if is_worker else "household")
        society_people.tell(db, society_id, "society_work_declined", who, SOCIETY_PAGE)
        _log(db, user, "work_declined", link, who)
    elif is_worker:
        link.status = HomeWorkerStatus.WAITING_HOUSEHOLD.value
        employer_id = db.get(SocietyHousehold, link.household_id).employer_id
        society = db.get(Society, society_id).society_name
        notify(db, employer_id, "society_work_ask_home", {"society": society, "worker": who["worker"]}, HOUSEHOLD_PAGE)
    else:
        link.status = HomeWorkerStatus.CONFIRMED.value
        link.confirmed_at = utcnow()
        society_people.tell(db, society_id, "society_work_confirmed", who, SOCIETY_PAGE)
        _log(db, user, "work_confirmed", link, who)
    db.commit()


def end(db: Session, user: Profile, link_id: uuid.UUID) -> None:
    """The worker or the household says that this is not true any more."""
    link = _mine(db, user, link_id)
    if link.status not in OPEN:
        raise ConflictError("This has already ended.", code="home_link_closed")
    _end(db, user, link, "worker" if user.role == Role.WORKER.value else "household")
    db.commit()


# --------------------------------------------------------------------------- closing (caller commits)
def _close(link: SocietyHomeWorker, status: HomeWorkerStatus, by: str) -> None:
    link.status = status.value
    link.closed_at = utcnow()
    link.closed_by = by


def _log(db: Session, actor: Profile, action: str, link: SocietyHomeWorker, who: dict[str, str]) -> None:
    audit.record(db, actor, action, "society_home_worker", link.id, organisation_id=_society_id(db, link), **who)


def _end(db: Session, actor: Profile, link: SocietyHomeWorker, by: str) -> None:
    who = names(db, link)
    was_true = link.status == HomeWorkerStatus.CONFIRMED.value
    _close(link, HomeWorkerStatus.ENDED, by)
    if was_true and by != "society":
        society_people.tell(db, _society_id(db, link), "society_work_ended", who, SOCIETY_PAGE)
    _log(db, actor, "work_ended", link, who)


def end_by_society(db: Session, admin: Profile, link: SocietyHomeWorker) -> None:
    _end(db, admin, link, "society")


def close_for_entry(db: Session, entry: OrganisationWorker, actor: Profile) -> None:
    """The worker is no longer on the society's list."""
    by = "worker" if actor.id == entry.worker_id else "society"
    for link in _for_entry(db, entry):
        if link.status in OPEN:
            _close(link, HomeWorkerStatus.ENDED, by)


def close_for_home(db: Session, home: SocietyHousehold, by: str) -> None:
    """The home no longer belongs to the society."""
    links = db.scalars(
        select(SocietyHomeWorker).where(SocietyHomeWorker.household_id == home.id, SocietyHomeWorker.status.in_(OPEN))
    )
    for link in links:
        _close(link, HomeWorkerStatus.ENDED, by)


def employment_ended(db: Session, actor: Profile, employment: Employment) -> None:
    """The work itself ended, so the society's note is not true any more."""
    links = db.scalars(
        select(SocietyHomeWorker)
        .join(SocietyHousehold, SocietyHousehold.id == SocietyHomeWorker.household_id)
        .join(OrganisationWorker, OrganisationWorker.id == SocietyHomeWorker.roster_id)
        .where(
            SocietyHousehold.employer_id == employment.employer_id,
            OrganisationWorker.worker_id == employment.worker_id,
            SocietyHomeWorker.status.in_(OPEN),
        )
    )
    for link in list(links):
        _end(db, actor, link, "worker" if actor.id == employment.worker_id else "household")
