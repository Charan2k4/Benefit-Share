"""Queries for salary records. Always scoped to one employment id that the
service has already checked the caller may access."""

import uuid

from sqlalchemy import exists, or_, select
from sqlalchemy.orm import Session

from app.models import SalaryAdvance, SalaryArrangement, SalaryTransaction


class SalaryRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def transactions(self, employment_id: uuid.UUID) -> list[SalaryTransaction]:
        return list(
            self._db.scalars(
                select(SalaryTransaction)
                .where(SalaryTransaction.employment_id == employment_id)
                .order_by(SalaryTransaction.transaction_date.desc(), SalaryTransaction.created_at.desc())
            )
        )

    def advances(self, employment_id: uuid.UUID) -> list[SalaryAdvance]:
        return list(
            self._db.scalars(
                select(SalaryAdvance)
                .where(SalaryAdvance.employment_id == employment_id)
                .order_by(SalaryAdvance.given_on.desc(), SalaryAdvance.created_at.desc())
            )
        )

    def transactions_for(self, employment_ids: list[uuid.UUID]) -> list[SalaryTransaction]:
        if not employment_ids:
            return []
        return list(
            self._db.scalars(select(SalaryTransaction).where(SalaryTransaction.employment_id.in_(employment_ids)))
        )

    def advances_for(self, employment_ids: list[uuid.UUID]) -> list[SalaryAdvance]:
        if not employment_ids:
            return []
        return list(self._db.scalars(select(SalaryAdvance).where(SalaryAdvance.employment_id.in_(employment_ids))))

    def arrangements_for(self, employment_ids: list[uuid.UUID]) -> list[SalaryArrangement]:
        if not employment_ids:
            return []
        return list(
            self._db.scalars(select(SalaryArrangement).where(SalaryArrangement.employment_id.in_(employment_ids)))
        )

    def transaction_by_reference(self, employment_id: uuid.UUID, reference: uuid.UUID) -> SalaryTransaction | None:
        return self._db.scalar(
            select(SalaryTransaction).where(
                SalaryTransaction.employment_id == employment_id, SalaryTransaction.client_reference == reference
            )
        )

    def advance_by_reference(self, employment_id: uuid.UUID, reference: uuid.UUID) -> SalaryAdvance | None:
        return self._db.scalar(
            select(SalaryAdvance).where(
                SalaryAdvance.employment_id == employment_id, SalaryAdvance.client_reference == reference
            )
        )

    def get_transaction(self, transaction_id: uuid.UUID) -> SalaryTransaction | None:
        return self._db.get(SalaryTransaction, transaction_id)

    def get_advance(self, advance_id: uuid.UUID) -> SalaryAdvance | None:
        return self._db.get(SalaryAdvance, advance_id)

    def has_money_records(self, employment_id: uuid.UUID) -> bool:
        return bool(
            self._db.scalar(
                select(
                    or_(
                        exists().where(SalaryTransaction.employment_id == employment_id),
                        exists().where(SalaryAdvance.employment_id == employment_id),
                    )
                )
            )
        )
