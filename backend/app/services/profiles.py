"""Self-service profile updates. Users can only ever change their own rows,
because every function receives the caller's own Profile from the auth layer."""

from sqlalchemy.orm import Session

from app.core.constants import TERMS_VERSION, Role
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import EmployerProfile, Profile, WorkerProfile
from app.models.base import utcnow
from app.repositories.profiles import ProfileRepository
from app.repositories.societies import SocietyRepository
from app.schemas.profile import EmployerProfileUpdate, ProfileUpdate, WorkerProfileUpdate
from app.services import roster, society_homes

# Columns that must never be set to NULL even if the client sends null.
_REQUIRED = {"full_name", "preferred_language", "share_location", "allow_invitations"}


def _apply(target: object, changes: dict) -> None:
    for field, value in changes.items():
        if value is None and field in _REQUIRED:
            continue
        setattr(target, field, value)


def update_account(db: Session, profile: Profile, update: ProfileUpdate) -> Profile:
    changes = update.model_dump(exclude_unset=True)
    phone_is_login = profile.role == Role.WORKER.value or profile.phone_verified
    if "phone" in changes and changes["phone"] != profile.phone and phone_is_login:
        raise ValidationFailedError(
            "Your mobile number changes only after you enter the code we send to the new number.",
            code="phone_needs_code",
        )
    _apply(profile, changes)
    db.commit()
    db.refresh(profile)
    return profile


def accept_terms(db: Session, profile: Profile, version: str) -> Profile:
    """The person agrees to exactly the text they were shown."""
    if version != TERMS_VERSION:
        raise ConflictError("The terms have changed. Please open the page again.", code="terms_changed")
    if profile.needs_terms:
        note_terms(profile)
        db.commit()
        db.refresh(profile)
    return profile


def note_terms(profile: Profile) -> None:
    profile.terms_version, profile.terms_accepted_at = TERMS_VERSION, utcnow()


def get_worker_details(db: Session, profile: Profile) -> WorkerProfile:
    worker = ProfileRepository(db).get_worker(profile.id)
    if worker is None:
        raise NotFoundError("Worker profile not found.")
    return worker


def update_worker(db: Session, profile: Profile, update: WorkerProfileUpdate) -> WorkerProfile:
    worker = get_worker_details(db, profile)
    wanted = worker.allow_invitations
    _apply(worker, update.model_dump(exclude_unset=True))
    if worker.allow_invitations != wanted:
        # Unanswered invitations appear or disappear for the worker. The organisation is not told.
        db.flush()
        (roster.link_invitations if worker.allow_invitations else roster.unlink_invitations)(db, profile)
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
    place = {"unit": changes.pop("society_unit")} if "society_unit" in changes else {}
    if "society_id" in changes or place:
        society_id = changes.pop("society_id", employer.society_id)
        society = SocietyRepository(db).get(society_id) if society_id else None
        if society_id is not None and society is None:
            raise ValidationFailedError("Choose a society from the list.")
        society_homes.choose_society(db, profile, employer, society, place)
    _apply(employer, changes)
    db.commit()
    db.refresh(employer)
    return employer
