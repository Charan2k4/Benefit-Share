"""Government schemes (M7). Everybody who is signed in can read them.

Answers, applications and papers are only for the worker they belong to.
"""

from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app.api.deps import CurrentProfile, DbSession, WorkerProfileDep
from app.core.constants import DocumentKind
from app.schemas.common import Language
from app.schemas.welfare import (
    Answers,
    ApplicationNote,
    ApplicationSave,
    DocumentOut,
    DocumentSave,
    EligibilityOut,
    SchemeDetail,
    SchemeSummary,
)
from app.services import schemes

router = APIRouter(prefix="/schemes", tags=["government schemes"])
worker_router = APIRouter(prefix="/worker", tags=["government schemes"])

Slug = Annotated[str, Path(pattern=r"^[a-z0-9-]{1,60}$")]
TextLanguage = Annotated[Language, Query(description="Language of the texts, for example hi")]


@router.get("", response_model=list[SchemeSummary])
def list_schemes(profile: CurrentProfile, db: DbSession, language: TextLanguage = "en") -> list[SchemeSummary]:
    return schemes.list_schemes(db, profile, language)


@router.get("/{slug}", response_model=SchemeDetail)
def scheme(slug: Slug, profile: CurrentProfile, db: DbSession, language: TextLanguage = "en") -> SchemeDetail:
    return schemes.scheme_detail(db, profile, slug, language)


# --------------------------------------------------------------------------- the worker's own notes
@worker_router.get("/eligibility", response_model=EligibilityOut)
def my_answers(profile: WorkerProfileDep, db: DbSession) -> EligibilityOut:
    return schemes.my_answers(db, profile)


@worker_router.put("/eligibility", response_model=EligibilityOut)
def save_answers(data: Answers, profile: WorkerProfileDep, db: DbSession) -> EligibilityOut:
    return schemes.save_answers(db, profile, data)


@worker_router.delete("/eligibility", status_code=status.HTTP_204_NO_CONTENT)
def delete_answers(profile: WorkerProfileDep, db: DbSession) -> None:
    schemes.delete_answers(db, profile)


@worker_router.put("/schemes/{slug}/application", response_model=ApplicationNote)
def save_application(slug: Slug, data: ApplicationSave, profile: WorkerProfileDep, db: DbSession) -> ApplicationNote:
    return schemes.save_application(db, profile, slug, data)


@worker_router.delete("/schemes/{slug}/application", status_code=status.HTTP_204_NO_CONTENT)
def delete_application(slug: Slug, profile: WorkerProfileDep, db: DbSession) -> None:
    schemes.delete_application(db, profile, slug)


@worker_router.get("/documents", response_model=list[DocumentOut])
def my_documents(profile: WorkerProfileDep, db: DbSession) -> list[DocumentOut]:
    return schemes.my_documents(db, profile)


@worker_router.put("/documents/{kind}", response_model=DocumentOut)
def save_document(kind: DocumentKind, data: DocumentSave, profile: WorkerProfileDep, db: DbSession) -> DocumentOut:
    return schemes.save_document(db, profile, kind, data)


@worker_router.delete("/documents/{kind}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(kind: DocumentKind, profile: WorkerProfileDep, db: DbSession) -> None:
    schemes.delete_document(db, profile, kind)
