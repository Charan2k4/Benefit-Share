"""Help with money (M8): a worker asks chosen households, they promise and give.

* A draft is seen by nobody but the worker. Only the households the worker
  picked see a shared request, and only as long as they work together. A
  household keeps seeing what it promised or gave itself.
* A promise is voluntary. It can be taken back at any time and is never a debt.
* Money given is recorded like a salary payment: once, never edited, cancelled
  with a reason, and the worker can say that it is not correct. It counts as
  received only after the worker confirmed it. It is no part of the salary, and
  no salary is ever reduced because of it, also not for a loan.
* A household does not learn who else was asked. It sees how much is still
  needed. Societies and agencies have no access at all.
"""

import uuid
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.constants import AssistanceKind, EmploymentStatus, WorkerResponse
from app.core.dates import business_today
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import (
    AssistanceContribution,
    AssistancePledge,
    AssistanceRecipient,
    AssistanceRequest,
    Employment,
    Profile,
)
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.help import (
    AskedHousehold,
    AssistanceCreate,
    AssistanceDetails,
    AssistanceOut,
    ContributionCreate,
    ContributionOut,
    PledgeCreate,
    SharedAssistance,
)
from app.schemas.salary import RecordReply, VoidRequest, WorkerResponseRequest
from app.services import files
from app.services.notifications import notify
from app.services.placement_events import household_label
from app.services.rate_limits import limit_action
from app.services.records import require_recent, save_once
from app.services.salary_calc import ZERO, money, received_by_worker

MAX_OPEN_REQUESTS = 3
MAX_DRAFTS = 5
WORKER_PAGE = "/worker/help/money-help"
EMPLOYER_PAGE = "/employer/requests"


# --------------------------------------------------------------------------- arithmetic
def _value(contribution: AssistanceContribution) -> Decimal:
    """What counts: the recorded amount, unless the worker says that something else arrived."""
    if contribution.voided_at is not None:
        return ZERO
    if contribution.worker_status == WorkerResponse.DISPUTED.value:
        return received_by_worker(contribution)
    return money(contribution.amount)


def _sum(contributions: list[AssistanceContribution]) -> Decimal:
    return sum((_value(c) for c in contributions), ZERO)


def _confirmed(part: AssistanceRecipient) -> Decimal:
    return sum((received_by_worker(c) for c in part.contributions), ZERO)


def _open_pledge(part: AssistanceRecipient) -> AssistancePledge | None:
    return next((pledge for pledge in part.pledges if pledge.closed_at is None), None)


def _promised(part: AssistanceRecipient) -> Decimal:
    """What is left of the promise after the money already given for it."""
    pledge = _open_pledge(part)
    if pledge is None or pledge.amount is None:
        return ZERO
    return max(money(pledge.amount) - _sum([c for c in part.contributions if c.pledge_id == pledge.id]), ZERO)


def _offers(part: AssistanceRecipient) -> bool:
    """There is a promise that is not kept yet, in money or in words."""
    pledge = _open_pledge(part)
    return pledge is not None and (pledge.amount is None or _promised(part) > ZERO)


def _still_needed(request: AssistanceRequest) -> Decimal | None:
    if request.amount is None:
        return None
    covered = sum((_sum(part.contributions) + _promised(part) for part in request.recipients), ZERO)
    return max(money(request.amount) - covered, ZERO)


def _state(request: AssistanceRequest) -> str:
    """draft, shared, offered, partly, received or closed. Received means: the worker confirmed it."""
    if request.status != "open":
        return request.status
    confirmed = sum((_confirmed(part) for part in request.recipients), ZERO)
    if confirmed > ZERO:
        return "received" if request.amount is not None and confirmed >= money(request.amount) else "partly"
    answered = any(_offers(part) or _sum(part.contributions) > ZERO for part in request.recipients)
    return "offered" if answered else "shared"


# --------------------------------------------------------------------------- what each side sees
def _is_open(part: AssistanceRecipient) -> bool:
    return part.request.status == "open" and part.removed_at is None


def _visible(part: AssistanceRecipient) -> bool:
    return _is_open(part) or bool(part.pledges or part.contributions)


def _contribution_out(contribution: AssistanceContribution) -> ContributionOut:
    return ContributionOut.model_validate(contribution)


def _part(db: Session, part: AssistanceRecipient) -> dict:
    pledge = _open_pledge(part)
    return {
        "id": part.id,
        "declined": part.declined_at is not None,
        "offered": _offers(part),
        "promised": _promised(part),
        "promise_note": pledge.note if pledge else None,
        "given": _sum(part.contributions),
        "received": _confirmed(part),
        "contributions": [_contribution_out(c) for c in part.contributions],
        "files": files.shared(db, recipient_id=part.id),
    }


