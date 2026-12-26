"""Copies of papers: the worker's own list, permissions, and opening a copy."""

import uuid

from fastapi import APIRouter, status

from app.api.deps import CurrentProfile, DbSession, WorkerProfileDep
from app.schemas.files import FileAdd, FileAddress, FilePermission, FilesHome
from app.services import files

worker_router = APIRouter(prefix="/worker/files", tags=["copies of papers"])
router = APIRouter(prefix="/files", tags=["copies of papers"])


@worker_router.get("", response_model=FilesHome)
def my_files(profile: WorkerProfileDep, db: DbSession) -> FilesHome:
    return files.home(db, profile)


@worker_router.post("", response_model=FilesHome, status_code=status.HTTP_201_CREATED)
def add_file(data: FileAdd, profile: WorkerProfileDep, db: DbSession) -> FilesHome:
    """Register a copy that the phone has just put into the private storage."""
    return files.add(db, profile, data)


@worker_router.delete("/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_file(file_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    files.remove(db, profile, file_id)


@worker_router.post("/{file_id}/shares", response_model=FilesHome)
def allow_opening(file_id: uuid.UUID, data: FilePermission, profile: WorkerProfileDep, db: DbSession) -> FilesHome:
    """Let one person open this copy. Nothing is shared without this step."""
    return files.share(db, profile, file_id, data)


@worker_router.post("/{file_id}/shares/{share_id}/stop", response_model=FilesHome)
def stop_opening(file_id: uuid.UUID, share_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> FilesHome:
    return files.revoke(db, profile, file_id, share_id)


@router.post("/{file_id}/open", response_model=FileAddress)
def open_file(file_id: uuid.UUID, profile: CurrentProfile, db: DbSession) -> FileAddress:
    """Checks the permission and writes the opening down. The storage checks again."""
    return files.open_file(db, profile, file_id)
