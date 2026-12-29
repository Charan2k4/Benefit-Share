"""Copies of papers: private to the worker, shared with one person at a time (M7 and M8).

* The phone puts the file straight into the private bucket; the bucket and its
  rules (migration 0013) accept only the worker's own folder, four file types
  and 5 MB. This service then checks that the file is really there.
* A worker can share one copy with a volunteer who is helping them now, or with
  a household they asked for help. The permission ends when the worker takes it
  back, when the help is over, or when the file is removed.
* Whoever opens a copy asks here first, so the worker sees when it was opened.
  The storage checks the same permission again for the address of the file.
"""

import uuid
from collections.abc import Iterable

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.constants import FILE_BUCKET, FILE_TYPES, MAX_FILE_BYTES, AccountStatus, MatchStatus, Role
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import (
    AssistanceRecipient,
    AssistanceRequest,
    FileShare,
    PaperHelpRequest,
    Profile,
    VolunteerMatch,
    WorkerFile,
)
from app.models.base import utcnow
from app.schemas.files import (
    FileAdd,
    FileAddress,
    FilePermission,
    FileReader,
    FileShareOut,
    FilesHome,
    SharedFile,
    WorkerFileOut,
)
from app.services.notifications import notify
from app.services.placement_events import household_label
from app.services.rate_limits import limit_action

MAX_FILES = 30
VOLUNTEER_PAGES = {
    Role.WORKER.value: "/worker/volunteer",
    Role.EMPLOYER.value: "/employer/volunteer",
    Role.SOCIETY_ADMIN.value: "/society/volunteer",
    Role.STAFFING_AGENCY.value: "/agency/volunteer",
    Role.VOLUNTEER.value: "/volunteering/dashboard",
}
_STORED = text("select metadata from storage.objects where bucket_id = :bucket and name = :name")
_HAS_STORAGE = text("select to_regclass('storage.objects') is not null")


def _not_found() -> NotFoundError:
    return NotFoundError("This file was not found.", code="file_not_found")


# --------------------------------------------------------------------------- storage
def _stored(db: Session, path: str) -> dict | None:
    """What the storage knows about the file (size and type), or None if it is not there."""
    if db.get_bind().dialect.name != "postgresql" or not db.scalar(_HAS_STORAGE):
        raise ConflictError("Copies of papers cannot be saved here yet.", code="file_storage_missing")
    row = db.execute(_STORED, {"bucket": FILE_BUCKET, "name": path}).first()
    return (row[0] or {}) if row else None


# --------------------------------------------------------------------------- the worker's own files
def _my_file(db: Session, worker: Profile, file_id: uuid.UUID) -> WorkerFile:
    file = db.get(WorkerFile, file_id, with_for_update=True)
    if file is None or file.worker_id != worker.id or file.removed_at is not None:
        raise _not_found()
    return file


def add(db: Session, worker: Profile, data: FileAdd) -> FilesHome:
    limit_action(db, "worker_file", worker.id, tries=40, minutes=24 * 60)
    if not data.path.startswith(f"{worker.id}/"):
        raise _not_found()
    if db.scalar(select(WorkerFile.id).where(WorkerFile.path == data.path)) is not None:
        return home(db, worker)  # the same form was sent twice
    if len(_files(db, worker)) >= MAX_FILES:
        raise ConflictError("You can keep 30 copies. Remove one first.", code="too_many_files")
    stored = _stored(db, data.path)
    if stored is None:
        raise ValidationFailedError("The file did not arrive. Please try again.", code="file_not_uploaded")
    size, mime_type = int(stored.get("size") or 0), stored.get("mimetype")
    if mime_type not in FILE_TYPES or not 0 < size <= MAX_FILE_BYTES:
        raise ValidationFailedError("Choose a photo or a PDF of at most 5 MB.", code="file_type_invalid")
    db.add(WorkerFile(worker_id=worker.id, kind=data.kind, path=data.path, mime_type=mime_type, size_bytes=size))
    db.commit()
    return home(db, worker)


def remove(db: Session, worker: Profile, file_id: uuid.UUID) -> None:
    """Nobody can open it any more. The app has removed the file from the storage before."""
    file = _my_file(db, worker, file_id)
    file.removed_at = utcnow()
    for share in _open_shares(db, FileShare.file_id == file.id):
        share.revoked_at = utcnow()
    db.commit()


def _files(db: Session, worker: Profile) -> list[WorkerFile]:
    return list(
        db.scalars(
            select(WorkerFile)
            .where(WorkerFile.worker_id == worker.id, WorkerFile.removed_at.is_(None))
            .order_by(WorkerFile.created_at.desc())
        )
    )


def home(db: Session, worker: Profile) -> FilesHome:
    files = _files(db, worker)
    shares: dict[uuid.UUID, list[FileShareOut]] = {file.id: [] for file in files}
    for share in db.scalars(
        select(FileShare).where(FileShare.file_id.in_(shares)).order_by(FileShare.created_at.desc())
    ):
        shares[share.file_id].append(
            FileShareOut(
                id=share.id,
                name=_reader_name(db, share.shared_with, share.recipient_id is not None),
                reason="household" if share.recipient_id else "volunteer",
                created_at=share.created_at,
                revoked_at=share.revoked_at,
                last_opened_at=share.last_opened_at,
            )
        )
    return FilesHome(
        files=[
            WorkerFileOut(
                id=file.id,
                kind=file.kind,
                mime_type=file.mime_type,
                size_bytes=file.size_bytes,
                created_at=file.created_at,
                shares=shares[file.id],
            )
            for file in files
        ],
        readers=_readers(db, worker),
    )


