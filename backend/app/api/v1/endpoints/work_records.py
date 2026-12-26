"""One shared record of a job (M4 and M5): questions, earlier jobs, letters and answers about payments."""

import uuid
from typing import Literal

from fastapi import APIRouter, status

from app.api.deps import DbSession, EmployerProfileDep, WorkerProfileDep
from app.core.constants import Role
from app.schemas.employment import (
    EmploymentDetail,
    EmploymentLetterOut,
    PastJobCreate,
    PastJobOut,
    QuestionAnswer,
    QuestionCreate,
    WorkHistoryEntry,
)
from app.schemas.salary import RecordCorrection, RecordReply, TransactionOut
from app.schemas.schedule import Clash, ClashQuestion
from app.services import employment_letters, employment_questions, schedule_changes, schedules, work_history
from app.services import salary as salary_service
from app.services.employment import employment_detail, get_party_employment

worker_router = APIRouter(prefix="/worker", tags=["work records"])
employer_router = APIRouter(prefix="/employer", tags=["work records"])


# --------------------------------------------------------------------------- worker
@worker_router.get("/work-history", response_model=list[WorkHistoryEntry])
def my_work_history(profile: WorkerProfileDep, db: DbSession) -> list[WorkHistoryEntry]:
    """All jobs, from the app and written down by the worker. Each says who entered and who confirmed it."""
    return work_history.all_jobs(db, profile)


@worker_router.post("/past-jobs", response_model=PastJobOut, status_code=status.HTTP_201_CREATED)
def add_past_job(data: PastJobCreate, profile: WorkerProfileDep, db: DbSession) -> PastJobOut:
    return work_history.add_past_job(db, profile, data)


@worker_router.delete("/past-jobs/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_past_job(job_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    work_history.remove_past_job(db, profile, job_id)


@worker_router.post("/employments/{employment_id}/questions", response_model=EmploymentDetail)
def ask_about_detail(
    employment_id: uuid.UUID, data: QuestionCreate, profile: WorkerProfileDep, db: DbSession
) -> EmploymentDetail:
    """ "This is not right": the household has to correct the detail or explain it."""
    return employment_detail(db, employment_questions.ask(db, profile, employment_id, data), Role.WORKER)


@worker_router.post("/employments/{employment_id}/questions/{question_id}/withdraw", response_model=EmploymentDetail)
def withdraw_question(
    employment_id: uuid.UUID, question_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession
) -> EmploymentDetail:
    employment = employment_questions.withdraw(db, profile, employment_id, question_id)
    return employment_detail(db, employment, Role.WORKER)


@worker_router.post("/employments/{employment_id}/ask-letter", status_code=status.HTTP_204_NO_CONTENT)
def ask_for_letter(employment_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    employment_letters.ask_for(db, profile, employment_id)


@worker_router.post("/employments/{employment_id}/schedule-clashes", response_model=list[Clash])
def check_times(employment_id: uuid.UUID, data: ClashQuestion, profile: WorkerProfileDep, db: DbSession) -> list[Clash]:
    """Do these times overlap with work in another home? Only the worker can ask."""
    get_party_employment(db, profile, employment_id)
    schedules.require_no_overlap(data.slots)
    return schedule_changes.clashes(db, profile.id, employment_id, data.slots)


# --------------------------------------------------------------------------- employer
@employer_router.post("/employments/{employment_id}/questions/{question_id}/answer", response_model=EmploymentDetail)
def answer_question(
    employment_id: uuid.UUID, question_id: uuid.UUID, data: QuestionAnswer, profile: EmployerProfileDep, db: DbSession
) -> EmploymentDetail:
    employment = employment_questions.answer(db, profile, employment_id, question_id, data)
    return employment_detail(db, employment, Role.EMPLOYER)


@employer_router.post("/employments/{employment_id}/letter", response_model=EmploymentLetterOut)
def create_letter(employment_id: uuid.UUID, profile: EmployerProfileDep, db: DbSession) -> EmploymentLetterOut:
    return employment_letters.create(db, profile, employment_id)


@employer_router.post("/employments/{employment_id}/records/{kind}/{record_id}/reply")
def reply_to_worker(
    employment_id: uuid.UUID,
    kind: Literal["transactions", "advances"],
    record_id: uuid.UUID,
    data: RecordReply,
    profile: EmployerProfileDep,
    db: DbSession,
) -> dict:
    """Explain a payment or advance that the worker does not agree with."""
    record = salary_service.reply(db, profile, employment_id, kind, record_id, data)
    return {"id": record.id, "employer_reply": record.employer_reply, "employer_replied_at": record.employer_replied_at}


@employer_router.post(
    "/employments/{employment_id}/transactions/{transaction_id}/correct",
    response_model=TransactionOut,
    status_code=status.HTTP_201_CREATED,
)
def correct_payment(
    employment_id: uuid.UUID,
    transaction_id: uuid.UUID,
    data: RecordCorrection,
    profile: EmployerProfileDep,
    db: DbSession,
) -> TransactionOut:
    """Cancel a payment with a wrong amount and record the right amount in one step."""
    return salary_service.transaction_out(
        salary_service.correct_payment(db, profile, employment_id, transaction_id, data)
    )
