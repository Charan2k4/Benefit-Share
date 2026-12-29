"""Help with papers (M8): workers ask, volunteers of any role offer, the worker decides."""

import uuid

from fastapi import APIRouter, status

from app.api.deps import DbSession, VolunteerProfileDep, WorkerProfileDep
from app.schemas.help import (
    MatchEnd,
    OfferCreate,
    PaperHelpCreate,
    PaperHelpHome,
    VolunteerHome,
    VolunteerPause,
    VolunteerSave,
)
from app.services import paper_help, volunteers

worker_router = APIRouter(prefix="/worker/paper-help", tags=["help with papers"])
router = APIRouter(prefix="/volunteer", tags=["volunteers"])


# --------------------------------------------------------------------------- worker
@worker_router.get("", response_model=PaperHelpHome)
def my_requests(profile: WorkerProfileDep, db: DbSession) -> PaperHelpHome:
    return paper_help.home(db, profile)


@worker_router.post("", response_model=PaperHelpHome, status_code=status.HTTP_201_CREATED)
def ask_for_help(data: PaperHelpCreate, profile: WorkerProfileDep, db: DbSession) -> PaperHelpHome:
    return paper_help.create(db, profile, data)


@worker_router.post("/{request_id}/done", response_model=PaperHelpHome)
def help_is_done(request_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> PaperHelpHome:
    return paper_help.close(db, profile, request_id, done=True)


@worker_router.post("/{request_id}/cancel", response_model=PaperHelpHome)
def cancel_request(request_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> PaperHelpHome:
    return paper_help.close(db, profile, request_id, done=False)


@worker_router.post("/offers/{match_id}/accept", response_model=PaperHelpHome)
def accept_offer(match_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> PaperHelpHome:
    return paper_help.accept(db, profile, match_id)


@worker_router.post("/offers/{match_id}/decline", response_model=PaperHelpHome)
def decline_offer(match_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> PaperHelpHome:
    return paper_help.decline(db, profile, match_id)


@worker_router.post("/offers/{match_id}/end", response_model=PaperHelpHome)
def end_help(match_id: uuid.UUID, data: MatchEnd, profile: WorkerProfileDep, db: DbSession) -> PaperHelpHome:
    return paper_help.end(db, profile, match_id, data.reason)


# --------------------------------------------------------------------------- volunteer (any role)
@router.get("", response_model=VolunteerHome)
def volunteer_home(profile: VolunteerProfileDep, db: DbSession) -> VolunteerHome:
    return volunteers.home(db, profile)


@router.put("", response_model=VolunteerHome)
def save_volunteer(data: VolunteerSave, profile: VolunteerProfileDep, db: DbSession) -> VolunteerHome:
    return volunteers.save(db, profile, data)


@router.post("/pause", response_model=VolunteerHome)
def pause_volunteering(data: VolunteerPause, profile: VolunteerProfileDep, db: DbSession) -> VolunteerHome:
    return volunteers.pause(db, profile, data.paused)


@router.post("/requests/{request_id}/offer", response_model=VolunteerHome)
def offer_help(request_id: uuid.UUID, data: OfferCreate, profile: VolunteerProfileDep, db: DbSession) -> VolunteerHome:
    return volunteers.offer(db, profile, request_id, data.message)


@router.post("/offers/{match_id}/withdraw", response_model=VolunteerHome)
def withdraw_offer(match_id: uuid.UUID, profile: VolunteerProfileDep, db: DbSession) -> VolunteerHome:
    return volunteers.withdraw(db, profile, match_id)
