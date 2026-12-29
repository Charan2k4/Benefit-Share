"""Government schemes for a signed-in user, and the worker's private notes about them.

Everybody may read the schemes. Answers, applications and papers belong to the
worker alone: no other role has an endpoint that reads them.
"""

import uuid
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import (
    SCHEME_GROUPS,
    DocumentKind,
    EmploymentStatus,
    Role,
    SchemeCategory,
    WelfareStatus,
)
from app.core.dates import business_today
from app.core.errors import NotFoundError, ValidationFailedError
from app.models import (
    EligibilityAnswers,
    Profile,
    WelfareApplication,
    WelfareScheme,
    WelfareSchemeText,
    WorkerDocument,
)
from app.repositories.employment import EmploymentRepository
from app.schemas.welfare import (
    Answers,
    ApplicationNote,
    ApplicationSave,
    ConditionOut,
    DocumentOut,
    DocumentSave,
    EligibilityOut,
    SchemeDetail,
    SchemeDocumentOut,
    SchemeSummary,
)
from app.services import eligibility
from app.services.employment import current_salary

FALLBACK_LANGUAGE = "en"
# Rules and amounts change. After this time the app asks people to check the official page.
RECHECK_AFTER = timedelta(days=180)
_ORDER = {"suits": 0, "maybe": 1, "have": 2, "not_now": 3}


# --------------------------------------------------------------------------- answers
def _saved_answers(db: Session, profile: Profile) -> EligibilityAnswers | None:
    return db.get(EligibilityAnswers, profile.id) if profile.role == Role.WORKER.value else None


def my_answers(db: Session, worker: Profile) -> EligibilityOut:
    saved = _saved_answers(db, worker)
    repo = EmploymentRepository(db)
    salaries = [
        current_salary(job, repo.arrangements(job.id)) or 0
        for job in repo.employments_for_worker(worker.id)
        if job.status == EmploymentStatus.ACTIVE.value
    ]
    return EligibilityOut(
        answers=Answers.model_validate(saved.answers if saved else {}),
        answered_at=saved.updated_at if saved else None,
        income_in_app=int(sum(salaries)) or None,
    )


def save_answers(db: Session, worker: Profile, answers: Answers) -> EligibilityOut:
    saved = _saved_answers(db, worker)
    if saved is None:
        saved = EligibilityAnswers(worker_id=worker.id)
        db.add(saved)
    saved.answers = answers.model_dump(exclude_none=True)
    db.commit()
    db.refresh(saved)
    return my_answers(db, worker)


def delete_answers(db: Session, worker: Profile) -> None:
    saved = _saved_answers(db, worker)
    if saved is not None:
        db.delete(saved)
        db.commit()


# --------------------------------------------------------------------------- schemes
def _text(scheme: WelfareScheme, language: str) -> WelfareSchemeText:
    texts = {text.language: text for text in scheme.texts}
    return texts.get(language) or texts[FALLBACK_LANGUAGE]


def _note(application: WelfareApplication | None) -> ApplicationNote | None:
    return ApplicationNote.model_validate(application, from_attributes=True) if application else None


def _summary(
    scheme: WelfareScheme, language: str, answers: dict | None, application: WelfareApplication | None
) -> SchemeSummary:
    text = _text(scheme, language)
    match = reason = None
    if answers:
        match = eligibility.match(scheme.rules, scheme.have_rule, answers)
        # The condition that decided it: one that is not met, or the first one nobody knows yet.
        if match in ("not_now", "maybe"):
            open_answer = False if match == "not_now" else None
            reason = next(
                text.conditions[i]
                for i, rule in enumerate(scheme.rules)
                if eligibility.fits(rule, answers) is open_answer
            )
    return SchemeSummary(
        slug=scheme.slug,
        group=SCHEME_GROUPS[SchemeCategory(scheme.category)],
        category=scheme.category,
        name=text.name,
        official_name=text.official_name,
        purpose=text.purpose,
        match=match,
        reason=reason,
        application=_note(application),
        last_verified_on=scheme.last_verified_on,
        needs_check=scheme.needs_check or scheme.last_verified_on < business_today() - RECHECK_AFTER,
    )


def _answers_dict(db: Session, profile: Profile) -> dict | None:
    saved = _saved_answers(db, profile)
    return saved.answers if saved else None


def list_schemes(db: Session, profile: Profile, language: str) -> list[SchemeSummary]:
    """What suits the worker first. A hidden scheme stays only for workers who applied for it."""
    answers = _answers_dict(db, profile)
    applications = {
        item.scheme_id: item
        for item in db.scalars(select(WelfareApplication).where(WelfareApplication.worker_id == profile.id))
    }
    schemes = db.scalars(select(WelfareScheme).order_by(WelfareScheme.position, WelfareScheme.slug))
    items = [
        _summary(scheme, language, answers, applications.get(scheme.id))
        for scheme in schemes
        if scheme.active or scheme.id in applications
    ]
    return sorted(items, key=lambda item: _ORDER.get(item.match, 0))  # stable: keeps the order of the file


