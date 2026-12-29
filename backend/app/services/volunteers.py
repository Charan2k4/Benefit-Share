"""Volunteers who help workers with papers and forms (M8): the volunteer's side.

* Somebody can join only as a volunteer, and households, workers, societies and
  agencies can volunteer with the account they have. The BenefitShare team
  speaks to them first: workers may show them important papers.
* A volunteer sees open requests that fit: the kind of help, the city and the
  time. Requests in the volunteer's own areas come first.
* No name, no number and none of the worker's own words are shown before the
  worker has said yes, and they disappear again when the help is over.
"""

import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import AccountStatus, HelpTime, MatchStatus, PaperHelpStatus, VolunteerStatus
from app.core.errors import ConflictError, NotFoundError
from app.models import PaperHelpRequest, Profile, VolunteerArea, VolunteerMatch, VolunteerProfile, VolunteerSkill
from app.models.base import utcnow
from app.schemas.help import Contact, OpenPaperHelp, VolunteerHome, VolunteerMatchOut, VolunteerOut, VolunteerSave
from app.services import audit, files
from app.services.notifications import notify
from app.services.places import same_area, same_city
from app.services.rate_limits import limit_action

WORKER_PAGE = "/worker/help/paper-help"
MOST_REQUESTS = 50
OLDER_MATCHES = 10
LIVE = (MatchStatus.OFFERED.value, MatchStatus.ACCEPTED.value)
_TIME_BITS = {time: 1 << position for position, time in enumerate(HelpTime)}


# --------------------------------------------------------------------------- matching
def times_mask(times: Iterable[HelpTime]) -> int:
    return sum(_TIME_BITS[time] for time in set(times))


def times_of(mask: int) -> list[HelpTime]:
    return [time for time, bit in _TIME_BITS.items() if mask & bit]


def fits(volunteer: VolunteerProfile, request: PaperHelpRequest) -> bool:
    """The kind of help, the city, and at least one common time."""
    return (
        request.worker_id != volunteer.user_id
        and any(skill.kind == request.kind for skill in volunteer.skills)
        and same_city(volunteer.city, request.city)
        and (request.times == 0 or bool(request.times & volunteer.times))
    )


def is_near(volunteer: VolunteerProfile, request: PaperHelpRequest) -> bool:
    return any(same_area(place.area, request.area) for place in volunteer.areas)


def volunteers_for(db: Session, request: PaperHelpRequest, most: int) -> list[VolunteerProfile]:
    """The volunteers who fit, those from the same area first."""
    possible = db.scalars(
        select(VolunteerProfile)
        .join(VolunteerSkill, VolunteerSkill.volunteer_id == VolunteerProfile.user_id)
        .join(Profile, Profile.id == VolunteerProfile.user_id)
        .where(
            VolunteerSkill.kind == request.kind,
            VolunteerProfile.status == VolunteerStatus.ACTIVE.value,
            Profile.account_status == AccountStatus.ACTIVE.value,
        )
        .order_by(VolunteerProfile.created_at)
    )
    fitting = [volunteer for volunteer in possible if fits(volunteer, request)]
    return sorted(fitting, key=lambda volunteer: not is_near(volunteer, request))[:most]


# --------------------------------------------------------------------------- shared with paper_help.py
def tell(db: Session, volunteer_id: uuid.UUID, code: str, params: dict | None = None) -> None:
    notify(db, volunteer_id, code, params, files.VOLUNTEER_PAGES[db.get(Profile, volunteer_id).role])


def finish(db: Session, match: VolunteerMatch, status: MatchStatus, reason: str | None = None) -> None:
    """The help is over: papers that were shared for it are closed again."""
    files.end_for_match(db, match.id)
    match.status = status.value
    match.closed_at = utcnow()
    match.close_reason = reason


def lock_request(db: Session, request_id: uuid.UUID) -> PaperHelpRequest | None:
    """Offers and answers for one request are handled one after the other."""
    return db.get(PaperHelpRequest, request_id, with_for_update=True, populate_existing=True)


def request_fields(request: PaperHelpRequest) -> dict:
    return {
        "kind": request.kind,
        "city": request.city,
        "area": request.area,
        "times": times_of(request.times),
    }


# --------------------------------------------------------------------------- the volunteer's own details
def _out(volunteer: VolunteerProfile) -> VolunteerOut:
    return VolunteerOut(
        status=volunteer.status,
        contact_phone=volunteer.contact_phone,
        city=volunteer.city,
        areas=sorted(place.area for place in volunteer.areas),
        skills=[skill.kind for skill in volunteer.skills],
        times=times_of(volunteer.times),
        about=volunteer.about,
        decision_reason=volunteer.decision_reason,
    )