# --------------------------------------------------------------------------- permissions
def _reader_name(db: Session, person_id: uuid.UUID, is_household: bool) -> str:
    return household_label(db, person_id) if is_household else db.get(Profile, person_id).full_name


def _helpers(db: Session, worker: Profile) -> Iterable[VolunteerMatch]:
    """Volunteers who are helping now."""
    return db.scalars(
        select(VolunteerMatch)
        .join(PaperHelpRequest, PaperHelpRequest.id == VolunteerMatch.request_id)
        .where(PaperHelpRequest.worker_id == worker.id, VolunteerMatch.status == MatchStatus.ACCEPTED.value)
    )


def _asked_homes(db: Session, worker: Profile) -> Iterable[AssistanceRecipient]:
    """Households that see an open request for help."""
    return db.scalars(
        select(AssistanceRecipient)
        .join(AssistanceRequest, AssistanceRequest.id == AssistanceRecipient.request_id)
        .where(
            AssistanceRequest.worker_id == worker.id,
            AssistanceRequest.status == "open",
            AssistanceRecipient.removed_at.is_(None),
        )
    )


def _readers(db: Session, worker: Profile) -> list[FileReader]:
    readers = [
        FileReader(name=_reader_name(db, match.volunteer_id, False), reason="volunteer", match_id=match.id)
        for match in _helpers(db, worker)
    ]
    homes: dict[uuid.UUID, FileReader] = {}  # one entry for a home, also if it was asked twice
    for part in _asked_homes(db, worker):
        homes.setdefault(
            part.employer_id,
            FileReader(name=household_label(db, part.employer_id), reason="household", recipient_id=part.id),
        )
    return sorted([*readers, *homes.values()], key=lambda reader: reader.name.casefold())


def share(db: Session, worker: Profile, file_id: uuid.UUID, data: FilePermission) -> FilesHome:
    file = _my_file(db, worker, file_id)
    reader = next(
        (
            person_id
            for person_id, found in [
                *((match.volunteer_id, match.id) for match in _helpers(db, worker) if match.id == data.match_id),
                *((part.employer_id, part.id) for part in _asked_homes(db, worker) if part.id == data.recipient_id),
            ]
            if found
        ),
        None,
    )
    if reader is None or (data.match_id is None) == (data.recipient_id is None):
        raise ConflictError("You can share this only with somebody who is helping you now.", code="reader_not_allowed")
    if not _open_shares(db, FileShare.file_id == file.id, FileShare.shared_with == reader):
        db.add(FileShare(file_id=file.id, match_id=data.match_id, recipient_id=data.recipient_id, shared_with=reader))
        link = "/employer/requests" if data.recipient_id else VOLUNTEER_PAGES[db.get(Profile, reader).role]
        notify(db, reader, "file_shared", {"worker_name": worker.full_name}, link)
        db.commit()
    return home(db, worker)


def revoke(db: Session, worker: Profile, file_id: uuid.UUID, share_id: uuid.UUID) -> FilesHome:
    file = _my_file(db, worker, file_id)
    share = db.get(FileShare, share_id)
    if share is None or share.file_id != file.id:
        raise _not_found()
    share.revoked_at = share.revoked_at or utcnow()
    db.commit()
    return home(db, worker)


def _open_shares(db: Session, *conditions) -> list[FileShare]:
    return list(db.scalars(select(FileShare).where(*conditions, FileShare.revoked_at.is_(None))))


def end_for_match(db: Session, match_id: uuid.UUID) -> None:
    """The volunteer does not help any more. Adds to the caller's transaction."""
    for item in _open_shares(db, FileShare.match_id == match_id):
        item.revoked_at = utcnow()


def end_for_recipient(db: Session, recipient_id: uuid.UUID) -> None:
    """The household was taken off the list, or the request is closed. Adds to the caller's transaction."""
    for item in _open_shares(db, FileShare.recipient_id == recipient_id):
        item.revoked_at = utcnow()


# --------------------------------------------------------------------------- the other side
def shared(
    db: Session, *, match_id: uuid.UUID | None = None, recipient_id: uuid.UUID | None = None
) -> list[SharedFile]:
    condition = FileShare.match_id == match_id if match_id else FileShare.recipient_id == recipient_id
    rows = db.execute(
        select(WorkerFile, FileShare)
        .join(FileShare, FileShare.file_id == WorkerFile.id)
        .where(condition, FileShare.revoked_at.is_(None), WorkerFile.removed_at.is_(None))
        .order_by(FileShare.created_at)
    )
    return [SharedFile(id=file.id, kind=file.kind, shared_at=item.created_at) for file, item in rows]


def open_file(db: Session, reader: Profile, file_id: uuid.UUID) -> FileAddress:
    """The worker, or somebody with a permission that still counts. The opening is written down."""
    file = db.get(WorkerFile, file_id)
    if file is None or file.removed_at is not None:
        raise _not_found()
    if file.worker_id != reader.id:
        [permission] = _open_shares(db, FileShare.file_id == file.id, FileShare.shared_with == reader.id) or [None]
        owner = db.get(Profile, file.worker_id)
        if permission is None or owner.account_status != AccountStatus.ACTIVE.value:
            raise _not_found()
        permission.last_opened_at = utcnow()
        db.commit()
    return FileAddress(path=file.path, mime_type=file.mime_type)