def _get(db: Session, slug: str) -> WelfareScheme:
    scheme = db.scalar(select(WelfareScheme).where(WelfareScheme.slug == slug))
    if scheme is None:
        raise NotFoundError("This scheme was not found.", code="scheme_not_found")
    return scheme


def _application(db: Session, profile: Profile, scheme: WelfareScheme) -> WelfareApplication | None:
    return db.scalar(
        select(WelfareApplication).where(
            WelfareApplication.worker_id == profile.id, WelfareApplication.scheme_id == scheme.id
        )
    )


def scheme_detail(db: Session, profile: Profile, slug: str, language: str) -> SchemeDetail:
    scheme = _get(db, slug)
    text = _text(scheme, language)
    answers = _answers_dict(db, profile)
    have = {document.kind for document in my_documents(db, profile) if not _expired(document.valid_until)}
    return SchemeDetail(
        **_summary(scheme, language, answers, _application(db, profile, scheme)).model_dump(),
        id=scheme.id,
        language=text.language,
        benefits=text.benefits,
        conditions=[
            ConditionOut(text=sentence, fits=eligibility.fits(rule, answers or {}))
            for sentence, rule in zip(text.conditions, scheme.rules, strict=True)
        ],
        documents=[
            SchemeDocumentOut(text=sentence, kind=kind, have=kind in have)
            for sentence, kind in zip(text.documents, scheme.document_kinds, strict=True)
        ],
        steps=text.steps,
        notes=text.notes,
        check_note=text.check_note,
        phones=scheme.phones,
        official_url=scheme.official_url,
        apply_url=scheme.apply_url,
        apply_at=scheme.apply_at,
        sources=scheme.sources,
    )


# --------------------------------------------------------------------------- applications
def save_application(db: Session, worker: Profile, slug: str, data: ApplicationSave) -> ApplicationNote:
    scheme = _get(db, slug)
    planned = data.status is WelfareStatus.PLANNED
    if data.applied_on and data.applied_on > business_today() + timedelta(days=1):
        raise ValidationFailedError("The date cannot be in the future.", code="future_date")
    today = business_today()
    if data.follow_up_on and not today < data.follow_up_on <= today + timedelta(days=366):
        raise ValidationFailedError("Choose a day after today, within the next 12 months.", code="reminder_day_invalid")
    application = _application(db, worker, scheme)
    if application is None:
        application = WelfareApplication(worker_id=worker.id, scheme_id=scheme.id)
        db.add(application)
    application.status = data.status.value
    application.applied_on = None if planned else data.applied_on
    application.note = data.note
    # Nothing to ask about any more once there is a decision.
    decided = data.status in (WelfareStatus.APPROVED, WelfareStatus.REJECTED)
    application.follow_up_on = None if decided else data.follow_up_on
    db.commit()
    db.refresh(application)
    return _note(application)


def follow_ups(
    db: Session, today: date, language: str | None = None, worker_id: uuid.UUID | None = None
) -> list[tuple[WelfareApplication, str, str]]:
    """Applications whose reminder day has come: the application, the name of the scheme and its slug.
    `language`: of the reader. Left out: the language of each worker."""
    statement = (
        select(WelfareApplication, WelfareScheme, Profile.preferred_language)
        .join(WelfareScheme, WelfareScheme.id == WelfareApplication.scheme_id)
        .join(Profile, Profile.id == WelfareApplication.worker_id)
        .where(WelfareApplication.follow_up_on <= today, Profile.closed_at.is_(None))
        .order_by(WelfareApplication.follow_up_on)
    )
    if worker_id is not None:
        statement = statement.where(WelfareApplication.worker_id == worker_id)
    return [
        (application, _text(scheme, language or own).name, scheme.slug)
        for application, scheme, own in db.execute(statement)
    ]


def delete_application(db: Session, worker: Profile, slug: str) -> None:
    application = _application(db, worker, _get(db, slug))
    if application is not None:
        db.delete(application)
        db.commit()


# --------------------------------------------------------------------------- papers
def _expired(valid_until: date | None) -> bool:
    return valid_until is not None and valid_until < business_today()


def my_documents(db: Session, profile: Profile) -> list[DocumentOut]:
    rows = db.scalars(select(WorkerDocument).where(WorkerDocument.worker_id == profile.id))
    return [DocumentOut(kind=row.kind, valid_until=row.valid_until) for row in rows]


def save_document(db: Session, worker: Profile, kind: DocumentKind, data: DocumentSave) -> DocumentOut:
    document = db.get(WorkerDocument, (worker.id, kind.value))
    if document is None:
        document = WorkerDocument(worker_id=worker.id, kind=kind.value)
        db.add(document)
    document.valid_until = data.valid_until
    db.commit()
    return DocumentOut(kind=kind, valid_until=data.valid_until)


def delete_document(db: Session, worker: Profile, kind: DocumentKind) -> None:
    document = db.get(WorkerDocument, (worker.id, kind.value))
    if document is not None:
        db.delete(document)
        db.commit()
