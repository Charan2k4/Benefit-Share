"""The worker says that a detail is not right; the household corrects it or explains why it stays.

The question never changes the record itself. The old value, the new value and
the answer all stay in the history of the job.
"""

import uuid
from datetime import date
from decimal import Decimal, InvalidOperation

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import MAX_AMOUNT, EmploymentStatus, EndedBy, QuestionStatus, QuestionTopic
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import Employment, EmploymentQuestion, Profile
from app.models.base import utcnow
from app.schemas.employment import EmploymentUpdate, QuestionAnswer, QuestionCreate
from app.services import work_records
from app.services.employment import change_details, get_employer_employment, get_party_employment
from app.services.notifications import notify
from app.services.rate_limits import limit_action

# Topics where the household can take over the worker's value with one tap.
APPLIES_TO = {
    QuestionTopic.START_DATE: "start_date",
    QuestionTopic.END_DATE: "end_date",
    QuestionTopic.WORK: "work_description",
    QuestionTopic.PAYMENT_DAY: "payment_day",
}


def _clean(topic: QuestionTopic, value: str | None) -> str | None:
    """Write amounts and dates in one fixed form, and refuse anything that is neither."""
    if value is None:
        return None
    wrong = ValidationFailedError("Please check what you entered.", code="suggestion_invalid")
    try:
        if topic is QuestionTopic.SALARY:
            amount = Decimal(value)
            if not 0 < amount <= MAX_AMOUNT:
                raise wrong
            return f"{amount:.2f}"
        if topic in (QuestionTopic.START_DATE, QuestionTopic.END_DATE):
            return date.fromisoformat(value).isoformat()
        if topic is QuestionTopic.PAYMENT_DAY:
            day = int(value)
            if not 1 <= day <= 31:
                raise wrong
            return str(day)
    except (InvalidOperation, ValueError) as exc:
        raise wrong from exc
    if topic is QuestionTopic.WORK and len(value) < 2:
        raise wrong
    return value


def ask(db: Session, worker: Profile, employment_id: uuid.UUID, data: QuestionCreate) -> Employment:
    limit_action(db, "employment_question", worker.id, tries=20, minutes=24 * 60)
    employment = get_party_employment(db, worker, employment_id, lock=True)
    if employment.worker_id != worker.id:
        raise NotFoundError("Employment not found.", code="employment_not_found")
    if data.topic is QuestionTopic.END_DATE and employment.status != EmploymentStatus.ENDED.value:
        raise ConflictError("This work has not ended yet.", code="employment_not_ended")
    value = _clean(data.topic, data.suggested_value)
    if value is None and data.message is None:
        raise ValidationFailedError("Please write what is not right.", code="question_empty")
    db.add(
        EmploymentQuestion(
            employment_id=employment.id, topic=data.topic.value, message=data.message, suggested_value=value
        )
    )
    notify(
        db,
        employment.employer_id,
        "employment_questioned",
        {"worker_name": worker.full_name},
        f"/employer/workers/{employment.id}",
    )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(
            "You have already asked about this. Please wait for the answer.", code="question_waiting"
        ) from exc
    db.refresh(employment)
    return employment


def _open_question(db: Session, employment: Employment, question_id: uuid.UUID) -> EmploymentQuestion:
    question = db.get(EmploymentQuestion, question_id, with_for_update=True)
    if question is None or question.employment_id != employment.id:
        raise NotFoundError("This question was not found.", code="question_not_found")
    if question.status != QuestionStatus.OPEN.value:
        raise ConflictError("This question has already been answered.", code="question_closed")
    return question


def withdraw(db: Session, worker: Profile, employment_id: uuid.UUID, question_id: uuid.UUID) -> Employment:
    employment = get_party_employment(db, worker, employment_id, lock=True)
    if employment.worker_id != worker.id:
        raise NotFoundError("Employment not found.", code="employment_not_found")
    question = _open_question(db, employment, question_id)
    question.status, question.closed_at = QuestionStatus.WITHDRAWN.value, utcnow()
    db.commit()
    db.refresh(employment)
    return employment


def answer(
    db: Session, employer: Profile, employment_id: uuid.UUID, question_id: uuid.UUID, data: QuestionAnswer
) -> Employment:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    question = _open_question(db, employment, question_id)
    now = utcnow()
    if data.result == QuestionStatus.KEPT.value:
        if data.answer is None:
            raise ValidationFailedError("Please write why this is right.", code="answer_needed")
    elif data.use_suggestion:
        _take_over(db, employment, question)
    question.status, question.answer, question.closed_at = data.result, data.answer, now
    db.flush()
    if data.use_suggestion and not work_records.open_questions(db, [employment.id])[employment.id]:
        # The worker asked for exactly this value, so both sides agree now.
        employment.worker_acknowledged_at = now
        if employment.ended_by == EndedBy.EMPLOYER.value:
            employment.end_confirmed_at = now
    notify(
        db,
        employment.worker_id,
        "employment_question_answered",
        {"employer_name": employer.full_name},
        f"/worker/work/{employment.id}",
    )
    db.commit()
    db.refresh(employment)
    return employment


def _take_over(db: Session, employment: Employment, question: EmploymentQuestion) -> None:
    field = APPLIES_TO.get(QuestionTopic(question.topic))
    if field is None or question.suggested_value is None:
        raise ValidationFailedError(
            "Please change this detail yourself, then say that you corrected it.", code="nothing_to_take_over"
        )
    change_details(db, employment, EmploymentUpdate(**{field: question.suggested_value}, confirm_details=True))
    employment.employer_confirmed_at = utcnow()
