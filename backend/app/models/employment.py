"""Employment management (M4): connection requests, employments, notifications.

Mirrors database/migrations/0003_employment.sql.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JsonType, TimestampMixin, utcnow, uuid_pk


class ConnectionRequest(TimestampMixin, Base):
    __tablename__ = "connection_requests"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'approved', 'rejected', 'cancelled')", name="status_valid"),
        CheckConstraint("message IS NULL OR length(message) <= 500", name="message_length"),
        CheckConstraint("response_note IS NULL OR length(response_note) <= 500", name="response_note_length"),
        CheckConstraint("(status = 'pending') = (decided_at IS NULL)", name="decision_consistency"),
        # At most one pending request per worker and household.
        Index(
            "uq_connection_requests_one_pending",
            "worker_id",
            "employer_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
            sqlite_where=text("status = 'pending'"),
        ),
        Index("ix_connection_requests_employer_status", "employer_id", "status"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"), nullable=False, index=True
    )
    employer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employer_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")
    message: Mapped[str | None] = mapped_column(Text)
    response_note: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Employment(TimestampMixin, Base):
    __tablename__ = "employments"
    __table_args__ = (
        UniqueConstraint("connection_request_id", name="uq_employments_connection_request_id"),
        UniqueConstraint("id", "employer_id", name="uq_employments_id_employer"),
        CheckConstraint("status IN ('active', 'ended')", name="status_valid"),
        CheckConstraint("end_date IS NULL OR end_date >= start_date", name="end_after_start"),
        CheckConstraint("(status = 'ended') = (end_date IS NOT NULL)", name="end_date_matches_status"),
        CheckConstraint("length(work_description) BETWEEN 2 AND 300", name="work_description_length"),
        CheckConstraint("work_schedule IS NULL OR length(work_schedule) <= 300", name="work_schedule_length"),
        CheckConstraint("payment_day IS NULL OR payment_day BETWEEN 1 AND 31", name="payment_day_range"),
        CheckConstraint("ended_reason IS NULL OR length(ended_reason) <= 500", name="ended_reason_length"),
        # No duplicate ACTIVE relationship between the same worker and household.
        Index(
            "uq_employments_one_active",
            "worker_id",
            "employer_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
            sqlite_where=text("status = 'active'"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"), nullable=False, index=True
    )
    employer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employer_profiles.user_id", ondelete="CASCADE"), nullable=False, index=True
    )
    connection_request_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("connection_requests.id", ondelete="SET NULL")
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, default="active")
    work_description: Mapped[str] = mapped_column(Text, nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date | None] = mapped_column(Date)
    work_schedule: Mapped[str | None] = mapped_column(Text)
    payment_day: Mapped[int | None] = mapped_column(SmallInteger)
    employer_confirmed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        comment="When the employer last confirmed the employment details. Shown on the confirmation letter.",
    )
    worker_acknowledged_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        comment="When the worker confirmed the details. Reset whenever the employer changes the terms.",
    )
    ended_reason: Mapped[str | None] = mapped_column(Text)
    # Tell the household when the worker has not checked in on time.
    arrival_alerts: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint("code ~ '^[a-z_]{3,60}$'", name="code_format").ddl_if(dialect="postgresql"),
        Index("ix_notifications_user_created", "user_id", text("created_at DESC")),
        # A reminder is created once, however often the job runs.
        Index(
            "uq_notifications_dedupe",
            "user_id",
            "dedupe_key",
            unique=True,
            postgresql_where=text("dedupe_key IS NOT NULL"),
            sqlite_where=text("dedupe_key IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    code: Mapped[str] = mapped_column(Text, nullable=False)
    params: Mapped[dict] = mapped_column(JsonType, nullable=False, default=dict)
    link: Mapped[str | None] = mapped_column(Text)
    dedupe_key: Mapped[str | None] = mapped_column(Text)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
