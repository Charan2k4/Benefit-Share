"""Residential societies: administrators, invitations, buildings, homes, who works where, and checks.
Mirrors database/migrations/0001_initial_schema.sql, 0011_society_management.sql and 0014_roles_and_office_helpers.sql.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.constants import (
    CheckKind,
    HelperStatus,
    HomeWorkerStatus,
    MembershipRole,
    MembershipStatus,
    SocietyHomeStatus,
    in_list,
)
from app.models.base import Base, TimestampMixin, utcnow, uuid_pk


class Society(TimestampMixin, Base):
    __tablename__ = "societies"
    __table_args__ = (
        CheckConstraint("length(society_name) BETWEEN 2 AND 150", name="society_name_length"),
        Index("uq_societies_name_city", func.lower(text("society_name")), func.lower(text("city")), unique=True),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    society_name: Mapped[str] = mapped_column(Text, nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str] = mapped_column(Text, nullable=False)
    state: Mapped[str] = mapped_column(Text, nullable=False)


class SocietyMember(TimestampMixin, Base):
    __tablename__ = "society_members"
    __table_args__ = (
        UniqueConstraint("society_id", "user_id", name="uq_society_members_society_user"),
        CheckConstraint(
            "membership_role IN ({})".format(", ".join(f"'{r.value}'" for r in MembershipRole)),
            name="membership_role_valid",
        ),
        CheckConstraint(
            "status IN ({})".format(", ".join(f"'{s.value}'" for s in MembershipStatus)), name="status_valid"
        ),
        # A society admin manages exactly one society in this version.
        Index(
            "uq_society_members_one_admin_society",
            "user_id",
            unique=True,
            postgresql_where=text("membership_role = 'admin'"),
            sqlite_where=text("membership_role = 'admin'"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    society_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("societies.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    membership_role: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=MembershipStatus.ACTIVE.value)


class SocietyInvitation(Base):
    __tablename__ = "society_invitations"

    id: Mapped[uuid.UUID] = uuid_pk()
    society_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("societies.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Only a SHA-256 hash of the token is stored; the token itself is shown once.
    invitation_token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    invited_email: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    used_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


_OPEN_HELPER = text("status IN ('invited', 'pending', 'active')")
_WORKING_HELPER = text("status IN ('pending', 'active')")


class SocietyHelper(TimestampMixin, Base):
    """An office helper: the invitation, and what became of it."""

    __tablename__ = "society_helpers"
    __table_args__ = (
        CheckConstraint(in_list("status", HelperStatus), name="status_valid"),
        CheckConstraint("length(invited_name) BETWEEN 2 AND 100", name="invited_name_length"),
        CheckConstraint("decision_note IS NULL OR length(decision_note) <= 500", name="note_length"),
        CheckConstraint(
            "(status <> 'invited' OR user_id IS NULL) AND (status NOT IN ('pending', 'active') OR user_id IS NOT NULL)",
            name="user_consistency",
        ),
        CheckConstraint(
            "status NOT IN ('active', 'rejected', 'revoked') OR decided_at IS NOT NULL", name="decision_consistency"
        ),
        Index(
            "uq_society_helpers_one_open_invitation",
            "society_id",
            "invited_email",
            unique=True,
            postgresql_where=_OPEN_HELPER,
            sqlite_where=_OPEN_HELPER,
        ),
        Index(
            "uq_society_helpers_one_society",
            "user_id",
            unique=True,
            postgresql_where=_WORKING_HELPER,
            sqlite_where=_WORKING_HELPER,
        ),
        Index("ix_society_helpers_user_id", "user_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    society_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("societies.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    invited_name: Mapped[str] = mapped_column(Text, nullable=False)
    invited_email: Mapped[str] = mapped_column(Text, nullable=False)
    # Only a SHA-256 hash of the token is stored; the token itself is shown once.
    invitation_token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=HelperStatus.INVITED.value)
    can_homes: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    can_workers: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    can_report: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    invited_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(Text)


_OPEN_HOME = text("status IN ('waiting_society', 'waiting_household', 'confirmed')")
_OPEN_LINK = text("status IN ('waiting_worker', 'waiting_household', 'confirmed')")


class SocietyBuilding(TimestampMixin, Base):
    __tablename__ = "society_buildings"
    __table_args__ = (
        UniqueConstraint("id", "society_id", name="uq_society_buildings_id_society"),
        CheckConstraint("length(name) BETWEEN 1 AND 80", name="name_length"),
        Index("uq_society_buildings_name", "society_id", func.lower(text("name")), unique=True),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    society_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("societies.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)


class SocietyHousehold(TimestampMixin, Base):
    """A home that belongs to a society, wants to, or did."""

    __tablename__ = "society_households"
    __table_args__ = (
        ForeignKeyConstraint(
            ["building_id", "society_id"],
            ["society_buildings.id", "society_buildings.society_id"],
            name="fk_society_households_building",
        ),
        CheckConstraint("unit IS NULL OR length(unit) BETWEEN 1 AND 40", name="unit_length"),
        CheckConstraint(in_list("status", SocietyHomeStatus), name="status_valid"),
        CheckConstraint(
            "status NOT IN ('confirmed', 'ended') OR confirmed_at IS NOT NULL", name="confirmed_consistency"
        ),
        CheckConstraint("(status IN ('declined', 'ended')) = (closed_at IS NOT NULL)", name="closed_consistency"),
        CheckConstraint(
            "(closed_by IS NULL) = (closed_at IS NULL) "
            "AND (closed_by IS NULL OR closed_by IN ('society', 'household'))",
            name="closed_by_valid",
        ),
        Index(
            "uq_society_households_one_open",
            "employer_id",
            unique=True,
            postgresql_where=_OPEN_HOME,
            sqlite_where=_OPEN_HOME,
        ),
        Index("ix_society_households_society_id", "society_id", "status"),
        Index("ix_society_households_building_id", "building_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    society_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("societies.id", ondelete="CASCADE"), nullable=False)
    employer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employer_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    building_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    unit: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_by: Mapped[str | None] = mapped_column(Text)


class SocietyHomeWorker(TimestampMixin, Base):
    """Says "this worker works in this home", once the worker and the household have both said so."""

    __tablename__ = "society_home_workers"
    __table_args__ = (
        CheckConstraint(in_list("status", HomeWorkerStatus), name="status_valid"),
        CheckConstraint("status <> 'confirmed' OR confirmed_at IS NOT NULL", name="confirmed_consistency"),
        CheckConstraint("(status IN ('declined', 'ended')) = (closed_at IS NOT NULL)", name="closed_consistency"),
        CheckConstraint(
            "(closed_by IS NULL) = (closed_at IS NULL) "
            "AND (closed_by IS NULL OR closed_by IN ('society', 'household', 'worker'))",
            name="closed_by_valid",
        ),
        Index(
            "uq_society_home_workers_one_open",
            "household_id",
            "roster_id",
            unique=True,
            postgresql_where=_OPEN_LINK,
            sqlite_where=_OPEN_LINK,
        ),
        Index("ix_society_home_workers_roster_id", "roster_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    household_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("society_households.id", ondelete="CASCADE"), nullable=False
    )
    roster_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("organisation_workers.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, default=HomeWorkerStatus.WAITING_WORKER.value)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_by: Mapped[str | None] = mapped_column(Text)


class WorkerCheck(TimestampMixin, Base):
    """What a society checked about a worker on its list. Cancelled, never edited."""

    __tablename__ = "worker_checks"
    __table_args__ = (
        CheckConstraint(in_list("kind", CheckKind), name="kind_valid"),
        CheckConstraint("valid_until IS NULL OR valid_until >= checked_on", name="valid_until_order"),
        CheckConstraint("note IS NULL OR length(note) <= 300", name="note_length"),
        CheckConstraint("(voided_at IS NULL) = (void_reason IS NULL)", name="void_consistency"),
        CheckConstraint("void_reason IS NULL OR length(void_reason) BETWEEN 2 AND 500", name="void_reason_length"),
        Index("ix_worker_checks_roster_id", "roster_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    roster_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("organisation_workers.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    checked_on: Mapped[date] = mapped_column(Date, nullable=False)
    valid_until: Mapped[date | None] = mapped_column(Date)
    note: Mapped[str | None] = mapped_column(Text)
    recorded_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    void_reason: Mapped[str | None] = mapped_column(Text)