def _for_worker(db: Session, request: AssistanceRequest) -> AssistanceOut:
    households = [
        AskedHousehold(
            employer_id=part.employer_id,
            name=household_label(db, part.employer_id),
            removed=part.removed_at is not None,
            **_part(db, part),
        )
        for part in request.recipients
    ]
    return AssistanceOut(
        id=request.id,
        state=_state(request),
        kind=request.kind,
        purpose=request.purpose,
        amount=money(request.amount) if request.amount is not None else None,
        repay_plan=request.repay_plan,
        message=request.message,
        needed_by=request.needed_by,
        open=request.status == "open",
        created_at=request.created_at,
        shared_at=request.shared_at,
        closed_at=request.closed_at,
        given=sum((_sum(part.contributions) for part in request.recipients), ZERO),
        received=sum((_confirmed(part) for part in request.recipients), ZERO),
        promised=sum((_promised(part) for part in request.recipients), ZERO),
        still_needed=_still_needed(request),
        households=sorted(households, key=lambda household: household.name.casefold()),
        draft_homes=[uuid.UUID(job) for job in request.draft_homes] if request.status == "draft" else [],
    )


def _for_household(db: Session, part: AssistanceRecipient) -> SharedAssistance:
    request, is_open = part.request, _is_open(part)
    return SharedAssistance(
        worker_name=db.get(Profile, request.worker_id).full_name,
        kind=request.kind,
        purpose=request.purpose,
        amount=money(request.amount) if request.amount is not None else None,
        repay_plan=request.repay_plan,
        message=request.message if is_open else None,
        needed_by=request.needed_by,
        open=is_open,
        created_at=request.created_at,
        still_needed=_still_needed(request) if is_open or request.amount is None else ZERO,
        **_part(db, part),
    )


def for_worker(db: Session, worker: Profile) -> list[AssistanceOut]:
    requests = db.scalars(
        select(AssistanceRequest)
        .where(AssistanceRequest.worker_id == worker.id)
        .order_by(AssistanceRequest.created_at.desc())
    )
    order = {"draft": 0, "open": 1, "closed": 2}
    return [_for_worker(db, request) for request in sorted(requests, key=lambda item: order[item.status])]


def for_household(db: Session, employer: Profile) -> list[SharedAssistance]:
    parts = db.scalars(
        select(AssistanceRecipient)
        .where(AssistanceRecipient.employer_id == employer.id)
        .order_by(AssistanceRecipient.created_at.desc())
    )
    shown = [_for_household(db, part) for part in parts if _visible(part)]
    return sorted(shown, key=lambda shared: not shared.open)


def received(db: Session, worker_id: uuid.UUID) -> list[AssistanceContribution]:
    """Everything households say they gave this worker, for the worker's own money plan."""
    return list(
        db.scalars(
            select(AssistanceContribution)
            .join(AssistanceRecipient, AssistanceRecipient.id == AssistanceContribution.recipient_id)
            .join(AssistanceRequest, AssistanceRequest.id == AssistanceRecipient.request_id)
            .where(AssistanceRequest.worker_id == worker_id, AssistanceContribution.voided_at.is_(None))
        )
    )


def count_unchecked(db: Session, worker: Profile) -> int:
    """Money the worker has not confirmed yet."""
    return sum(gift.worker_status == WorkerResponse.PENDING.value for gift in received(db, worker.id))


