"""Copies of papers in private storage (M7 and M8)."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.constants import FILE_KINDS
from app.schemas.common import StrictModel

FileKind = Literal[FILE_KINDS]


class SharedFile(BaseModel):
    """For the person a copy was shared with. Opening it is written down for the worker."""

    id: uuid.UUID
    kind: FileKind
    shared_at: datetime


class FileAdd(StrictModel):
    """After the phone has put the file into the private storage."""

    path: Annotated[str, Field(pattern=r"^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$")]
    kind: FileKind


class FilePermission(StrictModel):
    """Exactly one person: a volunteer who helps now, or a household that was asked for help."""

    match_id: uuid.UUID | None = None
    recipient_id: uuid.UUID | None = None


class FileShareOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    reason: Literal["volunteer", "household"]
    created_at: datetime
    revoked_at: datetime | None
    last_opened_at: datetime | None


class FileReader(BaseModel):
    """Somebody the worker can share a copy with right now."""

    name: str
    reason: Literal["volunteer", "household"]
    match_id: uuid.UUID | None = None
    recipient_id: uuid.UUID | None = None


class WorkerFileOut(BaseModel):
    id: uuid.UUID
    kind: FileKind
    mime_type: str
    size_bytes: int
    created_at: datetime
    shares: list[FileShareOut]  # who can open it, and who could


class FilesHome(BaseModel):
    files: list[WorkerFileOut]
    readers: list[FileReader]


class FileAddress(BaseModel):
    """Where the file is in the private storage. The storage checks the permission again."""

    path: str
    mime_type: str
