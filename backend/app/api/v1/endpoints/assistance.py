"""Help with money (M8): the worker asks, chosen households answer. Voluntary, and apart from the salary."""

import uuid

from fastapi import APIRouter, status

from app.api.deps import DbSession, EmployerProfileDep, WorkerProfileDep
from app.models import AssistanceContribution
from app.schemas.help import (
    AssistanceCreate,
    AssistanceDetails,
    AssistanceOut,
    AssistanceShare,
    ContributionCreate,
    ContributionOut,
    PledgeCreate,
    SharedAssistance,
)
from app.schemas.salary import RecordReply, VoidRequest, WorkerResponseRequest
from app.services import assistance

worker_router = APIRouter(prefix="/worker/assistance", tags=["help with money"])
employer_router = APIRouter(prefix="/employer/assistance", tags=["help with money"])


# --------------------------------------------------------------------------- worker
@worker_router.get("", response_model=list[AssistanceOut])
def my_requests(profile: WorkerProfileDep, db: DbSession) -> list[AssistanceOut]:
    return assistance.for_worker(db, profile)


@worker_router.post("", response_model=AssistanceOut, status_code=status.HTTP_201_CREATED)
def ask_for_help(data: AssistanceCreate, profile: WorkerProfileDep, db: DbSession) -> AssistanceOut:
    """Ask the chosen households, or save a draft that nobody else can see."""
    return assistance.create(db, profile, data)


@worker_router.put("/{request_id}", response_model=AssistanceOut)
def change_draft(
    request_id: uuid.UUID, data: AssistanceDetails, profile: WorkerProfileDep, db: DbSession
) -> AssistanceOut:
    return assistance.change_draft(db, profile, request_id, data)


@worker_router.post("/{request_id}/send", response_model=AssistanceOut)
def send_draft(request_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> AssistanceOut:
    return assistance.send_draft(db, profile, request_id)


@worker_router.delete("/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_draft(request_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    assistance.delete_draft(db, profile, request_id)


@worker_router.post("/{request_id}/households", response_model=AssistanceOut)
def ask_another_household(
    request_id: uuid.UUID, data: AssistanceShare, profile: WorkerProfileDep, db: DbSession
) -> AssistanceOut:
    return assistance.share(db, profile, request_id, data.employment_id)


@worker_router.delete("/{request_id}/households/{part_id}", response_model=AssistanceOut)
def stop_asking_household(
    request_id: uuid.UUID, part_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession
) -> AssistanceOut:
    return assistance.remove(db, profile, request_id, part_id)


@worker_router.post("/{request_id}/close", response_model=AssistanceOut)
def close_request(request_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> AssistanceOut:
    return assistance.close(db, profile, request_id)


@worker_router.post("/contributions/{contribution_id}/respond", response_model=ContributionOut)
def check_contribution(
    contribution_id: uuid.UUID, data: WorkerResponseRequest, profile: WorkerProfileDep, db: DbSession
) -> AssistanceContribution:
    return assistance.respond(db, profile, contribution_id, data)


# --------------------------------------------------------------------------- employer
@employer_router.get("", response_model=list[SharedAssistance])
def shared_with_me(profile: EmployerProfileDep, db: DbSession) -> list[SharedAssistance]:
    return assistance.for_household(db, profile)


@employer_router.post("/{part_id}/pledge", response_model=SharedAssistance)
def promise(part_id: uuid.UUID, data: PledgeCreate, profile: EmployerProfileDep, db: DbSession) -> SharedAssistance:
    return assistance.pledge(db, profile, part_id, data)


@employer_router.post("/{part_id}/decline", response_model=SharedAssistance)
def cannot_help(part_id: uuid.UUID, profile: EmployerProfileDep, db: DbSession) -> SharedAssistance:
    return assistance.decline(db, profile, part_id)


@employer_router.post("/{part_id}/contributions", response_model=SharedAssistance, status_code=status.HTTP_201_CREATED)
def record_contribution(
    part_id: uuid.UUID, data: ContributionCreate, profile: EmployerProfileDep, db: DbSession
) -> SharedAssistance:
    return assistance.give(db, profile, part_id, data)


@employer_router.post("/contributions/{contribution_id}/void", response_model=SharedAssistance)
def void_contribution(
    contribution_id: uuid.UUID, data: VoidRequest, profile: EmployerProfileDep, db: DbSession
) -> SharedAssistance:
    return assistance.void(db, profile, contribution_id, data)


@employer_router.post("/contributions/{contribution_id}/reply", response_model=SharedAssistance)
def reply_to_worker(
    contribution_id: uuid.UUID, data: RecordReply, profile: EmployerProfileDep, db: DbSession
) -> SharedAssistance:
    return assistance.reply(db, profile, contribution_id, data)
