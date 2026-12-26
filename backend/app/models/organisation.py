"""Organisations that work with domestic workers: applications to join, staffing
agencies, the workers on an agency's or society's list, and placements.
Mirrors database/migrations/0006_accounts_and_agencies.sql and 0012_shared_records_and_consent.sql.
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
    SmallInteger,
    Text,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.constants import ApplicationStatus, OrganisationKind, PlacementStatus, Role, RosterStatus, in_list
from app.models.base import Base, TimestampMixin, uuid_pk

_OPEN_ROSTER = text("status IN ('invited', 'active')")
_OPEN_PLACEMENT = text("status IN ('proposed', 'accepted', 'active', 'on_leave')")


class OrganisationApplication(TimestampMixin, Base):
    """A society or an agency asks to join. The operator approves it (app/cli.py)."""

    __tablename__ = "organisation_applications"
    __table_args__ = (
        CheckConstraint(in_list("kind", OrganisationKind), name="kind_valid"),
        CheckConstraint(in_list("status", ApplicationStatus), name="status_valid"),
        CheckConstraint("(status = 'pending') = (decided_at IS NULL)", name="decision_consistency"),
        CheckConstraint("kind <> 'society' OR (address IS NOT NULL AND state IS NOT NULL)", name="society_details"),
        Index(
            "uq_organisation_applications_one_pending",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
            sqlite_where=text("status = 'pending'"),
        ),
        Index("ix_organisation_applications_status", "status", "created_at"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    # auth.users.id (the foreign key lives in SQL only, like profiles.id).
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default=ApplicationStatus.PENDING.value)
    applicant_name: Mapped[str] = mapped_column(Text, nullable=False)
    applicant_email: Mapped[str | None] = mapped_column(Text)
    contact_phone: Mapped[str] = mapped_column(Text, nullable=False)
    preferred_language: Mapped[str] = mapped_column(Text, nullable=False, default="en")
    organisation_name: Mapped[str] = mapped_column(Text, nullable=False)
    address: Mapped[str | None] = mapped_column(Text)
    city: Mapped[str] = mapped_column(Text, nullable=False)
    state: Mapped[str | None] = mapped_column(Text)
    service_areas: Mapped[str | None] = mapped_column(Text)
    gst_number: Mapped[str | None] = mapped_column(Text)
    message: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(Text)


class AgencyProfile(TimestampMixin, Base):
    __tablename__ = "agency_profiles"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "role"], ["profiles.id", "profiles.role"], ondelete="CASCADE", name="fk_agency_profiles_profile"
        ),
        CheckConstraint("role = 'staffing_agency'", name="role_is_agency"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    role: Mapped[str] = mapped_column(Text, nullable=False, default=Role.STAFFING_AGENCY.value)
    company_name: Mapped[str] = mapped_column(Text, nullable=False)
    contact_person: Mapped[str] = mapped_column(Text, nullable=False)
    contact_phone: Mapped[str | None] = mapped_column(Text)  # empty only after the account was closed
    city: Mapped[str] = mapped_column(Text, nullable=False)
    gst_number: Mapped[str | None] = mapped_column(Text)


class AgencyServiceArea(Base):
    __tablename__ = "agency_service_areas"

    agency_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("agency_profiles.user_id", ondelete="CASCADE"), primary_key=True
    )
    area: Mapped[str] = mapped_column(Text, primary_key=True)


class OrganisationWorker(TimestampMixin, Base):
    """One person on the list of an agency or a society (exactly one of the two)."""

    __tablename__ = "organisation_workers"
    __table_args__ = (
        CheckConstraint("(agency_id IS NULL) <> (society_id IS NULL)", name="one_organisation"),
        CheckConstraint("relationship IN ('worker', 'housekeeping_staff')", name="relationship_valid"),
        CheckConstraint("relationship = 'worker' OR society_id IS NOT NULL", name="staff_only_for_society"),
        CheckConstraint(in_list("status", RosterStatus), name="status_valid"),
        CheckConstraint("status <> 'active' OR worker_id IS NOT NULL", name="active_has_worker"),
        CheckConstraint("(status = 'ended') = (ended_at IS NOT NULL)", name="ended_consistency"),
        CheckConstraint("phone IS NOT NULL OR status IN ('ended', 'declined')", name="phone_present"),
        Index(
            "uq_organisation_workers_open_agency",
            "agency_id",
            "phone",
            unique=True,
            postgresql_where=_OPEN_ROSTER,
            sqlite_where=_OPEN_ROSTER,
        ),
        Index(
            "uq_organisation_workers_open_society",
            "society_id",
            "phone",
            unique=True,
            postgresql_where=_OPEN_ROSTER,
            sqlite_where=_OPEN_ROSTER,
        ),
        Index("ix_organisation_workers_worker", "worker_id"),
        Index("ix_organisation_workers_phone", "phone"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    agency_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("agency_profiles.user_id", ondelete="CASCADE"))
    society_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("societies.id", ondelete="CASCADE"))
    relationship: Mapped[str] = mapped_column(Text, nullable=False, default="worker")
    phone: Mapped[str | None] = mapped_column(Text)  # empty only after the worker closed the account
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    worker_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(Text, nullable=False, default=RosterStatus.INVITED.value)
    job_title: Mapped[str | None] = mapped_column(Text)
    start_date: Mapped[date | None] = mapped_column(Date)
    work_schedule: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    invited_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_by: Mapped[str | None] = mapped_column(Text)
    end_reason: Mapped[str | None] = mapped_column(Text)


class Placement(TimestampMixin, Base):
    __tablename__ = "placements"
    __table_args__ = (
        CheckConstraint(in_list("status", PlacementStatus), name="status_valid"),
        # Nobody can be placed without having accepted.
        CheckConstraint(
            "status IN ('proposed', 'declined', 'cancelled') OR worker_accepted_at IS NOT NULL", name="worker_accepted"
        ),
        CheckConstraint("status NOT IN ('active', 'on_leave') OR activated_at IS NOT NULL", name="active_has_date"),
        CheckConstraint(
            "(status IN ('replaced', 'ended', 'declined', 'cancelled')) = (closed_at IS NOT NULL)",
            name="closed_consistency",
        ),
        CheckConstraint(
            "leave_until IS NULL OR (leave_from IS NOT NULL AND leave_until >= leave_from)", name="leave_dates"
        ),
        CheckConstraint("work_days IS NULL OR work_days BETWEEN 1 AND 127", name="work_days_range"),
        CheckConstraint("stand_in_until IS NULL OR stand_in", name="stand_in_dates"),
        Index(
            "uq_placements_one_open",
            "worker_id",
            "employer_id",
            unique=True,
            postgresql_where=_OPEN_PLACEMENT,
            sqlite_where=_OPEN_PLACEMENT,
        ),
        Index("ix_placements_agency_status", "agency_id", "status"),
        Index("ix_placements_worker", "worker_id"),
        Index("ix_placements_employer", "employer_id"),
        Index("ix_placements_connection_request", "connection_request_id"),
        Index("ix_placements_employment", "employment_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    agency_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("agency_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    roster_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("organisation_workers.id", ondelete="CASCADE"), nullable=False
    )
    worker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    employer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("employer_profiles.user_id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, default=PlacementStatus.PROPOSED.value)
    work_description: Mapped[str] = mapped_column(Text, nullable=False)
    work_schedule: Mapped[str | None] = mapped_column(Text)
    # The days as the agency planned them (bit mask, Monday 1 to Sunday 64).
    work_days: Mapped[int | None] = mapped_column(SmallInteger)
    start_date: Mapped[date | None] = mapped_column(Date)
    message: Mapped[str | None] = mapped_column(Text)
    connection_request_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("connection_requests.id", ondelete="SET NULL")
    )
    employment_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("employments.id", ondelete="SET NULL"))
    replaces_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("placements.id", ondelete="SET NULL"))
    # Only until the worker who is on leave comes back.
    stand_in: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    stand_in_until: Mapped[date | None] = mapped_column(Date)
    worker_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    leave_from: Mapped[date | None] = mapped_column(Date)
    leave_until: Mapped[date | None] = mapped_column(Date)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    close_reason: Mapped[str | None] = mapped_column(Text)


class ReplacementRequest(TimestampMixin, Base):
    __tablename__ = "replacement_requests"
    __table_args__ = (
        CheckConstraint("status IN ('open', 'filled', 'cancelled', 'closed')", name="status_valid"),
        CheckConstraint("(status = 'open') = (closed_at IS NULL)", name="closed_consistency"),
        CheckConstraint("requested_by IN ('household', 'agency')", name="requested_by_valid"),
        CheckConstraint(
            "needed_until IS NULL OR (needed_from IS NOT NULL AND needed_until >= needed_from)", name="needed_dates"
        ),
        Index(
            "uq_replacement_requests_one_open",
            "placement_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
            sqlite_where=text("status = 'open'"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    placement_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("placements.id", ondelete="CASCADE"), nullable=False
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    requested_by: Mapped[str] = mapped_column(Text, nullable=False, default="household")
    needed_from: Mapped[date | None] = mapped_column(Date)
    needed_until: Mapped[date | None] = mapped_column(Date)
    stand_in: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="open")
    filled_placement_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("placements.id", ondelete="SET NULL")
    )
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    close_note: Mapped[str | None] = mapped_column(Text)