def write_offer(db: Session, user: Profile, data: VolunteerSave) -> None:
    """Register, or change the details. Somebody who was rejected can ask again this way.
    Adds to the caller's transaction."""
    volunteer = db.get(VolunteerProfile, user.id)
    if volunteer is None:
        volunteer = VolunteerProfile(user_id=user.id, status=VolunteerStatus.PENDING.value)
        db.add(volunteer)
    elif volunteer.status == VolunteerStatus.REJECTED.value:
        volunteer.status = VolunteerStatus.PENDING.value
        volunteer.decided_at = volunteer.decision_reason = None
    volunteer.contact_phone = data.contact_phone
    volunteer.city = data.city
    volunteer.times = times_mask(data.times)
    volunteer.about = data.about
    volunteer.skills = [VolunteerSkill(kind=kind.value) for kind in data.skills]
    volunteer.areas = [VolunteerArea(area=area) for area in data.areas]


def save(db: Session, user: Profile, data: VolunteerSave) -> VolunteerHome:
    write_offer(db, user, data)
    db.commit()
    return home(db, user)


def _mine(db: Session, user: Profile, *allowed: VolunteerStatus) -> VolunteerProfile:
    volunteer = db.get(VolunteerProfile, user.id)
    if volunteer is None or volunteer.status not in {status.value for status in allowed}:
        raise ConflictError("Your offer to volunteer is not approved yet.", code="volunteer_not_active")
    return volunteer


def pause(db: Session, user: Profile, paused: bool) -> VolunteerHome:
    volunteer = _mine(db, user, VolunteerStatus.ACTIVE, VolunteerStatus.PAUSED)
    volunteer.status = (VolunteerStatus.PAUSED if paused else VolunteerStatus.ACTIVE).value
    db.commit()
    return home(db, user)


# --------------------------------------------------------------------------- requests and offers
def _matches(db: Session, user: Profile) -> list[VolunteerMatch]:
    return list(
        db.scalars(
            select(VolunteerMatch)
            .where(VolunteerMatch.volunteer_id == user.id)
            .order_by(VolunteerMatch.created_at.desc())
        )
    )


def _said_no(matches: Iterable[VolunteerMatch]) -> set[uuid.UUID]:
    """Requests where the worker did not want this volunteer. They are not offered again."""
    return {m.request_id for m in matches if m.status in (MatchStatus.DECLINED.value, MatchStatus.ENDED.value)}


def _open_requests(db: Session, volunteer: VolunteerProfile, matches: list[VolunteerMatch]) -> list[OpenPaperHelp]:
    hidden = _said_no(matches) | {match.request_id for match in matches if match.status in LIVE}
    requests = db.scalars(
        select(PaperHelpRequest)
        .join(Profile, Profile.id == PaperHelpRequest.worker_id)
        .where(
            PaperHelpRequest.status == PaperHelpStatus.OPEN.value,
            PaperHelpRequest.kind.in_([skill.kind for skill in volunteer.skills]),
            Profile.account_status == AccountStatus.ACTIVE.value,
        )
        .order_by(PaperHelpRequest.created_at.desc())
    )
    shown = [
        OpenPaperHelp(
            id=request.id, created_at=request.created_at, near=is_near(volunteer, request), **request_fields(request)
        )
        for request in requests
        if request.id not in hidden and fits(volunteer, request)
    ]
    return sorted(shown, key=lambda request: not request.near)[:MOST_REQUESTS]


def _match_out(db: Session, match: VolunteerMatch) -> VolunteerMatchOut:
    contact = None
    accepted = match.status == MatchStatus.ACCEPTED.value
    if accepted:
        worker = db.get(Profile, match.request.worker_id)
        contact = Contact(name=worker.full_name, phone=worker.phone)
    return VolunteerMatchOut(
        id=match.id,
        status=match.status,
        message=match.message,
        worker=contact,
        details=match.request.details if accepted else None,
        files=files.shared(db, match_id=match.id) if accepted else [],
        created_at=match.created_at,
        **request_fields(match.request),
    )


def home(db: Session, user: Profile) -> VolunteerHome:
    volunteer = db.get(VolunteerProfile, user.id)
    if volunteer is None:
        return VolunteerHome(profile=None, open_requests=[], matches=[])
    matches = _matches(db, user)
    live = [match for match in matches if match.status in LIVE]
    over = [match for match in matches if match.status not in LIVE][:OLDER_MATCHES]
    active = volunteer.status == VolunteerStatus.ACTIVE.value
    return VolunteerHome(
        profile=_out(volunteer),
        open_requests=_open_requests(db, volunteer, matches) if active else [],
        matches=[_match_out(db, match) for match in [*live, *over]],
    )


