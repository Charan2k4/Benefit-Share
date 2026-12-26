"""Employment management (M4): connection requests, employments, notifications.

Mirrors database/migrations/0003_employment.sql and 0012_shared_records_and_consent.sql.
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

from app.core.constants import (
    EmploymentField,
    EndedBy,
    ProposalStatus,
    QuestionStatus,
    QuestionTopic,
    in_list,
)
from app.models.base import Base, JsonType, OptionalJson, TimestampMixin, utcnow, uuid_pk

_BOTH_SIDES = ("worker", "employer")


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
        CheckConstraint(f"ended_by IS NULL OR {in_list('ended_by', EndedBy)}", name="ended_by_valid"),
        CheckConstraint(
            "status = 'ended' OR (ended_at IS NULL AND ended_by IS NULL AND end_confirmed_at IS NULL)",
            name="ended_details",
        ),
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
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_by: Mapped[str | None] = mapped_column(Text)
    # The other side agreed with the last day of work.
    end_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The money and the open points as they were when the work ended.
    closing_summary: Mapped[dict | None] = mapped_column(OptionalJson)


def _employment_id() -> Mapped[uuid.UUID]:
    return mapped_column(Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False)


class EmploymentLetter(Base):
    """An employment letter exactly as it was created. A change makes a new one."""

    __tablename__ = "employment_letters"
    __table_args__ = (Index("ix_employment_letters_employment", "employment_id", text("issued_at DESC")),)

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = _employment_id()
    content: Mapped[dict] = mapped_column(JsonType, nullable=False)
    issued_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EmploymentChange(Base):
    """The old and the new value of one corrected detail. Append-only."""

    __tablename__ = "employment_changes"
    __table_args__ = (
        CheckConstraint(in_list("field", EmploymentField), name="field_valid"),
        CheckConstraint(in_list("changed_by", _BOTH_SIDES), name="changed_by_valid"),
        Index("ix_employment_changes_employment", "employment_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = _employment_id()
    field: Mapped[str] = mapped_column(Text, nullable=False)
    old_value: Mapped[str | None] = mapped_column(Text)
    new_value: Mapped[str | None] = mapped_column(Text)
    changed_by: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EmploymentQuestion(TimestampMixin, Base):
    """The worker says that a detail is not right; the household corrects or keeps it."""

    __tablename__ = "employment_questions"
    __table_args__ = (
        CheckConstraint(in_list("topic", QuestionTopic), name="topic_valid"),
        CheckConstraint(in_list("status", QuestionStatus), name="status_valid"),
        CheckConstraint("(status = 'open') = (closed_at IS NULL)", name="closed_consistency"),
        CheckConstraint("message IS NOT NULL OR suggested_value IS NOT NULL", name="has_content"),
        CheckConstraint(
            "(message IS NULL OR length(message) <= 500)"
            " AND (suggested_value IS NULL OR length(suggested_value) <= 200)"
            " AND (answer IS NULL OR length(answer) <= 500)",
            name="text_lengths",
        ),
        Index("ix_employment_questions_employment", "employment_id", "created_at"),
        Index(
            "uq_employment_questions_one_open",
            "employment_id",
            "topic",
            unique=True,
            postgresql_where=text("status = 'open'"),
            sqlite_where=text("status = 'open'"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = _employment_id()
    topic: Mapped[str] = mapped_column(Text, nullable=False)
    message: Mapped[str | None] = mapped_column(Text)
    suggested_value: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=QuestionStatus.OPEN.value)
    answer: Mapped[str | None] = mapped_column(Text)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PastJob(Base):
    """Earlier work that the worker wrote down. Nobody else confirms it."""

    __tablename__ = "past_jobs"
    __table_args__ = (
        CheckConstraint(
            "extract(day from start_month) = 1 AND extract(day from end_month) = 1 AND end_month >= start_month",
            name="months_valid",
        ).ddl_if(dialect="postgresql"),
        CheckConstraint(
            "length(household) BETWEEN 2 AND 100 AND length(work_description) BETWEEN 2 AND 300"
            " AND (city IS NULL OR length(city) BETWEEN 2 AND 100)",
            name="text_lengths",
        ),
        Index("ix_past_jobs_worker", "worker_id", text("start_month DESC")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    household: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str | None] = mapped_column(Text)
    work_description: Mapped[str] = mapped_column(Text, nullable=False)
    start_month: Mapped[date] = mapped_column(Date, nullable=False)
    end_month: Mapped[date] = mapped_column(Date, nullable=False)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ScheduleChangeRequest(TimestampMixin, Base):
    """New working times that one side suggests. They count only after the other side agreed."""

    __tablename__ = "schedule_change_requests"
    __table_args__ = (
        CheckConstraint(in_list("proposed_by", _BOTH_SIDES), name="proposed_by_valid"),
        CheckConstraint(in_list("status", ProposalStatus), name="status_valid"),
        CheckConstraint("(status = 'pending') = (decided_at IS NULL)", name="decision_consistency"),
        CheckConstraint("grace_minutes BETWEEN 0 AND 120", name="grace_range"),
        CheckConstraint(
            "(note IS NULL OR length(note) <= 300) AND (answer IS NULL OR length(answer) <= 300)", name="text_lengths"
        ),
        Index("ix_schedule_change_requests_employment", "employment_id", text("created_at DESC")),
        Index(
            "uq_schedule_change_requests_one_pending",
            "employment_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
            sqlite_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = _employment_id()
    proposed_by: Mapped[str] = mapped_column(Text, nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    grace_minutes: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=15)
    # As in the API: [{"weekdays": [1, 2], "start_time": "08:00", "end_time": "11:00"}]
    slots: Mapped[list[dict]] = mapped_column(JsonType, nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=ProposalStatus.PENDING.value)
    answer: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    schedule_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("work_schedules.id", ondelete="SET NULL"))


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
