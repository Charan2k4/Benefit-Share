"""User profiles.

The SQL migration additionally links profiles.id to auth.users(id) with
ON DELETE CASCADE. That foreign key lives only in SQL because the auth schema is
owned by Supabase, not by this application.
"""

import secrets
import uuid

from sqlalchemy import CheckConstraint, ForeignKeyConstraint, Index, SmallInteger, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import SUPPORTED_LANGUAGES, AccountStatus, Role, VerificationStatus
from app.models.base import Base, TimestampMixin


def _in(column: str, values) -> str:
    quoted = ", ".join(f"'{v}'" for v in values)
    return f"{column} IN ({quoted})"


# Unambiguous characters only (no 0/O, 1/I/L), so codes are easy to read aloud.
_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def generate_connection_code() -> str:
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(8))


class Profile(TimestampMixin, Base):
    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint(_in("role", [r.value for r in Role]), name="role_valid"),
        CheckConstraint(_in("account_status", [s.value for s in AccountStatus]), name="account_status_valid"),
        CheckConstraint(_in("preferred_language", SUPPORTED_LANGUAGES), name="preferred_language_valid"),
        CheckConstraint("length(full_name) BETWEEN 2 AND 100", name="full_name_length"),
        # Lets worker_profiles / employer_profiles reference (id, role) so the
        # database itself guarantees a worker profile belongs to a worker.
        UniqueConstraint("id", "role", name="uq_profiles_id_role"),
        Index("uq_profiles_email", "email", unique=True),
        Index("ix_profiles_role", "role"),
        {"comment": "Application profile per Supabase auth user. role is assigned only by the backend."},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    email: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[str | None] = mapped_column(Text)
    preferred_language: Mapped[str] = mapped_column(Text, nullable=False, default="en")
    role: Mapped[str] = mapped_column(Text, nullable=False)
    account_status: Mapped[str] = mapped_column(Text, nullable=False, default=AccountStatus.ACTIVE.value)

    worker_profile: Mapped["WorkerProfile | None"] = relationship(back_populates="profile", uselist=False)
    employer_profile: Mapped["EmployerProfile | None"] = relationship(back_populates="profile", uselist=False)


class WorkerProfile(TimestampMixin, Base):
    __tablename__ = "worker_profiles"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "role"], ["profiles.id", "profiles.role"], ondelete="CASCADE", name="fk_worker_profiles_profile"
        ),
        CheckConstraint("role = 'worker'", name="role_is_worker"),
        CheckConstraint(_in("verification_status", [s.value for s in VerificationStatus]), name="verification_valid"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    role: Mapped[str] = mapped_column(Text, nullable=False, default=Role.WORKER.value)
    general_location: Mapped[str | None] = mapped_column(Text)
    profile_information: Mapped[str | None] = mapped_column(Text)
    verification_status: Mapped[str] = mapped_column(Text, nullable=False, default=VerificationStatus.UNVERIFIED.value)

    profile: Mapped[Profile] = relationship(back_populates="worker_profile")


class EmployerProfile(TimestampMixin, Base):
    __tablename__ = "employer_profiles"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "role"],
            ["profiles.id", "profiles.role"],
            ondelete="CASCADE",
            name="fk_employer_profiles_profile",
        ),
        ForeignKeyConstraint(
            ["society_id"], ["societies.id"], ondelete="SET NULL", name="fk_employer_profiles_society"
        ),
        CheckConstraint("role = 'employer'", name="role_is_employer"),
        UniqueConstraint("connection_code", name="uq_employer_profiles_connection_code"),
        CheckConstraint("connection_code ~ '^[A-Z0-9]{8}$'", name="connection_code_format").ddl_if(
            dialect="postgresql"
        ),
        CheckConstraint(
            "household_name IS NULL OR length(household_name) BETWEEN 2 AND 100", name="household_name_length"
        ),
        CheckConstraint("household_size IS NULL OR household_size BETWEEN 1 AND 50", name="household_size_range"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    role: Mapped[str] = mapped_column(Text, nullable=False, default=Role.EMPLOYER.value)
    household_address: Mapped[str | None] = mapped_column(Text)
    society_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, index=True)
    additional_information: Mapped[str | None] = mapped_column(Text)
    # M4: an employer account is a household. These describe it.
    household_name: Mapped[str | None] = mapped_column(Text)
    household_size: Mapped[int | None] = mapped_column(SmallInteger)
    # Shared with a worker so they can send a connection request.
    connection_code: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default=generate_connection_code,
        comment="Short code the employer shares with a worker so the worker can send a connection request.",
    )

    profile: Mapped[Profile] = relationship(back_populates="employer_profile")
