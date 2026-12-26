"""Employment Passport (M7). The worker makes the links; whoever has a link can read until it ends."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Path, status

from app.api.deps import DbSession, WorkerProfileDep
from app.schemas.passport import Passport, PassportChoice, PassportShareCreate, PassportShareCreated, PassportShareOut
from app.services import passport

worker_router = APIRouter(prefix="/worker/passport", tags=["employment passport"])
public_router = APIRouter(prefix="/passport", tags=["employment passport"])


@worker_router.get("", response_model=Passport)
def my_passport(profile: WorkerProfileDep, db: DbSession, salary: bool = False) -> Passport:
    """Everything the worker can choose from, with or without salary."""
    return passport.passport(db, profile, include_salary=salary)


@worker_router.post("/preview", response_model=Passport)
def preview_share(data: PassportChoice, profile: WorkerProfileDep, db: DbSession) -> Passport:
    """Exactly what a link with this choice would show. Nothing is shared yet."""
    return passport.preview(db, profile, data)


@worker_router.get("/shares", response_model=list[PassportShareOut])
def my_shares(profile: WorkerProfileDep, db: DbSession) -> list[PassportShareOut]:
    return passport.shares(db, profile)


@worker_router.post("/shares", response_model=PassportShareCreated, status_code=status.HTTP_201_CREATED)
def create_share(data: PassportShareCreate, profile: WorkerProfileDep, db: DbSession) -> PassportShareCreated:
    return passport.create_share(db, profile, data)


@worker_router.post("/shares/{share_id}/stop", status_code=status.HTTP_204_NO_CONTENT)
def stop_share(share_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    passport.stop_share(db, profile, share_id)


@public_router.get("/{token}", response_model=Passport)
def open_share(token: Annotated[str, Path(min_length=20, max_length=100)], db: DbSession) -> Passport:
    """No login. The token has 256 random bits, so it cannot be guessed."""
    return passport.open_share(db, token)
