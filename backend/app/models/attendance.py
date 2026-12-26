"""Attendance, leave and household holidays (M6).

Mirrors database/migrations/0008_attendance_leave_holidays.sql.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Text,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import (
    AttendanceAction,
    AttendanceSource,
    AttendanceStatus,
    LeaveReason,
    LeaveStatus,
    in_list,
)
from app.models.base import Base, TimestampMixin, utcnow, uuid_pk

_OPEN = text("check_out_at IS NULL AND status = 'pending'")
_WAITING = text("status = 'pending'")


class AttendanceRecord(TimestampMixin, Base):
    """One visit the worker checked in for. The household confirms or disputes it."""

    __tablename__ = "attendance_records"
    __table_args__ = (
        CheckConstraint(in_list("source", AttendanceSource), name="source_valid"),
        CheckConstraint(in_list("status", AttendanceStatus), name="status_valid"),
        CheckConstraint(
            "check_out_at IS NULL OR (check_out_at > check_in_at"
            " AND check_out_at <= check_in_at + interval '24 hours')",
            name="times_in_order",
        ).ddl_if(dialect="postgresql"),
        CheckConstraint("check_out_at IS NOT NULL OR status IN ('pending', 'cancelled')", name="answer_after_end"),
        CheckConstraint(
            "(status IN ('confirmed', 'disputed')) = (decided_at IS NOT NULL)", name="decision_consistency"
        ),
        CheckConstraint("status <> 'disputed' OR employer_note IS NOT NULL", name="dispute_has_reason"),
        CheckConstraint("worker_note IS NULL OR length(worker_note) <= 300", name="worker_note_length"),
        CheckConstraint("employer_note IS NULL OR length(employer_note) <= 300", name="employer_note_length"),
        Index("ix_attendance_records_employment_date", "employment_id", "work_date"),
        # Nobody can be checked in twice at the same household.
        Index(
            "uq_attendance_records_one_open", "employment_id", unique=True, postgresql_where=_OPEN, sqlite_where=_OPEN
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False
    )
    work_date: Mapped[date] = mapped_column(Date, nullable=False)
    check_in_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    check_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source: Mapped[str] = mapped_column(Text, nullable=False, default=AttendanceSource.CHECK_IN.value)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=AttendanceStatus.PENDING.value)
    worker_note: Mapped[str | None] = mapped_column(Text)
    employer_note: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))

    changes: Mapped[list["AttendanceChange"]] = relationship(
        order_by="AttendanceChange.created_at", cascade="all, delete-orphan", lazy="selectin"
    )


class AttendanceChange(Base):
    """One step in the life of a record, with the times as they were afterwards."""

    __tablename__ = "attendance_changes"
    __table_args__ = (
        CheckConstraint(in_list("action", AttendanceAction), name="action_valid"),
        CheckConstraint("note IS NULL OR length(note) <= 300", name="note_length"),
        Index("ix_attendance_changes_record", "record_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    record_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("attendance_records.id", ondelete="CASCADE"), nullable=False
    )
    action: Mapped[str] = mapped_column(Text, nullable=False)
    check_in_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    check_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)
    changed_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class LeaveRequest(TimestampMixin, Base):
    """Asked separately at every household."""

    __tablename__ = "leave_requests"
    __table_args__ = (
        CheckConstraint(in_list("status", LeaveStatus), name="status_valid"),
        CheckConstraint("end_date >= start_date AND end_date < start_date + 90", name="dates_valid").ddl_if(
            dialect="postgresql"
        ),
        CheckConstraint("(status = 'pending') = (decided_at IS NULL)", name="decision_consistency"),
        CheckConstraint("reason IS NULL OR length(reason) <= 300", name="reason_length"),
        CheckConstraint(f"reason_kind IS NULL OR {in_list('reason_kind', LeaveReason)}", name="reason_kind_valid"),
        CheckConstraint("response_note IS NULL OR length(response_note) <= 300", name="response_note_length"),
        Index("ix_leave_requests_employment", "employment_id", "start_date"),
        Index("ix_leave_requests_waiting", "employment_id", postgresql_where=_WAITING, sqlite_where=_WAITING),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employments.id", ondelete="CASCADE"), nullable=False
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    # What the worker tapped, and what they wrote. Both can be left out.
    reason_kind: Mapped[str | None] = mapped_column(Text)
    reason: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=LeaveStatus.PENDING.value)
    response_note: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class HouseholdHoliday(TimestampMixin, Base):
    """Days on which a household needs nobody (employment_id null) or one worker less."""

    __tablename__ = "household_holidays"
    __table_args__ = (
        ForeignKeyConstraint(
            ["employment_id", "employer_id"],
            ["employments.id", "employments.employer_id"],
            name="fk_household_holidays_employment",
            ondelete="CASCADE",
        ),
        CheckConstraint("end_date >= start_date AND end_date < start_date + 90", name="dates_valid").ddl_if(
            dialect="postgresql"
        ),
        CheckConstraint("length(title) BETWEEN 2 AND 100", name="title_length"),
        Index("ix_household_holidays_employer", "employer_id", "start_date"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    employer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employer_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    employment_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
