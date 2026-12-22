"""Self-service profile updates. Users can only ever change their own rows,
because every function receives the caller's own Profile from the auth layer."""

from sqlalchemy.orm import Session

from app.core.errors import NotFoundError, ValidationFailedError
from app.models import EmployerProfile, Profile, WorkerProfile
from app.repositories.profiles import ProfileRepository
from app.repositories.societies import SocietyRepository
from app.schemas.profile import EmployerProfileUpdate, ProfileUpdate, WorkerProfileUpdate

# Columns that must never be set to NULL even if the client sends null.
_REQUIRED = {"full_name", "preferred_language"}


def _apply(target: object, changes: dict) -> None:
    for field, value in changes.items():
        if value is None and field in _REQUIRED:
            continue
        setattr(target, field, value)


def update_account(db: Session, profile: Profile, update: ProfileUpdate) -> Profile:
    _apply(profile, update.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(profile)
    return profile


def get_worker_details(db: Session, profile: Profile) -> WorkerProfile:
    worker = ProfileRepository(db).get_worker(profile.id)
    if worker is None:
        raise NotFoundError("Worker profile not found.")
    return worker


def update_worker(db: Session, profile: Profile, update: WorkerProfileUpdate) -> WorkerProfile:
    worker = get_worker_details(db, profile)
    _apply(worker, update.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(worker)
    return worker


def get_employer_details(db: Session, profile: Profile) -> EmployerProfile:
    employer = ProfileRepository(db).get_employer(profile.id)
    if employer is None:
        raise NotFoundError("Employer profile not found.")
    return employer


def update_employer(db: Session, profile: Profile, update: EmployerProfileUpdate) -> EmployerProfile:
    employer = get_employer_details(db, profile)
    changes = update.model_dump(exclude_unset=True)
    society_id = changes.get("society_id")
    if society_id is not None and SocietyRepository(db).get(society_id) is None:
        raise ValidationFailedError("Choose a society from the list.")
    _apply(employer, changes)
    db.commit()
    db.refresh(employer)
    return employer
