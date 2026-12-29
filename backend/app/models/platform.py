"""Cross-cutting records: audit history, account recovery, rate limits and messages.
Mirrors database/migrations/0006_accounts_and_agencies.sql, 0007_household_links_schedules_messages.sql
and 0012_shared_records_and_consent.sql.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.constants import DeliveryStatus, MessageChannel, in_list
from app.models.base import Base, JsonType, TimestampMixin, utcnow, uuid_pk


class AuditLog(Base):
    """Append-only: a database trigger refuses updates and deletes."""

    __tablename__ = "audit_logs"
    __table_args__ = (
        CheckConstraint("action ~ '^[a-z_]{3,60}$'", name="action_format").ddl_if(dialect="postgresql"),
        Index("ix_audit_logs_organisation", "organisation_id", text("created_at DESC")),
        Index("ix_audit_logs_entity", "entity_type", "entity_id"),
        Index("ix_audit_logs_actor", "actor_role", text("created_at DESC")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    # Plain ids, no foreign keys: history must not change when a user is removed.
    actor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    actor_role: Mapped[str] = mapped_column(Text, nullable=False)
    organisation_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    entity_type: Mapped[str] = mapped_column(Text, nullable=False)
    entity_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    details: Mapped[dict] = mapped_column(JsonType, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AccountRecoveryRequest(TimestampMixin, Base):
    """A worker lost their old number and signed in with a new one."""

    __tablename__ = "account_recovery_requests"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'approved', 'rejected', 'withdrawn')", name="status_valid"),
        CheckConstraint("(status = 'pending') = (decided_at IS NULL)", name="decision_consistency"),
        Index(
            "uq_account_recovery_requests_one_pending",
            "requester_user_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
            sqlite_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    requester_user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    new_phone: Mapped[str] = mapped_column(Text, nullable=False)
    old_phone: Mapped[str] = mapped_column(Text, nullable=False)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")
    profile_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(Text)


class RateLimit(Base):
    __tablename__ = "rate_limits"
    __table_args__ = (CheckConstraint("hits > 0", name="hits_positive"),)

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    hits: Mapped[int] = mapped_column(Integer, nullable=False)


class NotificationPreference(TimestampMixin, Base):
    """What a user wants to receive outside the app. No row, or no date: nothing.

    The four topics count for WhatsApp and SMS.
    """

    __tablename__ = "notification_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    whatsapp_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sms_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    whatsapp_work: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    whatsapp_money: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    whatsapp_leave: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    whatsapp_help: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class MessageDelivery(TimestampMixin, Base):
    """One WhatsApp message or SMS and what the provider reported about it."""

    __tablename__ = "message_deliveries"
    __table_args__ = (
        UniqueConstraint("notification_id", "channel", name="uq_message_deliveries_notification"),
        CheckConstraint(in_list("channel", MessageChannel), name="channel_valid"),
        CheckConstraint(in_list("status", DeliveryStatus), name="status_valid"),
        # Nothing may be called sent without the id that the provider returned for it.
        CheckConstraint(
            "status NOT IN ('sent', 'delivered', 'read') OR provider_message_id IS NOT NULL", name="sent_has_proof"
        ),
        Index(
            "ix_message_deliveries_queue",
            "next_attempt_at",
            postgresql_where=text("status = 'queued'"),
            sqlite_where=text("status = 'queued'"),
        ),
        Index(
            "uq_message_deliveries_provider_id",
            "provider_message_id",
            unique=True,
            postgresql_where=text("provider_message_id IS NOT NULL"),
            sqlite_where=text("provider_message_id IS NOT NULL"),
        ),
        Index("ix_message_deliveries_user", "user_id", text("created_at DESC")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    notification_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False
    )
    channel: Mapped[str] = mapped_column(Text, nullable=False, default="whatsapp")
    template: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=DeliveryStatus.QUEUED.value)
    attempts: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    provider_message_id: Mapped[str | None] = mapped_column(Text)
    error_code: Mapped[str | None] = mapped_column(Text)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AccountDeletionRequest(TimestampMixin, Base):
    """Somebody wants to close their account. Until `scheduled_for` they can change their mind."""

    __tablename__ = "account_deletion_requests"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'cancelled', 'done')", name="status_valid"),
        CheckConstraint("(status = 'pending') = (finished_at IS NULL)", name="finished_consistency"),
        Index(
            "uq_account_deletion_requests_one_pending",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
            sqlite_where=text("status = 'pending'"),
        ),
        Index(
            "ix_account_deletion_requests_due",
            "scheduled_for",
            postgresql_where=text("status = 'pending'"),
            sqlite_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")
    scheduled_for: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    problem: Mapped[str | None] = mapped_column(Text)