def offer(db: Session, user: Profile, request_id: uuid.UUID, message: str | None) -> VolunteerHome:
    limit_action(db, "volunteer_offer", user.id, tries=30, minutes=24 * 60)
    volunteer = _mine(db, user, VolunteerStatus.ACTIVE)
    request = lock_request(db, request_id)
    if request is None or not fits(volunteer, request) or request.id in _said_no(_matches(db, user)):
        raise NotFoundError("This request was not found.", code="help_request_not_found")
    if not any(match.volunteer_id == user.id and match.status in LIVE for match in request.matches):
        if request.status != PaperHelpStatus.OPEN.value:
            raise ConflictError("Somebody else is helping already. Thank you!", code="help_already_found")
        request.matches.append(VolunteerMatch(volunteer_id=user.id, message=message))
        notify(db, request.worker_id, "volunteer_offered", {"volunteer_name": user.full_name}, WORKER_PAGE)
    db.commit()
    return home(db, user)


def withdraw(db: Session, user: Profile, match_id: uuid.UUID) -> VolunteerHome:
    """The volunteer cannot help after all. The worker's request is open again."""
    match = db.get(VolunteerMatch, match_id)
    if match is None or match.volunteer_id != user.id:
        raise NotFoundError("This request was not found.", code="help_request_not_found")
    request = lock_request(db, match.request_id)
    if match.status in LIVE:
        _leave(db, request, match, MatchStatus.WITHDRAWN)
        db.commit()
    return home(db, user)


def _leave(
    db: Session, request: PaperHelpRequest, match: VolunteerMatch, status: MatchStatus, reason: str | None = None
) -> None:
    if match.status == MatchStatus.ACCEPTED.value:
        request.status = PaperHelpStatus.OPEN.value
    finish(db, match, status, reason)
    name = db.get(Profile, match.volunteer_id).full_name
    notify(db, request.worker_id, "volunteer_left", {"volunteer_name": name}, WORKER_PAGE)


def leave_all(db: Session, user_id: uuid.UUID, reason: str | None = None) -> None:
    """Ends every offer and every running help of this volunteer. Adds to the caller's transaction."""
    for match in db.scalars(
        select(VolunteerMatch).where(VolunteerMatch.volunteer_id == user_id, VolunteerMatch.status.in_(LIVE))
    ):
        _leave(db, match.request, match, MatchStatus.WITHDRAWN, reason)


# --------------------------------------------------------------------------- the BenefitShare team
def everybody(db: Session) -> list[tuple[VolunteerProfile, Profile]]:
    """Waiting ones first."""
    rows = db.execute(
        select(VolunteerProfile, Profile)
        .join(Profile, Profile.id == VolunteerProfile.user_id)
        .order_by(VolunteerProfile.created_at)
    ).all()
    return sorted(((v, p) for v, p in rows), key=lambda row: row[0].status != VolunteerStatus.PENDING.value)


def ended_by_workers(db: Session, volunteer: VolunteerProfile) -> list[str]:
    """Why workers stopped working with this volunteer, newest first."""
    ended = db.scalars(
        select(VolunteerMatch)
        .where(VolunteerMatch.volunteer_id == volunteer.user_id, VolunteerMatch.status == MatchStatus.ENDED.value)
        .order_by(VolunteerMatch.closed_at.desc())
    )
    return [match.close_reason or "no reason given" for match in ended]


def decide(
    db: Session,
    user_id: uuid.UUID,
    status: VolunteerStatus,
    reason: str | None = None,
    *,
    operator: Profile | None = None,
) -> Profile:
    """Approve or reject somebody who is waiting, or stop a volunteer.
    `operator` is None on the command line."""
    volunteer = db.get(VolunteerProfile, user_id)
    waiting = volunteer is not None and volunteer.status == VolunteerStatus.PENDING.value
    stopping = status is VolunteerStatus.STOPPED
    if volunteer is None or (not waiting and not stopping) or volunteer.status == VolunteerStatus.STOPPED.value:
        raise NotFoundError("This volunteer is not waiting for an answer.", code="volunteer_not_waiting")
    volunteer.status = status.value
    volunteer.decided_at = utcnow()
    volunteer.decision_reason = reason
    if stopping:
        leave_all(db, user_id, reason)
    tell(db, user_id, f"volunteer_{'approved' if status is VolunteerStatus.ACTIVE else status.value}")
    profile = db.get(Profile, user_id)
    audit.record(db, operator, f"volunteer_{status.value}", "volunteer", user_id, volunteer=profile.full_name)
    db.commit()
    return profile
