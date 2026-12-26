"""User profiles.

The SQL migration additionally links profiles.id to auth.users(id) with
ON DELETE CASCADE. That foreign key lives only in SQL because the auth schema is
owned by Supabase, not by this application.
"""

import secrets
import uuid
from datetime import datetime, timedelta

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import get_settings
from app.core.constants import (
    SUPPORTED_LANGUAGES,
    TERMS_VERSION,
    AccountStatus,
    Role,
    VerificationStatus,
    in_list,
)
from app.models.base import Base, TimestampMixin, utcnow

# Unambiguous characters only (no 0/O, 1/I/L), so codes are easy to read aloud.
_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def generate_connection_code() -> str:
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(8))


def code_expiry() -> datetime | None:
    """When a Household Code made now stops working (None: never)."""
    days = get_settings().household_code_days
    return utcnow() + timedelta(days=days) if days else None


class Profile(TimestampMixin, Base):
    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint(in_list("role", Role), name="role_valid"),
        CheckConstraint(in_list("account_status", AccountStatus), name="account_status_valid"),
        CheckConstraint(in_list("preferred_language", SUPPORTED_LANGUAGES), name="preferred_language_valid"),
        CheckConstraint("length(full_name) BETWEEN 2 AND 100", name="full_name_length"),
        # Every account can be reached: by email, or by a number confirmed with an SMS code.
        CheckConstraint(
            "email IS NOT NULL OR phone_verified_at IS NOT NULL OR closed_at IS NOT NULL", name="contact_present"
        ),
        CheckConstraint("(terms_version IS NULL) = (terms_accepted_at IS NULL)", name="terms_consistency"),
        CheckConstraint("closed_at IS NULL OR account_status = 'deactivated'", name="closed_is_inactive"),
        # Lets worker_profiles / employer_profiles reference (id, role) so the
        # database itself guarantees a worker profile belongs to a worker.
        UniqueConstraint("id", "role", name="uq_profiles_id_role"),
        Index("uq_profiles_email", "email", unique=True),
        Index(
            "uq_profiles_verified_phone",
            "phone",
            unique=True,
            postgresql_where=text("phone_verified_at IS NOT NULL"),
            sqlite_where=text("phone_verified_at IS NOT NULL"),
        ),
        Index("ix_profiles_role", "role"),
        {"comment": "Application profile per Supabase auth user. role is assigned only by the backend."},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    # Somebody who logs in with a mobile number may have no email.
    email: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(Text)
    phone_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        comment="Set by the backend from auth.users after an SMS code was confirmed. Never set from user input.",
    )
    preferred_language: Mapped[str] = mapped_column(Text, nullable=False, default="en")
    role: Mapped[str] = mapped_column(Text, nullable=False)
    account_status: Mapped[str] = mapped_column(Text, nullable=False, default=AccountStatus.ACTIVE.value)
    # Which version of the terms and the privacy policy this person agreed to.
    terms_version: Mapped[str | None] = mapped_column(Text)
    terms_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The person closed the account: name, email and phone were removed.
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def phone_verified(self) -> bool:
        return self.phone_verified_at is not None

    @property
    def needs_terms(self) -> bool:
        """Not agreed yet, or agreed to an older text."""
        return self.terms_version != TERMS_VERSION

    worker_profile: Mapped["WorkerProfile | None"] = relationship(back_populates="profile", uselist=False)
    employer_profile: Mapped["EmployerProfile | None"] = relationship(back_populates="profile", uselist=False)


class WorkerProfile(TimestampMixin, Base):
    __tablename__ = "worker_profiles"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "role"], ["profiles.id", "profiles.role"], ondelete="CASCADE", name="fk_worker_profiles_profile"
        ),
        CheckConstraint("role = 'worker'", name="role_is_worker"),
        CheckConstraint(in_list("verification_status", VerificationStatus), name="verification_valid"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    role: Mapped[str] = mapped_column(Text, nullable=False, default=Role.WORKER.value)
    general_location: Mapped[str | None] = mapped_column(Text)
    profile_information: Mapped[str | None] = mapped_column(Text)
    verification_status: Mapped[str] = mapped_column(Text, nullable=False, default=VerificationStatus.UNVERIFIED.value)
    # Privacy choices of the worker.
    share_location: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    allow_invitations: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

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
    # The QR code and the WhatsApp link carry the same code, so all three stop together.
    connection_code_created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    connection_code_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        default=code_expiry,
        comment="The Household Code (also inside the QR code and the WhatsApp link) stops working then. "
        "Null: no end date.",
    )
    connection_code_revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    profile: Mapped[Profile] = relationship(back_populates="employer_profile")
