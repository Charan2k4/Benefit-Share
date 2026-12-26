"""Help with papers and forms (M8): the worker's side. See volunteers.py for the other one.

The worker decides everything: which volunteer may help, and when it is over.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.constants import AccountStatus, MatchStatus, PaperHelpStatus, VolunteerStatus
from app.core.errors import ConflictError, NotFoundError
from app.models import PaperHelpRequest, Profile, VolunteerMatch, VolunteerProfile
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.help import Offer, PaperHelpCreate, PaperHelpHome, PaperHelpOut
from app.services.profiles import get_worker_details
from app.services.rate_limits import limit_action
from app.services.volunteers import finish, lock_request, request_fields, tell, times_mask, times_of, volunteers_for

MAX_OPEN_REQUESTS = 3
MOST_VOLUNTEERS = 20  # told about one request
_OPEN = (PaperHelpStatus.OPEN.value, PaperHelpStatus.MATCHED.value)


def _available(volunteer: VolunteerProfile, person: Profile) -> bool:
    return (
        volunteer.status in (VolunteerStatus.ACTIVE.value, VolunteerStatus.PAUSED.value)
        and person.account_status == AccountStatus.ACTIVE.value
    )


# --------------------------------------------------------------------------- what the worker sees
def _offers(db: Session, request: PaperHelpRequest) -> list[Offer]:
    """Volunteers who wait for an answer, or the one who helps (or helped)."""
    offers = []
    for match in request.matches:
        volunteer, person = db.get(VolunteerProfile, match.volunteer_id), db.get(Profile, match.volunteer_id)
        waiting = match.status == MatchStatus.OFFERED.value and _available(volunteer, person)
        if waiting or match.status in (MatchStatus.ACCEPTED.value, MatchStatus.DONE.value):
            offers.append(
                Offer(
                    id=match.id,
                    status=match.status,
                    name=person.full_name,
                    about=volunteer.about,
                    city=volunteer.city,
                    areas=sorted(place.area for place in volunteer.areas),
                    times=times_of(volunteer.times),
                    message=match.message,
                    phone=volunteer.contact_phone if match.status == MatchStatus.ACCEPTED.value else None,
                )
            )
    return offers


def _requests(db: Session, worker: Profile) -> list[PaperHelpRequest]:
    return list(
        db.scalars(
            select(PaperHelpRequest)
            .where(PaperHelpRequest.worker_id == worker.id)
            .order_by(PaperHelpRequest.created_at.desc())
        )
    )


def _place(db: Session, worker: Profile, requests: list[PaperHelpRequest]) -> tuple[str | None, str | None]:
    """City and area for the form: from the last request, the profile, or a household's society."""
    if requests:
        return requests[0].city, requests[0].area
    parts = [part.strip() for part in (get_worker_details(db, worker).general_location or "").split(",")]
    if len(parts) > 1:
        return parts[-1] or None, parts[0] or None
    repo = EmploymentRepository(db)
    for job in repo.employments_for_worker(worker.id):
        society = repo.employer_party(job.employer_id)[2]
        if society is not None:
            return society.city, parts[0] or None
    return None, parts[0] or None


def home(db: Session, worker: Profile) -> PaperHelpHome:
    requests = _requests(db, worker)
    city, area = _place(db, worker, requests)
    return PaperHelpHome(
        requests=[
            PaperHelpOut(
                id=request.id,
                status=request.status,
                details=request.details,
                created_at=request.created_at,
                closed_at=request.closed_at,
                offers=_offers(db, request),
                **request_fields(request),
            )
            for request in sorted(requests, key=lambda request: request.status not in _OPEN)
        ],
        suggested_city=city,
        suggested_area=area,
    )


def count_offers(db: Session, worker: Profile) -> int:
    """Volunteers who wait for the worker's answer."""
    offers = [offer for request in _requests(db, worker) for offer in _offers(db, request)]
    return sum(offer.status == MatchStatus.OFFERED.value for offer in offers)


# --------------------------------------------------------------------------- asking
def create(db: Session, worker: Profile, data: PaperHelpCreate) -> PaperHelpHome:
    limit_action(db, "paper_help_request", worker.id, tries=10, minutes=24 * 60)
    open_requests = db.scalar(
        select(func.count())
        .select_from(PaperHelpRequest)
        .where(PaperHelpRequest.worker_id == worker.id, PaperHelpRequest.status.in_(_OPEN))
    )
    if open_requests >= MAX_OPEN_REQUESTS:
        raise ConflictError("You have three open requests already. Close one first.", code="too_many_help_requests")
    request = PaperHelpRequest(
        worker_id=worker.id,
        kind=data.kind.value,
        details=data.details,
        city=data.city,
        area=data.area,
        times=times_mask(data.times),
    )
    db.add(request)
    db.flush()
    for volunteer in volunteers_for(db, request, MOST_VOLUNTEERS):
        tell(db, volunteer.user_id, "paper_help_wanted", {"city": request.city})
    db.commit()
    return home(db, worker)


