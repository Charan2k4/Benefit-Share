"""Salary management (M5) and working times.
Mirrors database/migrations/0004_salary.sql, 0007_household_links_schedules_messages.sql
and 0012_shared_records_and_consent.sql.

Amounts are Numeric(12, 2) and handled as Decimal in Python, never float.
"""

import uuid
from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    SmallInteger,
    Text,
    Time,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import RecordAction, in_list
from app.models.base import Base, TimestampMixin, utcnow, uuid_pk

Money = Numeric(12, 2, asdecimal=True)


def response_checks() -> tuple[CheckConstraint, ...]:
    """The rules for the columns of WorkerResponseMixin."""
    return (
        CheckConstraint(
            "worker_amount IS NULL OR (worker_status = 'disputed' AND worker_amount BETWEEN 0 AND 10000000)",
            name="worker_amount_valid",
        ),
        CheckConstraint("employer_reply IS NULL OR length(employer_reply) <= 500", name="reply_length"),
    )


class WorkerResponseMixin:
    """The worker can acknowledge or dispute every record the employer enters."""

    worker_status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")
    worker_note: Mapped[str | None] = mapped_column(Text)
    # "I got a different amount." The recorded amount never changes.
    worker_amount: Mapped[Decimal | None] = mapped_column(Money)
    worker_responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    employer_reply: Mapped[str | None] = mapped_column(Text)
    employer_replied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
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


class WorkSchedule(Base):
    """Agreed working days and times from `effective_from`. Append-only history."""

    __tablename__ = "work_schedules"
    __table_args__ = (
        CheckConstraint("grace_minutes BETWEEN 0 AND 120", name="grace_range"),
        Index("ix_work_schedules_employment", "employment_id", text("effective_from DESC"), text("created_at DESC")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False
    )
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    grace_minutes: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=15)
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    slots: Mapped[list["WorkScheduleSlot"]] = relationship(
        order_by="WorkScheduleSlot.start_time", cascade="all, delete-orphan", lazy="selectin"
    )


class WorkScheduleSlot(Base):
    """One visit: for example every Monday to Saturday from 8:00 to 11:00."""

    __tablename__ = "work_schedule_slots"
    __table_args__ = (
        UniqueConstraint("schedule_id", "weekdays", "start_time", name="uq_work_schedule_slots_start"),
        CheckConstraint("weekdays BETWEEN 1 AND 127", name="weekdays_range"),
        CheckConstraint("start_time <> end_time", name="times_differ"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    schedule_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("work_schedules.id", ondelete="CASCADE"), nullable=False
    )
    # Bit mask: Monday 1, Tuesday 2, Wednesday 4, Thursday 8, Friday 16, Saturday 32, Sunday 64.
    weekdays: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    # Earlier than start_time: the visit ends on the next day.
    end_time: Mapped[time] = mapped_column(Time, nullable=False)


class SalaryAdvance(WorkerResponseMixin, TimestampMixin, Base):
    __tablename__ = "salary_advances"
    __table_args__ = (
        UniqueConstraint("employment_id", "client_reference", name="uq_salary_advances_employment_client_reference"),
        UniqueConstraint("id", "employment_id", name="uq_salary_advances_id_employment"),
        CheckConstraint("amount > 0 AND amount <= 10000000", name="amount_range"),
        CheckConstraint("status IN ('outstanding', 'partially_recovered', 'recovered', 'waived')", name="status_valid"),
        CheckConstraint("(voided_at IS NULL) = (void_reason IS NULL)", name="void_consistency"),
        *response_checks(),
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
            "transaction_type IN ('salary_payment', 'advance_deduction', 'bonus', 'adjustment', 'overtime')",
            name="type_valid",
        ),
        CheckConstraint(
            "(transaction_type = 'salary_payment' AND amount > 0 AND payment_method IS NOT NULL"
            " AND advance_id IS NULL)"
            " OR (transaction_type = 'advance_deduction' AND amount > 0 AND payment_method IS NULL"
            " AND advance_id IS NOT NULL)"
            " OR (transaction_type = 'bonus' AND amount > 0 AND advance_id IS NULL AND reason IS NOT NULL)"
            " OR (transaction_type = 'adjustment' AND amount <> 0 AND payment_method IS NULL"
            " AND advance_id IS NULL AND reason IS NOT NULL)"
            " OR (transaction_type = 'overtime' AND amount > 0 AND payment_method IS NULL AND advance_id IS NULL)",
            name="type_rules",
        ),
        CheckConstraint(
            "(transaction_type = 'overtime') = (hours IS NOT NULL AND hourly_rate IS NOT NULL)"
            " AND (hours IS NULL) = (hourly_rate IS NULL)",
            name="overtime_fields",
        ),
        CheckConstraint(
            "hours IS NULL OR (hours > 0 AND hours <= 300 AND hourly_rate > 0"
            " AND amount = round(hours * hourly_rate, 2))",
            name="overtime_amount",
        ).ddl_if(dialect="postgresql"),
        CheckConstraint("(voided_at IS NULL) = (void_reason IS NULL)", name="void_consistency"),
        *response_checks(),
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
    # Overtime only: amount = hours x hourly_rate.
    hours: Mapped[Decimal | None] = mapped_column(Numeric(5, 2, asdecimal=True))
    hourly_rate: Mapped[Decimal | None] = mapped_column(Money)
    reason: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    client_reference: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))


class RecordEvent(Base):
    """The history of one payment or advance: recorded, confirmed, disputed, answered. Append-only."""

    __tablename__ = "record_events"
    __table_args__ = (
        CheckConstraint("(transaction_id IS NULL) <> (advance_id IS NULL)", name="one_record"),
        CheckConstraint(in_list("action", RecordAction), name="action_valid"),
        CheckConstraint("by_role IN ('worker', 'employer')", name="by_role_valid"),
        CheckConstraint("note IS NULL OR length(note) <= 500", name="note_length"),
        Index("ix_record_events_employment", "employment_id", "created_at"),
        Index("ix_record_events_transaction", "transaction_id"),
        Index("ix_record_events_advance", "advance_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False
    )
    transaction_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("salary_transactions.id", ondelete="CASCADE")
    )
    advance_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("salary_advances.id", ondelete="CASCADE"))
    action: Mapped[str] = mapped_column(Text, nullable=False)
    by_role: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[Decimal | None] = mapped_column(Money)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
