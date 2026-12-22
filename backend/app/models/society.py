"""Residential societies, their members and admin invitations."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, UniqueConstraint, Uuid, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.constants import MembershipRole, MembershipStatus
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