# --------------------------------------------------------------------------- the worker
def _households_of(db: Session, worker: Profile, employment_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    """Employer ids for the worker's current jobs. A former or unknown household cannot be asked."""
    active = {
        job.id: job.employer_id
        for job in EmploymentRepository(db).employments_for_worker(worker.id)
        if job.status == EmploymentStatus.ACTIVE.value
    }
    if any(job not in active for job in employment_ids):
        raise NotFoundError("You do not work for this household now.", code="employment_not_found")
    return list(dict.fromkeys(active[job] for job in employment_ids))


def _ask(db: Session, worker: Profile, employer_id: uuid.UUID) -> None:
    """No amount and no reason: those stay on the page itself."""
    notify(db, employer_id, "assistance_asked", {"worker_name": worker.full_name}, EMPLOYER_PAGE)


def _lock(db: Session, request_id: uuid.UUID) -> AssistanceRequest:
    """Two promises at the same moment are checked one after the other."""
    return db.get(AssistanceRequest, request_id, with_for_update=True, populate_existing=True)


def _my_request(db: Session, worker: Profile, request_id: uuid.UUID) -> AssistanceRequest:
    request = _lock(db, request_id)
    if request is None or request.worker_id != worker.id:
        raise NotFoundError("This request was not found.", code="help_request_not_found")
    if request.status != "open":
        raise ConflictError("This request is closed.", code="help_request_closed")
    return request


def _count(db: Session, worker: Profile, status: str) -> int:
    return db.scalar(
        select(func.count())
        .select_from(AssistanceRequest)
        .where(AssistanceRequest.worker_id == worker.id, AssistanceRequest.status == status)
    )


def _write(request: AssistanceRequest, data: AssistanceDetails) -> None:
    request.kind, request.purpose = data.kind.value, data.purpose.value
    request.amount, request.repay_plan = data.amount, data.repay_plan
    request.message, request.needed_by = data.message, data.needed_by
    request.draft_homes = [str(job) for job in data.employment_ids]


def _send(db: Session, worker: Profile, request: AssistanceRequest) -> None:
    """From now on the chosen households see it."""
    if request.needed_by is not None and request.needed_by < business_today():
        raise ValidationFailedError("Choose today or a later day.", code="day_is_over")
    if request.amount is None and request.kind != AssistanceKind.OTHER.value:
        raise ValidationFailedError("Please enter the amount you need.", code="amount_needed")
    if request.amount is None and request.message is None:
        raise ValidationFailedError("Please write what you need.", code="help_text_needed")
    if not request.draft_homes:
        raise ValidationFailedError("Choose who should see your request.", code="nobody_chosen")
    if _count(db, worker, "open") >= MAX_OPEN_REQUESTS:
        raise ConflictError("You have three open requests already. Close one first.", code="too_many_help_requests")
    for employer_id in _households_of(db, worker, [uuid.UUID(job) for job in request.draft_homes]):
        request.recipients.append(AssistanceRecipient(employer_id=employer_id))
        _ask(db, worker, employer_id)
    request.status, request.shared_at, request.draft_homes = "open", utcnow(), []


def create(db: Session, worker: Profile, data: AssistanceCreate) -> AssistanceOut:
    """Ask the chosen households, or only save a draft."""
    existing = select(AssistanceRequest).where(
        AssistanceRequest.worker_id == worker.id, AssistanceRequest.client_reference == data.client_reference
    )
    if (first := db.scalar(existing)) is not None:
        return _for_worker(db, first)
    limit_action(db, "assistance_request", worker.id, tries=20, minutes=24 * 60)
    request = AssistanceRequest(worker_id=worker.id, client_reference=data.client_reference, status="draft")
    _write(request, data)
    if not data.draft:
        _send(db, worker, request)
    elif _count(db, worker, "draft") >= MAX_DRAFTS:
        raise ConflictError("You have five drafts already. Remove one first.", code="too_many_drafts")
    return _for_worker(db, save_once(db, request, existing))


def _my_draft(db: Session, worker: Profile, request_id: uuid.UUID) -> AssistanceRequest:
    request = _lock(db, request_id)
    if request is None or request.worker_id != worker.id:
        raise NotFoundError("This request was not found.", code="help_request_not_found")
    if request.status != "draft":
        raise ConflictError("This request has been shared already.", code="help_request_shared")
    return request


def change_draft(db: Session, worker: Profile, request_id: uuid.UUID, data: AssistanceDetails) -> AssistanceOut:
    request = _my_draft(db, worker, request_id)
    _write(request, data)
    db.commit()
    return _for_worker(db, request)


def send_draft(db: Session, worker: Profile, request_id: uuid.UUID) -> AssistanceOut:
    """Share a draft exactly as it was saved."""
    request = _lock(db, request_id)
    if request is not None and request.worker_id == worker.id and request.status == "open":
        return _for_worker(db, request)  # a second tap on a slow phone
    request = _my_draft(db, worker, request_id)
    _send(db, worker, request)
    db.commit()
    return _for_worker(db, request)


def delete_draft(db: Session, worker: Profile, request_id: uuid.UUID) -> None:
    """Nobody else has ever seen it, so nothing has to be kept."""
    db.delete(_my_draft(db, worker, request_id))
    db.commit()


def share(db: Session, worker: Profile, request_id: uuid.UUID, employment_id: uuid.UUID) -> AssistanceOut:
    """Ask one more household (or one that was taken off the list before)."""
    request = _my_request(db, worker, request_id)
    [employer_id] = _households_of(db, worker, [employment_id])
    part = next((part for part in request.recipients if part.employer_id == employer_id), None)
    if part is None or part.removed_at is not None:
        if part is None:
            request.recipients.append(AssistanceRecipient(employer_id=employer_id))
        else:
            part.removed_at = part.declined_at = None
        _ask(db, worker, employer_id)
        db.commit()
    return _for_worker(db, request)


def _close_pledge(part: AssistanceRecipient) -> bool:
    """True if something was still promised."""
    had = _offers(part)
    pledge = _open_pledge(part)
    if pledge is not None:
        pledge.closed_at = utcnow()
    return had


def _stop_asking(db: Session, worker: Profile, part: AssistanceRecipient) -> None:
    """Only a household that still wants to give something needs to know. Shared papers are closed again."""
    files.end_for_recipient(db, part.id)
    if _close_pledge(part):
        notify(db, part.employer_id, "assistance_closed", {"worker_name": worker.full_name}, EMPLOYER_PAGE)


def remove(db: Session, worker: Profile, request_id: uuid.UUID, part_id: uuid.UUID) -> AssistanceOut:
    """The worker does not want this household to see the request any more."""
    request = _my_request(db, worker, request_id)
    part = next((part for part in request.recipients if part.id == part_id), None)
    if part is None:
        raise NotFoundError("This request was not found.", code="help_request_not_found")
    if part.removed_at is None:
        _stop_asking(db, worker, part)
        part.removed_at = utcnow()
        db.commit()
    return _for_worker(db, request)


def close(db: Session, worker: Profile, request_id: uuid.UUID) -> AssistanceOut:
    """The worker has what is needed, or does not need it any more."""
    request = _my_request(db, worker, request_id)
    for part in request.recipients:
        if part.removed_at is None:
            _stop_asking(db, worker, part)
    request.status = "closed"
    request.closed_at = utcnow()
    db.commit()
    return _for_worker(db, request)


def respond(
    db: Session, worker: Profile, contribution_id: uuid.UUID, data: WorkerResponseRequest
) -> AssistanceContribution:
    contribution = db.get(AssistanceContribution, contribution_id)
    part = db.get(AssistanceRecipient, contribution.recipient_id) if contribution else None
    if part is None or part.request.worker_id != worker.id:
        raise NotFoundError("Record not found.", code="record_not_found")
    if contribution.voided_at is not None:
        raise ConflictError("This record was voided by the employer.", code="already_voided")
    if data.received_amount is not None and data.received_amount == money(contribution.amount):
        raise ValidationFailedError(
            "This is the recorded amount. If it is right, confirm the record.", code="same_amount"
        )
    contribution.worker_status = data.response
    contribution.worker_note = data.note
    contribution.worker_amount = data.received_amount
    contribution.worker_responded_at = utcnow()
    contribution.employer_reply = contribution.employer_replied_at = None
    if data.response == WorkerResponse.DISPUTED.value:
        params = {"worker_name": worker.full_name, "amount": str(money(contribution.amount))}
        notify(db, part.employer_id, "record_disputed", params, EMPLOYER_PAGE)
    db.commit()
    db.refresh(contribution)
    return contribution


def employment_ended(db: Session, employment: Employment) -> None:
    """A former household does not see open requests any more. Part of the caller's transaction."""
    parts = db.scalars(
        select(AssistanceRecipient)
        .join(AssistanceRequest, AssistanceRequest.id == AssistanceRecipient.request_id)
        .where(
            AssistanceRequest.worker_id == employment.worker_id,
            AssistanceRequest.status == "open",
            AssistanceRecipient.employer_id == employment.employer_id,
            AssistanceRecipient.removed_at.is_(None),
        )
    )
    for part in parts:
        _close_pledge(part)
        files.end_for_recipient(db, part.id)
        part.removed_at = utcnow()


# --------------------------------------------------------------------------- the household
def _my_part(db: Session, employer: Profile, part_id: uuid.UUID) -> AssistanceRecipient:
    """The household's own part of a request, with the request locked."""
    request_id = db.scalar(
        select(AssistanceRecipient.request_id).where(
            AssistanceRecipient.id == part_id, AssistanceRecipient.employer_id == employer.id
        )
    )
    if request_id is not None:
        part = next(part for part in _lock(db, request_id).recipients if part.id == part_id)
        if _visible(part):
            return part
    raise NotFoundError("This request was not found.", code="help_request_not_found")


def _require_open(part: AssistanceRecipient) -> None:
    if not _is_open(part):
        raise ConflictError("This request is closed.", code="help_request_closed")


def _tell_worker(db: Session, employer: Profile, part: AssistanceRecipient, code: str, amount=None) -> None:
    params = {"employer_name": employer.full_name}
    if amount is not None:
        params["amount"] = str(money(amount))
    notify(db, part.request.worker_id, code, params, WORKER_PAGE)


def pledge(db: Session, employer: Profile, part_id: uuid.UUID, data: PledgeCreate) -> SharedAssistance:
    """Promise an amount. A new promise takes the place of an older one."""
    part = _my_part(db, employer, part_id)
    _require_open(part)
    needed = _still_needed(part.request)
    if needed is None:
        if data.amount is not None or data.note is None:
            raise ValidationFailedError("Please write how you can help.", code="offer_text_needed")
    elif data.amount is None:
        raise ValidationFailedError("Please enter the amount you want to give.", code="amount_needed")
    elif data.amount > needed + _promised(part):
        raise ValidationFailedError(f"Only Rs. {needed + _promised(part)} is still needed.", code="more_than_needed")
    _close_pledge(part)
    db.flush()  # the old promise is closed before the new one opens: only one may be open
    part.pledges.append(AssistancePledge(amount=data.amount, note=data.note))
    part.declined_at = None
    _tell_worker(db, employer, part, "assistance_pledged")
    db.commit()
    return _for_household(db, part)


def decline(db: Session, employer: Profile, part_id: uuid.UUID) -> SharedAssistance:
    """The household cannot help, or takes its promise back. No reason is needed."""
    part = _my_part(db, employer, part_id)
    _require_open(part)
    had_promise = _close_pledge(part)
    if had_promise or part.declined_at is None:
        _tell_worker(db, employer, part, "assistance_promise_withdrawn" if had_promise else "assistance_declined")
        part.declined_at = utcnow()
        db.commit()
    return _for_household(db, part)


def give(db: Session, employer: Profile, part_id: uuid.UUID, data: ContributionCreate) -> SharedAssistance:
    """Write down money that was really given, also when the worker has closed the request in the meantime."""
    part = _my_part(db, employer, part_id)
    existing = select(AssistanceContribution).where(
        AssistanceContribution.recipient_id == part.id,
        AssistanceContribution.client_reference == data.client_reference,
    )
    if db.scalar(existing) is None:
        if part.request.kind == AssistanceKind.OTHER.value:
            raise ConflictError("The worker did not ask for money here.", code="help_is_not_money")
        require_recent(data.given_on)
        promise = _open_pledge(part) if _promised(part) > ZERO else None
        part.declined_at = None
        _tell_worker(db, employer, part, "assistance_received")
        contribution = AssistanceContribution(
            recipient_id=part.id,
            pledge_id=promise.id if promise else None,
            amount=data.amount,
            given_on=data.given_on,
            payment_method=data.payment_method.value,
            note=data.note,
            client_reference=data.client_reference,
        )
        save_once(db, contribution, existing)
    return _for_household(db, db.get(AssistanceRecipient, part_id, populate_existing=True))


def _my_contribution(
    db: Session, employer: Profile, contribution_id: uuid.UUID
) -> tuple[AssistanceContribution, AssistanceRecipient]:
    contribution = db.get(AssistanceContribution, contribution_id)
    part = db.get(AssistanceRecipient, contribution.recipient_id) if contribution else None
    if part is None or part.employer_id != employer.id:
        raise NotFoundError("Record not found.", code="record_not_found")
    if contribution.voided_at is not None:
        raise ConflictError("This record is already voided.", code="already_voided")
    return contribution, part


def reply(db: Session, employer: Profile, contribution_id: uuid.UUID, data: RecordReply) -> SharedAssistance:
    """The household explains a record that the worker does not agree with."""
    contribution, part = _my_contribution(db, employer, contribution_id)
    if contribution.worker_status != WorkerResponse.DISPUTED.value:
        raise ConflictError("The worker did not question this record.", code="record_not_disputed")
    contribution.employer_reply, contribution.employer_replied_at = data.reply, utcnow()
    _tell_worker(db, employer, part, "record_answered")
    db.commit()
    return _for_household(db, part)


def void(db: Session, employer: Profile, contribution_id: uuid.UUID, data: VoidRequest) -> SharedAssistance:
    contribution, part = _my_contribution(db, employer, contribution_id)
    contribution.voided_at = utcnow()
    contribution.void_reason = data.reason
    _tell_worker(db, employer, part, "record_voided", contribution.amount)
    db.commit()
    return _for_household(db, part)
