"""Buildings and homes of a society (M9).

A home belongs to a society only when the household and the society agree. The
household can choose the society in its profile, or the society can ask with the
Household Code. The society sees names, the place and a number of workers. Never
an address, a phone number or anything about money.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import EmploymentStatus, SocietyHomeStatus
from app.core.errors import ConflictError, NotFoundError
from app.models import (
    EmployerProfile,
    Employment,
    Profile,
    Society,
    SocietyBuilding,
    SocietyHousehold,
)
from app.models.base import utcnow
from app.schemas.society import BuildingOut, HomeInvite, HomePlace, HouseholdSociety, SocietyHomeOut
from app.services import audit, society_links, society_people
from app.services.employment import lookup_household
from app.services.notifications import notify
from app.services.placement_events import household_label
from app.services.rate_limits import limit_action

SOCIETY_PAGE = "/society/households"
HOUSEHOLD_PAGE = "/employer/requests"
OPEN = (
    SocietyHomeStatus.WAITING_SOCIETY.value,
    SocietyHomeStatus.WAITING_HOUSEHOLD.value,
    SocietyHomeStatus.CONFIRMED.value,
)


# --------------------------------------------------------------------------- buildings
def buildings(db: Session, society: Society) -> list[SocietyBuilding]:
    return list(
        db.scalars(
            select(SocietyBuilding)
            .where(SocietyBuilding.society_id == society.id)
            .order_by(func.lower(SocietyBuilding.name))
        )
    )


def buildings_out(db: Session, society: Society) -> list[BuildingOut]:
    counts = dict(
        db.execute(
            select(SocietyHousehold.building_id, func.count())
            .where(
                SocietyHousehold.society_id == society.id,
                SocietyHousehold.status == SocietyHomeStatus.CONFIRMED.value,
            )
            .group_by(SocietyHousehold.building_id)
        ).all()
    )
    return [BuildingOut(id=b.id, name=b.name, homes=counts.get(b.id, 0)) for b in buildings(db, society)]


def get_building(db: Session, society: Society, building_id: uuid.UUID) -> SocietyBuilding:
    building = db.get(SocietyBuilding, building_id)
    if building is None or building.society_id != society.id:
        raise NotFoundError("This building was not found.", code="building_not_found")
    return building


def _save_building(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("There is already a building with this name.", code="building_exists") from exc


def add_building(db: Session, admin: Profile, society: Society, name: str) -> None:
    building = SocietyBuilding(id=uuid.uuid4(), society_id=society.id, name=name)
    db.add(building)
    _save_building(db)
    _log(db, admin, society, "building_added", building.id, building=name)
    db.commit()


def rename_building(db: Session, admin: Profile, society: Society, building_id: uuid.UUID, name: str) -> None:
    building = get_building(db, society, building_id)
    if building.name != name:
        building.name = name
        _save_building(db)
        _log(db, admin, society, "building_renamed", building.id, building=name)
        db.commit()


def remove_building(db: Session, admin: Profile, society: Society, building_id: uuid.UUID) -> None:
    """Only a building that was never used: the history of homes refers to it."""
    building = get_building(db, society, building_id)
    if db.scalar(select(func.count()).where(SocietyHousehold.building_id == building.id)):
        raise ConflictError("Homes belong to this building, so it cannot be removed.", code="building_in_use")
    _log(db, admin, society, "building_removed", building.id, building=building.name)
    db.delete(building)
    db.commit()


def _log(db: Session, actor: Profile, society: Society, action: str, entity: uuid.UUID, **details: str) -> None:
    kind = "society_building" if "building" in details else "society_household"
    audit.record(db, actor, action, kind, entity, organisation_id=society.id, **details)


# --------------------------------------------------------------------------- homes: the society's side
def homes(db: Session, society: Society) -> list[SocietyHousehold]:
    return list(
        db.scalars(
            select(SocietyHousehold)
            .where(SocietyHousehold.society_id == society.id)
            .order_by(SocietyHousehold.created_at.desc(), SocietyHousehold.id)
        )
    )


def active_workers(db: Session, society: Society) -> dict[uuid.UUID, int]:
    """Household -> how many people work there. Only for homes that belong to the society."""
    rows = db.execute(
        select(Employment.employer_id, func.count())
        .join(SocietyHousehold, SocietyHousehold.employer_id == Employment.employer_id)
        .where(
            SocietyHousehold.society_id == society.id,
            SocietyHousehold.status == SocietyHomeStatus.CONFIRMED.value,
            Employment.status == EmploymentStatus.ACTIVE.value,
        )
        .group_by(Employment.employer_id)
    )
    return dict(rows.all())


def homes_out(db: Session, society: Society) -> list[SocietyHomeOut]:
    names = {building.id: building.name for building in buildings(db, society)}
    workers = active_workers(db, society)
    return [
        SocietyHomeOut(
            id=home.id,
            status=home.status,
            name=household_label(db, home.employer_id),
            contact=db.get(Profile, home.employer_id).full_name,
            building_id=home.building_id,
            building=names.get(home.building_id),
            unit=home.unit,
            asked_at=home.created_at,
            confirmed_at=home.confirmed_at,
            closed_at=home.closed_at,
            closed_by=home.closed_by,
            active_workers=(
                workers.get(home.employer_id, 0) if home.status == SocietyHomeStatus.CONFIRMED.value else None
            ),
        )
        for home in homes(db, society)
    ]


def get_home(db: Session, society: Society, home_id: uuid.UUID) -> SocietyHousehold:
    home = db.get(SocietyHousehold, home_id, with_for_update=True, populate_existing=True)
    if home is None or home.society_id != society.id:
        raise NotFoundError("This home was not found.", code="home_not_found")
    return home


def _set_place(db: Session, society: Society, home: SocietyHousehold, where: HomePlace) -> None:
    if where.building_id is not None:
        get_building(db, society, where.building_id)
    home.building_id = where.building_id
    home.unit = where.unit


def invite_home(db: Session, admin: Profile, society: Society, data: HomeInvite) -> None:
    """The society asks a household that shared its code. A household that asked first is confirmed."""
    profile, employer, _ = lookup_household(db, admin, data.code)
    home = _open_home(db, profile.id)
    if home is not None and home.society_id != society.id:
        raise ConflictError("This home cannot be added now. Please ask the household.", code="home_not_free")
    if home is not None and home.status != SocietyHomeStatus.WAITING_SOCIETY.value:
        raise ConflictError("This home is already on your list.", code="home_already_here")
    if home is not None:
        _set_place(db, society, home, data)
        _confirm(db, admin, society, home, employer)
    else:
        home = SocietyHousehold(
            id=uuid.uuid4(),
            society_id=society.id,
            employer_id=profile.id,
            status=SocietyHomeStatus.WAITING_HOUSEHOLD.value,
        )
        _set_place(db, society, home, data)
        _add(db, home)
        notify(db, profile.id, "society_home_invited", {"society": society.society_name}, HOUSEHOLD_PAGE)
        _log(db, admin, society, "home_invited", home.id, household=household_label(db, profile.id))
    db.commit()


def answer_home(
    db: Session, admin: Profile, society: Society, home_id: uuid.UUID, *, accept: bool, where: HomePlace
) -> None:
    home = get_home(db, society, home_id)
    if home.status != SocietyHomeStatus.WAITING_SOCIETY.value:
        raise ConflictError("You have already answered this.", code="already_answered")
    employer = db.get(EmployerProfile, home.employer_id)
    if accept:
        _set_place(db, society, home, where)
        _confirm(db, admin, society, home, employer)
    else:
        _close(db, home, SocietyHomeStatus.DECLINED, "society")
        employer.society_id = None
        notify(db, home.employer_id, "society_home_refused", {"society": society.society_name}, "/employer/profile")
        _log(db, admin, society, "home_declined", home.id, household=household_label(db, home.employer_id))
    db.commit()


def change_place(db: Session, society: Society, home_id: uuid.UUID, where: HomePlace) -> None:
    home = get_home(db, society, home_id)
    if home.status not in OPEN:
        raise ConflictError("This home is no longer on your list.", code="home_closed")
    _set_place(db, society, home, where)
    db.commit()


def remove_home(db: Session, admin: Profile, society: Society, home_id: uuid.UUID) -> None:
    home = get_home(db, society, home_id)
    if home.status not in OPEN:
        raise ConflictError("This home is no longer on your list.", code="home_closed")
    belonged = home.status == SocietyHomeStatus.CONFIRMED.value
    _close(db, home, SocietyHomeStatus.ENDED if belonged else SocietyHomeStatus.DECLINED, "society")
    db.get(EmployerProfile, home.employer_id).society_id = None
    if belonged:
        notify(db, home.employer_id, "society_home_removed", {"society": society.society_name}, "/employer/profile")
    _log(db, admin, society, "home_ended", home.id, household=household_label(db, home.employer_id))
    db.commit()


# --------------------------------------------------------------------------- homes: the household's side
def _open_home(db: Session, employer_id: uuid.UUID) -> SocietyHousehold | None:
    return db.scalar(
        select(SocietyHousehold)
        .where(SocietyHousehold.employer_id == employer_id, SocietyHousehold.status.in_(OPEN))
        .with_for_update()
    )


def _add(db: Session, home: SocietyHousehold) -> None:
    db.add(home)
    try:
        db.flush()
    except IntegrityError as exc:  # both sides asked in the same moment: the database lets one win
        db.rollback()
        raise ConflictError("Something changed in the meantime. Please try again.", code="home_not_free") from exc


def _confirm(db: Session, actor: Profile, society: Society, home: SocietyHousehold, employer: EmployerProfile) -> None:
    by_society = actor.id != home.employer_id
    home.status = SocietyHomeStatus.CONFIRMED.value
    home.confirmed_at = utcnow()
    employer.society_id = society.id
    household = household_label(db, home.employer_id)
    if by_society:
        notify(db, home.employer_id, "society_home_approved", {"society": society.society_name}, "/employer/profile")
    else:
        society_people.tell(db, society.id, "society_home_accepted", {"household": household}, SOCIETY_PAGE)
    _log(db, actor, society, "home_confirmed", home.id, household=household)


def _close(db: Session, home: SocietyHousehold, status: SocietyHomeStatus, by: str) -> None:
    home.status = status.value
    home.closed_at = utcnow()
    home.closed_by = by
    society_links.close_for_home(db, home, by)


def _leave(db: Session, household: Profile, home: SocietyHousehold) -> None:
    belonged = home.status == SocietyHomeStatus.CONFIRMED.value
    was_asked = home.status == SocietyHomeStatus.WAITING_HOUSEHOLD.value
    name = household_label(db, household.id)
    _close(db, home, SocietyHomeStatus.ENDED if belonged else SocietyHomeStatus.DECLINED, "household")
    if belonged or was_asked:  # a question the household took back itself needs no message
        code = "society_home_left" if belonged else "society_home_declined"
        society_people.tell(db, home.society_id, code, {"household": name}, SOCIETY_PAGE)
    action = "home_ended" if belonged else "home_declined"
    _log(db, household, db.get(Society, home.society_id), action, home.id, household=name)


def choose_society(
    db: Session, household: Profile, employer: EmployerProfile, society: Society | None, place: dict[str, str | None]
) -> None:
    """The household chose a society in its profile, or none. `place` holds the flat number if it was given.
    Adds to the caller's transaction."""
    if society is not None and society.id != employer.society_id:
        limit_action(db, "society_choice", household.id, tries=10, minutes=24 * 60)  # commits, so it comes first
    home = _open_home(db, household.id)
    if society is None:
        # Saving the profile without a society is no answer to a society that asked.
        if home is not None and home.status != SocietyHomeStatus.WAITING_HOUSEHOLD.value:
            _leave(db, household, home)
        employer.society_id = None
        return
    if home is not None and home.society_id != society.id:
        _leave(db, household, home)
        db.flush()  # a home has only one open society
        home = None
    employer.society_id = society.id
    if home is None:
        home = SocietyHousehold(
            id=uuid.uuid4(),
            society_id=society.id,
            employer_id=household.id,
            status=SocietyHomeStatus.WAITING_SOCIETY.value,
            **place,
        )
        _add(db, home)
        name = household_label(db, household.id)
        society_people.tell(db, society.id, "society_home_asked", {"household": name}, SOCIETY_PAGE)
        return
    for field, value in place.items():
        setattr(home, field, value)
    if home.status == SocietyHomeStatus.WAITING_HOUSEHOLD.value:
        _confirm(db, household, society, home, employer)


def leave_society(db: Session, household: Profile, employer: EmployerProfile) -> None:
    """The household closes the account. Adds to the caller's transaction."""
    home = _open_home(db, household.id)
    if home is not None:
        _leave(db, household, home)
    employer.society_id = None


def household_view(db: Session, household: Profile) -> HouseholdSociety:
    home = _open_home(db, household.id)
    society = db.get(Society, home.society_id) if home else None
    building = db.get(SocietyBuilding, home.building_id) if home and home.building_id else None
    return HouseholdSociety(
        society=society.society_name if society else None,
        status=home.status if home else None,
        place=society_links.place(home, building) if home else None,
        unit=home.unit if home else None,
        workers=society_links.for_household(db, household),
    )


def answer_society(db: Session, household: Profile, *, accept: bool) -> HouseholdSociety:
    """A society asked whether this home belongs to it."""
    home = _open_home(db, household.id)
    if home is None or home.status != SocietyHomeStatus.WAITING_HOUSEHOLD.value:
        raise ConflictError("You have already answered this.", code="already_answered")
    society = db.get(Society, home.society_id)
    if accept:
        _confirm(db, household, society, home, db.get(EmployerProfile, household.id))
    else:
        _leave(db, household, home)
    db.commit()
    return household_view(db, household)