# --------------------------------------------------------------------------- answering volunteers
def _my_match(db: Session, worker: Profile, match_id: uuid.UUID) -> tuple[VolunteerMatch, PaperHelpRequest]:
    match = db.get(VolunteerMatch, match_id)
    request = lock_request(db, match.request_id) if match else None
    if request is None or request.worker_id != worker.id:
        raise NotFoundError("This request was not found.", code="help_request_not_found")
    return match, request


def _turn_down(db: Session, match: VolunteerMatch) -> None:
    finish(db, match, MatchStatus.DECLINED)
    tell(db, match.volunteer_id, "volunteer_not_needed")


def accept(db: Session, worker: Profile, match_id: uuid.UUID) -> PaperHelpHome:
    """From now on both see each other's name and number."""
    match, request = _my_match(db, worker, match_id)
    if match.status == MatchStatus.ACCEPTED.value:
        return home(db, worker)
    if match.status != MatchStatus.OFFERED.value or request.status != PaperHelpStatus.OPEN.value:
        raise ConflictError("This offer is no longer open.", code="offer_not_open")
    if not _available(db.get(VolunteerProfile, match.volunteer_id), db.get(Profile, match.volunteer_id)):
        raise ConflictError("This offer is no longer open.", code="offer_not_open")
    match.status = MatchStatus.ACCEPTED.value
    match.accepted_at = utcnow()
    request.status = PaperHelpStatus.MATCHED.value
    tell(db, match.volunteer_id, "volunteer_accepted", {"worker_name": worker.full_name})
    for other in request.matches:
        if other.id != match.id and other.status == MatchStatus.OFFERED.value:
            _turn_down(db, other)
    db.commit()
    return home(db, worker)


def decline(db: Session, worker: Profile, match_id: uuid.UUID) -> PaperHelpHome:
    match, _ = _my_match(db, worker, match_id)
    if match.status == MatchStatus.OFFERED.value:
        _turn_down(db, match)
        db.commit()
    return home(db, worker)


def _end(db: Session, worker: Profile, match: VolunteerMatch, reason: str | None) -> None:
    finish(db, match, MatchStatus.ENDED, reason)
    tell(db, match.volunteer_id, "paper_help_ended", {"worker_name": worker.full_name})


def end(db: Session, worker: Profile, match_id: uuid.UUID, reason: str | None) -> PaperHelpHome:
    """The worker does not want this volunteer's help any more. Somebody else can offer again."""
    match, request = _my_match(db, worker, match_id)
    if match.status == MatchStatus.ACCEPTED.value:
        _end(db, worker, match, reason)
        request.status = PaperHelpStatus.OPEN.value
        db.commit()
    return home(db, worker)


def close(db: Session, worker: Profile, request_id: uuid.UUID, *, done: bool) -> PaperHelpHome:
    """`done`: the volunteer helped. Otherwise the worker does not need help any more."""
    request = lock_request(db, request_id)
    if request is None or request.worker_id != worker.id:
        raise NotFoundError("This request was not found.", code="help_request_not_found")
    if request.status not in _OPEN:
        return home(db, worker)
    if done and request.status != PaperHelpStatus.MATCHED.value:
        raise ConflictError("Nobody has helped with this request yet.", code="nobody_helped_yet")
    _close(db, worker, request, done=done)
    db.commit()
    return home(db, worker)


def close_all(db: Session, worker: Profile) -> None:
    """The worker closes the account. Adds to the caller's transaction."""
    for request in _requests(db, worker):
        if request.status in _OPEN:
            _close(db, worker, request, done=False)


def _close(db: Session, worker: Profile, request: PaperHelpRequest, *, done: bool) -> None:
    for match in request.matches:
        if match.status == MatchStatus.OFFERED.value:
            _turn_down(db, match)
        elif match.status == MatchStatus.ACCEPTED.value and done:
            finish(db, match, MatchStatus.DONE)
            tell(db, match.volunteer_id, "paper_help_done", {"worker_name": worker.full_name})
        elif match.status == MatchStatus.ACCEPTED.value:
            _end(db, worker, match, None)
    request.status = (PaperHelpStatus.DONE if done else PaperHelpStatus.CANCELLED).value
    request.closed_at = utcnow()
