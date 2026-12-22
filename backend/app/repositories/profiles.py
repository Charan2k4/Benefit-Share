import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import EmployerProfile, Profile, WorkerProfile


class ProfileRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def get(self, user_id: uuid.UUID) -> Profile | None:
        return self._db.get(Profile, user_id)

    def exists_with_email(self, email: str) -> bool:
        return self._db.scalar(select(Profile.id).where(Profile.email == email)) is not None

    def get_worker(self, user_id: uuid.UUID) -> WorkerProfile | None:
        return self._db.get(WorkerProfile, user_id)

    def get_employer(self, user_id: uuid.UUID) -> EmployerProfile | None:
        return self._db.get(EmployerProfile, user_id)

    def add(self, *objects: object) -> None:
        self._db.add_all(objects)
