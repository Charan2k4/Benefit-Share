"""Help with money (from households) and with papers (from volunteers), M8.
Mirrors database/migrations/0010_assistance_volunteers.sql and 0012_shared_records_and_consent.sql.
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
    SmallInteger,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import (
    AssistanceKind,
    AssistancePurpose,
    MatchStatus,
    PaperHelpKind,
    PaperHelpStatus,
    PaymentMethod,
    VolunteerStatus,
    WorkerResponse,
    in_list,
)
from app.models.base import Base, JsonType, TimestampMixin, utcnow, uuid_pk
from app.models.salary import Money, WorkerResponseMixin, response_checks

_AMOUNT = "amount > 0 AND amount <= 10000000"
_PLEDGE_OPEN = text("closed_at IS NULL")
_MATCH_OPEN = text("status IN ('offered', 'accepted')")
_MATCH_ACCEPTED = text("status = 'accepted'")


# --------------------------------------------------------------------------- money
class AssistanceRequest(TimestampMixin, Base):
    """A worker asks chosen households for help with money."""

    __tablename__ = "assistance_requests"
    __table_args__ = (
        UniqueConstraint("worker_id", "client_reference", name="uq_assistance_requests_client_reference"),
        CheckConstraint(in_list("purpose", AssistancePurpose), name="purpose_valid"),
        CheckConstraint(_AMOUNT, name="amount_range"),
        CheckConstraint("message IS NULL OR length(message) <= 500", name="message_length"),
        CheckConstraint("status IN ('draft', 'open', 'closed')", name="status_valid"),
        CheckConstraint("(status = 'closed') = (closed_at IS NOT NULL)", name="closed_consistency"),
        CheckConstraint(in_list("kind", AssistanceKind), name="kind_valid"),
        CheckConstraint("status = 'draft' OR kind = 'other' OR amount IS NOT NULL", name="amount_present"),
        CheckConstraint("(status = 'draft') = (shared_at IS NULL)", name="shared_consistency"),
        CheckConstraint("repay_plan IS NULL OR (kind = 'loan' AND length(repay_plan) <= 300)", name="repay_plan_valid"),
        Index("ix_assistance_requests_worker_id", "worker_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(Text, nullable=False, default=AssistanceKind.GIFT.value)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[Decimal | None] = mapped_column(Money)
    repay_plan: Mapped[str | None] = mapped_column(Text)
    message: Mapped[str | None] = mapped_column(Text)
    needed_by: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="open")
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The jobs a draft is meant for. Those homes cannot see it until it is shared.
    draft_homes: Mapped[list[str]] = mapped_column(JsonType, nullable=False, default=list)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    client_reference: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)

    recipients: Mapped[list["AssistanceRecipient"]] = relationship(
        back_populates="request", order_by="AssistanceRecipient.created_at", lazy="selectin"
    )


class AssistanceRecipient(TimestampMixin, Base):
    """One household that was asked."""

    __tablename__ = "assistance_recipients"
    __table_args__ = (
        UniqueConstraint("request_id", "employer_id", name="uq_assistance_recipients_request_employer"),
        Index("ix_assistance_recipients_employer_id", "employer_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("assistance_requests.id", ondelete="CASCADE"), nullable=False
    )
    employer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employer_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    declined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    request: Mapped[AssistanceRequest] = relationship(back_populates="recipients")
    pledges: Mapped[list["AssistancePledge"]] = relationship(order_by="AssistancePledge.created_at", lazy="selectin")
    contributions: Mapped[list["AssistanceContribution"]] = relationship(
        order_by="AssistanceContribution.given_on, AssistanceContribution.created_at", lazy="selectin"
    )


class AssistancePledge(Base):
    """A voluntary promise. A new one closes the old one."""

    __tablename__ = "assistance_pledges"
    __table_args__ = (
        UniqueConstraint("id", "recipient_id", name="uq_assistance_pledges_id_recipient"),
        CheckConstraint(_AMOUNT, name="amount_range"),
        CheckConstraint("amount IS NOT NULL OR note IS NOT NULL", name="has_content"),
        CheckConstraint("note IS NULL OR length(note) <= 300", name="note_length"),
        Index("ix_assistance_pledges_recipient_id", "recipient_id"),
        Index(
            "uq_assistance_pledges_one_open",
            "recipient_id",
            unique=True,
            postgresql_where=_PLEDGE_OPEN,
            sqlite_where=_PLEDGE_OPEN,
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    recipient_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("assistance_recipients.id", ondelete="CASCADE"), nullable=False
    )
    amount: Mapped[Decimal | None] = mapped_column(Money)
    note: Mapped[str | None] = mapped_column(Text)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AssistanceContribution(WorkerResponseMixin, TimestampMixin, Base):
    """Money a household really gave. Never part of the salary."""

    __tablename__ = "assistance_contributions"
    __table_args__ = (
        ForeignKeyConstraint(
            ["pledge_id", "recipient_id"],
            ["assistance_pledges.id", "assistance_pledges.recipient_id"],
            ondelete="CASCADE",
            name="fk_assistance_contributions_pledge",
        ),
        UniqueConstraint("recipient_id", "client_reference", name="uq_assistance_contributions_client_reference"),
        CheckConstraint(_AMOUNT, name="amount_range"),
        CheckConstraint(in_list("payment_method", PaymentMethod), name="method_valid"),
        CheckConstraint("note IS NULL OR length(note) <= 300", name="note_length"),
        CheckConstraint(in_list("worker_status", WorkerResponse), name="worker_status_valid"),
        CheckConstraint("(voided_at IS NULL) = (void_reason IS NULL)", name="void_consistency"),
        *response_checks(),
        Index("ix_assistance_contributions_pledge_id", "pledge_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    recipient_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("assistance_recipients.id", ondelete="CASCADE"), nullable=False
    )
    pledge_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    given_on: Mapped[date] = mapped_column(Date, nullable=False)
    payment_method: Mapped[str] = mapped_column(Text, nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    client_reference: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)


# --------------------------------------------------------------------------- volunteers
class VolunteerProfile(TimestampMixin, Base):
    """Somebody of any role who offers to help workers with papers."""

    __tablename__ = "volunteer_profiles"
    __table_args__ = (
        CheckConstraint(in_list("status", VolunteerStatus), name="status_valid"),
        CheckConstraint("(status = 'pending') = (decided_at IS NULL)", name="decision_consistency"),
        CheckConstraint("contact_phone ~ '^\\+[1-9][0-9]{7,14}$'", name="phone_format").ddl_if(dialect="postgresql"),
        CheckConstraint("length(city) BETWEEN 2 AND 100", name="city_length"),
        CheckConstraint("times BETWEEN 1 AND 63", name="times_range"),
        CheckConstraint("about IS NULL OR length(about) <= 300", name="about_length"),
        Index("ix_volunteer_profiles_status", "status"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=VolunteerStatus.PENDING.value)
    contact_phone: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str] = mapped_column(Text, nullable=False)
    times: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    about: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_reason: Mapped[str | None] = mapped_column(Text)

    skills: Mapped[list["VolunteerSkill"]] = relationship(cascade="all, delete-orphan", lazy="selectin")
    areas: Mapped[list["VolunteerArea"]] = relationship(cascade="all, delete-orphan", lazy="selectin")


class VolunteerSkill(Base):
    __tablename__ = "volunteer_skills"
    __table_args__ = (
        CheckConstraint(in_list("kind", PaperHelpKind), name="kind_valid"),
        Index("ix_volunteer_skills_kind", "kind"),
    )

    volunteer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("volunteer_profiles.user_id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(Text, primary_key=True)


class VolunteerArea(Base):
    __tablename__ = "volunteer_areas"
    __table_args__ = (CheckConstraint("length(area) BETWEEN 2 AND 80", name="area_length"),)

    volunteer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("volunteer_profiles.user_id", ondelete="CASCADE"), primary_key=True
    )
    area: Mapped[str] = mapped_column(Text, primary_key=True)


class PaperHelpRequest(TimestampMixin, Base):
    """A worker needs help with papers or forms."""

    __tablename__ = "paper_help_requests"
    __table_args__ = (
        CheckConstraint(in_list("kind", PaperHelpKind), name="kind_valid"),
        CheckConstraint("details IS NULL OR length(details) <= 500", name="details_length"),
        CheckConstraint("length(city) BETWEEN 2 AND 100", name="city_length"),
        CheckConstraint("area IS NULL OR length(area) BETWEEN 1 AND 80", name="area_length"),
        CheckConstraint("times BETWEEN 0 AND 63", name="times_range"),
        CheckConstraint(in_list("status", PaperHelpStatus), name="status_valid"),
        CheckConstraint("(status IN ('done', 'cancelled')) = (closed_at IS NOT NULL)", name="closed_consistency"),
        Index("ix_paper_help_requests_worker_id", "worker_id"),
        Index("ix_paper_help_requests_status_kind", "status", "kind"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[str | None] = mapped_column(Text)
    city: Mapped[str] = mapped_column(Text, nullable=False)
    area: Mapped[str | None] = mapped_column(Text)
    times: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=PaperHelpStatus.OPEN.value)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    matches: Mapped[list["VolunteerMatch"]] = relationship(
        back_populates="request", order_by="VolunteerMatch.created_at", lazy="selectin"
    )


class VolunteerMatch(TimestampMixin, Base):
    """A volunteer offers to help with one request; the worker decides."""

    __tablename__ = "volunteer_matches"
    __table_args__ = (
        CheckConstraint(in_list("status", MatchStatus), name="status_valid"),
        CheckConstraint("(status IN ('offered', 'accepted')) = (closed_at IS NULL)", name="closed_consistency"),
        CheckConstraint("message IS NULL OR length(message) <= 300", name="message_length"),
        CheckConstraint("close_reason IS NULL OR length(close_reason) <= 300", name="close_reason_length"),
        Index(
            "uq_volunteer_matches_open_offer",
            "request_id",
            "volunteer_id",
            unique=True,
            postgresql_where=_MATCH_OPEN,
            sqlite_where=_MATCH_OPEN,
        ),
        Index(
            "uq_volunteer_matches_one_accepted",
            "request_id",
            unique=True,
            postgresql_where=_MATCH_ACCEPTED,
            sqlite_where=_MATCH_ACCEPTED,
        ),
        Index("ix_volunteer_matches_volunteer_id", "volunteer_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("paper_help_requests.id", ondelete="CASCADE"), nullable=False
    )
    volunteer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("volunteer_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, default=MatchStatus.OFFERED.value)
    message: Mapped[str | None] = mapped_column(Text)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    close_reason: Mapped[str | None] = mapped_column(Text)

    request: Mapped[PaperHelpRequest] = relationship(back_populates="matches")
