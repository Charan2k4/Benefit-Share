"""Queries for connection requests and employments.

Every list query is filtered by the caller's own id (worker_id or employer_id).
Callers never pass someone else's id: the endpoints take it from the
authenticated profile.
"""

import uuid

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.core.constants import ConnectionRequestStatus, EmploymentStatus
from app.models import (
    ConnectionRequest,
    EmployerProfile,
    Employment,
    Profile,
    SalaryArrangement,
    Society,
    WorkerProfile,
)

WorkerParty = tuple[Profile, WorkerProfile]
EmployerParty = tuple[Profile, EmployerProfile, Society | None]


class EmploymentRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    # ------------------------------------------------------------------ parties
    def employer_by_code(self, code: str) -> EmployerParty | None:
        row = self._db.execute(
            select(Profile, EmployerProfile, Society)
            .join(EmployerProfile, EmployerProfile.user_id == Profile.id)
            .outerjoin(Society, Society.id == EmployerProfile.society_id)
            .where(EmployerProfile.connection_code == code)
        ).first()
        return (row[0], row[1], row[2]) if row else None

    def employer_party(self, employer_id: uuid.UUID) -> EmployerParty:
        row = self._db.execute(
            select(Profile, EmployerProfile, Society)
            .join(EmployerProfile, EmployerProfile.user_id == Profile.id)
            .outerjoin(Society, Society.id == EmployerProfile.society_id)
            .where(Profile.id == employer_id)
        ).one()
        return row[0], row[1], row[2]

    def worker_party(self, worker_id: uuid.UUID) -> WorkerParty:
        row = self._db.execute(
            select(Profile, WorkerProfile)
            .join(WorkerProfile, WorkerProfile.user_id == Profile.id)
            .where(Profile.id == worker_id)
        ).one()
        return row[0], row[1]

    def code_in_use(self, code: str) -> bool:
        return self._db.scalar(select(exists().where(EmployerProfile.connection_code == code))) or False

    # ------------------------------------------------------------------ requests
    def get_request(self, request_id: uuid.UUID, *, lock: bool = False) -> ConnectionRequest | None:
        statement = select(ConnectionRequest).where(ConnectionRequest.id == request_id)
        if lock:
            statement = statement.with_for_update()
        return self._db.scalar(statement)

    def pending_request_exists(self, worker_id: uuid.UUID, employer_id: uuid.UUID) -> bool:
        return (
            self._db.scalar(
                select(
                    exists().where(
                        ConnectionRequest.worker_id == worker_id,
                        ConnectionRequest.employer_id == employer_id,
                        ConnectionRequest.status == ConnectionRequestStatus.PENDING.value,
                    )
                )
            )
            or False
        )

    def requests_for_worker(self, worker_id: uuid.UUID) -> list[ConnectionRequest]:
        return list(
            self._db.scalars(
                select(ConnectionRequest)
                .where(ConnectionRequest.worker_id == worker_id)
                .order_by(ConnectionRequest.created_at.desc())
                .limit(50)
            )
        )

    def requests_for_employer(self, employer_id: uuid.UUID, status: str | None) -> list[ConnectionRequest]:
        statement = select(ConnectionRequest).where(ConnectionRequest.employer_id == employer_id)
        if status:
            statement = statement.where(ConnectionRequest.status == status)
        return list(self._db.scalars(statement.order_by(ConnectionRequest.created_at.desc()).limit(50)))

    def employment_id_for_request(self, request_id: uuid.UUID) -> uuid.UUID | None:
        return self._db.scalar(select(Employment.id).where(Employment.connection_request_id == request_id))

    # ------------------------------------------------------------------ employments
    def get_employment(self, employment_id: uuid.UUID, *, lock: bool = False) -> Employment | None:
        statement = select(Employment).where(Employment.id == employment_id)
        if lock:
            # Serialises money writes per employment (no-op on SQLite in tests).
            statement = statement.with_for_update()
        return self._db.scalar(statement)

    def active_employment_exists(self, worker_id: uuid.UUID, employer_id: uuid.UUID) -> bool:
        return (
            self._db.scalar(
                select(
                    exists().where(
                        Employment.worker_id == worker_id,
                        Employment.employer_id == employer_id,
                        Employment.status == EmploymentStatus.ACTIVE.value,
                    )
                )
            )
            or False
        )

    def employments_for_worker(self, worker_id: uuid.UUID) -> list[Employment]:
        return list(
            self._db.scalars(
                select(Employment)
                .where(Employment.worker_id == worker_id)
                .order_by(Employment.status, Employment.start_date.desc())
            )
        )

    def employments_for_employer(self, employer_id: uuid.UUID) -> list[Employment]:
        return list(
            self._db.scalars(
                select(Employment)
                .where(Employment.employer_id == employer_id)
                .order_by(Employment.status, Employment.start_date.desc())
            )
        )

    def arrangements(self, employment_id: uuid.UUID) -> list[SalaryArrangement]:
        """Salary history, newest effective month first (ties: newest row first)."""
        return list(
            self._db.scalars(
                select(SalaryArrangement)
                .where(SalaryArrangement.employment_id == employment_id)
                .order_by(SalaryArrangement.effective_from.desc(), SalaryArrangement.created_at.desc())
            )
        )
