"""Salary management (M5). Mirrors database/migrations/0004_salary.sql.

Amounts are Numeric(12, 2) and handled as Decimal in Python, never float.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, utcnow, uuid_pk

Money = Numeric(12, 2, asdecimal=True)


class WorkerResponseMixin:
    """The worker can acknowledge or dispute every record the employer enters."""

    worker_status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")
    worker_note: Mapped[str | None] = mapped_column(Text)
    worker_responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    void_reason: Mapped[str | None] = mapped_column(Text)


class SalaryArrangement(Base):
    """Agreed monthly salary from `effective_from`. Append-only history."""

    __tablename__ = "salary_arrangements"
    __table_args__ = (
        CheckConstraint("monthly_amount > 0 AND monthly_amount <= 10000000", name="amount_range"),
        Index(
            "ix_salary_arrangements_employment",
            "employment_id",
            text("effective_from DESC"),
            text("created_at DESC"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False
    )
    monthly_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class SalaryAdvance(WorkerResponseMixin, TimestampMixin, Base):
    __tablename__ = "salary_advances"
    __table_args__ = (
        UniqueConstraint("employment_id", "client_reference", name="uq_salary_advances_employment_client_reference"),
        UniqueConstraint("id", "employment_id", name="uq_salary_advances_id_employment"),
        CheckConstraint("amount > 0 AND amount <= 10000000", name="amount_range"),
        CheckConstraint("status IN ('outstanding', 'partially_recovered', 'recovered', 'waived')", name="status_valid"),
        CheckConstraint("(voided_at IS NULL) = (void_reason IS NULL)", name="void_consistency"),
        Index("ix_salary_advances_employment", "employment_id", text("given_on DESC")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False
    )
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    given_on: Mapped[date] = mapped_column(Date, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="outstanding")
    client_reference: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))


class SalaryTransaction(WorkerResponseMixin, TimestampMixin, Base):
    __tablename__ = "salary_transactions"
    __table_args__ = (
        UniqueConstraint(
            "employment_id", "client_reference", name="uq_salary_transactions_employment_client_reference"
        ),
        ForeignKeyConstraint(
            ["advance_id", "employment_id"],
            ["salary_advances.id", "salary_advances.employment_id"],
            name="fk_salary_transactions_advance",
        ),
        CheckConstraint(
            "transaction_type IN ('salary_payment', 'advance_deduction', 'bonus', 'adjustment')", name="type_valid"
        ),
        CheckConstraint(
            "(transaction_type = 'salary_payment' AND amount > 0 AND payment_method IS NOT NULL"
            " AND advance_id IS NULL)"
            " OR (transaction_type = 'advance_deduction' AND amount > 0 AND payment_method IS NULL"
            " AND advance_id IS NOT NULL)"
            " OR (transaction_type = 'bonus' AND amount > 0 AND advance_id IS NULL AND reason IS NOT NULL)"
            " OR (transaction_type = 'adjustment' AND amount <> 0 AND payment_method IS NULL"
            " AND advance_id IS NULL AND reason IS NOT NULL)",
            name="type_rules",
        ),
        CheckConstraint("(voided_at IS NULL) = (void_reason IS NULL)", name="void_consistency"),
        # An advance can be deducted at most once per salary month.
        Index(
            "uq_salary_transactions_advance_once_per_month",
            "advance_id",
            "period_month",
            unique=True,
            postgresql_where=text("transaction_type = 'advance_deduction' AND voided_at IS NULL"),
            sqlite_where=text("transaction_type = 'advance_deduction' AND voided_at IS NULL"),
        ),
        Index("ix_salary_transactions_employment_period", "employment_id", "period_month"),
        Index("ix_salary_transactions_advance", "advance_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False
    )
    transaction_type: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    period_month: Mapped[date] = mapped_column(Date, nullable=False)
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False)
    payment_method: Mapped[str | None] = mapped_column(Text)
    advance_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    reason: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    client_reference: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
