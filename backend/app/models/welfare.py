"""Government schemes, the worker's money plan and Employment Passport links (M7).

Mirrors database/migrations/0009_schemes_money_plan_passport.sql and
0012_shared_records_and_consent.sql. Everything about a worker in this file is
private to that worker, unless they share it.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import (
    FILE_KINDS,
    FILE_TYPES,
    MAX_FILE_BYTES,
    SUPPORTED_LANGUAGES,
    ApplyAt,
    DocumentKind,
    ExpenseCategory,
    IncomeCategory,
    SchemeCategory,
    WelfareStatus,
    in_list,
)
from app.models.base import Base, JsonType, OptionalJson, TimestampMixin, utcnow, uuid_pk

Money = Numeric(12, 2, asdecimal=True)
_IN_USE = text("revoked_at IS NULL")
_ENTRY_CATEGORIES = (
    f"(kind = 'expense' AND {in_list('category', ExpenseCategory)})"
    f" OR (kind = 'income' AND {in_list('category', IncomeCategory)})"
)


def _worker_id(**options) -> Mapped[uuid.UUID]:
    return mapped_column(
        Uuid, ForeignKey("worker_profiles.user_id", ondelete="CASCADE"), **{"nullable": False, **options}
    )


# --------------------------------------------------------------------------- schemes
class WelfareScheme(TimestampMixin, Base):
    """One government scheme. Filled from app/data/welfare_schemes.json by `load-schemes`."""

    __tablename__ = "welfare_schemes"
    __table_args__ = (
        UniqueConstraint("slug", name="uq_welfare_schemes_slug"),
        CheckConstraint("slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'", name="slug_format").ddl_if(dialect="postgresql"),
        CheckConstraint(in_list("category", SchemeCategory), name="category_valid"),
        CheckConstraint(
            "official_url LIKE 'https://%' AND (apply_url IS NULL OR apply_url LIKE 'https://%')", name="urls_secure"
        ),
        CheckConstraint(f"apply_at IS NULL OR {in_list('apply_at', ApplyAt)}", name="apply_at_valid"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    official_url: Mapped[str] = mapped_column(Text, nullable=False)
    apply_url: Mapped[str | None] = mapped_column(Text)
    apply_at: Mapped[str | None] = mapped_column(Text)
    phones: Mapped[list[str]] = mapped_column(JsonType, nullable=False)
    sources: Mapped[list[str]] = mapped_column(JsonType, nullable=False)
    last_verified_on: Mapped[date] = mapped_column(Date, nullable=False)
    needs_check: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # One rule (or null) for each text in `conditions`; see services/eligibility.py.
    rules: Mapped[list[dict | None]] = mapped_column(JsonType, nullable=False)
    have_rule: Mapped[dict | None] = mapped_column(OptionalJson)
    # One DocumentKind (or null) for each text in `documents`.
    document_kinds: Mapped[list[str | None]] = mapped_column(JsonType, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    texts: Mapped[list["WelfareSchemeText"]] = relationship(cascade="all, delete-orphan", lazy="selectin")


class WelfareSchemeText(Base):
    __tablename__ = "welfare_scheme_texts"
    __table_args__ = (
        CheckConstraint(in_list("language", SUPPORTED_LANGUAGES), name="language_valid"),
        CheckConstraint("length(name) BETWEEN 2 AND 120", name="name_length"),
    )

    scheme_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("welfare_schemes.id", ondelete="CASCADE"), primary_key=True
    )
    language: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    official_name: Mapped[str] = mapped_column(Text, nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    benefits: Mapped[list[str]] = mapped_column(JsonType, nullable=False)
    conditions: Mapped[list[str]] = mapped_column(JsonType, nullable=False)
    documents: Mapped[list[str]] = mapped_column(JsonType, nullable=False)
    steps: Mapped[list[str]] = mapped_column(JsonType, nullable=False)
    notes: Mapped[list[str]] = mapped_column(JsonType, nullable=False)
    check_note: Mapped[str | None] = mapped_column(Text)


class EligibilityAnswers(TimestampMixin, Base):
    __tablename__ = "eligibility_answers"

    worker_id: Mapped[uuid.UUID] = _worker_id(primary_key=True)
    answers: Mapped[dict] = mapped_column(JsonType, nullable=False)


class WelfareApplication(TimestampMixin, Base):
    __tablename__ = "welfare_applications"
    __table_args__ = (
        UniqueConstraint("worker_id", "scheme_id", name="uq_welfare_applications_worker_scheme"),
        CheckConstraint(in_list("status", WelfareStatus), name="status_valid"),
        CheckConstraint("status <> 'planned' OR applied_on IS NULL", name="planned_has_no_date"),
        CheckConstraint("note IS NULL OR length(note) <= 300", name="note_length"),
        Index(
            "ix_welfare_applications_follow_up",
            "follow_up_on",
            postgresql_where=text("follow_up_on IS NOT NULL"),
            sqlite_where=text("follow_up_on IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = _worker_id()
    scheme_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("welfare_schemes.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(Text, nullable=False)
    applied_on: Mapped[date | None] = mapped_column(Date)
    note: Mapped[str | None] = mapped_column(Text)
    # The worker wants to be reminded on this day.
    follow_up_on: Mapped[date | None] = mapped_column(Date)


class WorkerDocument(TimestampMixin, Base):
    """The worker has this paper. Never a copy, never the number on it."""

    __tablename__ = "worker_documents"
    __table_args__ = (CheckConstraint(in_list("kind", DocumentKind), name="kind_valid"),)

    worker_id: Mapped[uuid.UUID] = _worker_id(primary_key=True)
    kind: Mapped[str] = mapped_column(Text, primary_key=True)
    valid_until: Mapped[date | None] = mapped_column(Date)


class WorkerFile(Base):
    """A copy of a paper in the private storage bucket. Added only by the worker."""

    __tablename__ = "worker_files"
    __table_args__ = (
        UniqueConstraint("path", name="uq_worker_files_path"),
        UniqueConstraint("id", "worker_id", name="uq_worker_files_id_worker"),
        CheckConstraint(in_list("kind", FILE_KINDS), name="kind_valid"),
        CheckConstraint(in_list("mime_type", FILE_TYPES), name="mime_type_valid"),
        CheckConstraint(f"size_bytes BETWEEN 1 AND {MAX_FILE_BYTES}", name="size_range"),
        CheckConstraint("path LIKE worker_id::text || '/%'", name="path_owner").ddl_if(dialect="postgresql"),
        Index("ix_worker_files_worker", "worker_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = _worker_id()
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    path: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class FileShare(Base):
    """The worker lets one person open one copy, until they take it back."""

    __tablename__ = "file_shares"
    __table_args__ = (
        CheckConstraint("(match_id IS NULL) <> (recipient_id IS NULL)", name="one_reason"),
        Index("ix_file_shares_file", "file_id"),
        Index("ix_file_shares_shared_with", "shared_with", postgresql_where=_IN_USE, sqlite_where=_IN_USE),
        Index(
            "uq_file_shares_one_open",
            "file_id",
            "shared_with",
            unique=True,
            postgresql_where=_IN_USE,
            sqlite_where=_IN_USE,
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    file_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("worker_files.id", ondelete="CASCADE"), nullable=False)
    match_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("volunteer_matches.id", ondelete="CASCADE"))
    recipient_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("assistance_recipients.id", ondelete="CASCADE")
    )
    shared_with: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


# --------------------------------------------------------------------------- money plan
class MoneyEntry(TimestampMixin, Base):
    """An expense, or money from outside the app, that the worker wrote down."""

    __tablename__ = "money_entries"
    __table_args__ = (
        UniqueConstraint("worker_id", "client_reference", name="uq_money_entries_client_reference"),
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint(_ENTRY_CATEGORIES, name="category_valid"),
        CheckConstraint("note IS NULL OR length(note) <= 200", name="note_length"),
        Index("ix_money_entries_worker_date", "worker_id", "entry_date"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = _worker_id()
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    entry_date: Mapped[date] = mapped_column(Date, nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    client_reference: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)


class SavingsGoal(TimestampMixin, Base):
    __tablename__ = "savings_goals"
    __table_args__ = (
        UniqueConstraint("id", "worker_id", name="uq_savings_goals_id_worker"),
        CheckConstraint("length(name) BETWEEN 2 AND 60", name="name_length"),
        CheckConstraint("target_amount > 0", name="target_positive"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = _worker_id(index=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    target_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    target_date: Mapped[date | None] = mapped_column(Date)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SavingsEntry(Base):
    """More than zero: put aside. Less than zero: taken out."""

    __tablename__ = "savings_entries"
    __table_args__ = (
        ForeignKeyConstraint(
            ["goal_id", "worker_id"],
            ["savings_goals.id", "savings_goals.worker_id"],
            name="fk_savings_entries_goal",
            ondelete="CASCADE",
        ),
        UniqueConstraint("worker_id", "client_reference", name="uq_savings_entries_client_reference"),
        CheckConstraint("amount <> 0", name="amount_not_zero"),
        Index("ix_savings_entries_worker_date", "worker_id", "entry_date"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = _worker_id()
    goal_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    entry_date: Mapped[date] = mapped_column(Date, nullable=False)
    client_reference: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


# --------------------------------------------------------------------------- Employment Passport
class PassportShare(Base):
    """A link that shows the worker's Employment Passport until it ends or is switched off."""

    __tablename__ = "passport_shares"
    __table_args__ = (
        UniqueConstraint("token_hash", name="uq_passport_shares_token_hash"),
        CheckConstraint("shared_with IS NULL OR length(shared_with) <= 100", name="shared_with_length"),
        CheckConstraint("views >= 0", name="views_range"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = _worker_id(index=True)
    token_hash: Mapped[str] = mapped_column(Text, nullable=False)
    shared_with: Mapped[str | None] = mapped_column(Text)
    includes_salary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Exactly what the worker chose. Null: a link made before there was a choice.
    sections: Mapped[list[str] | None] = mapped_column(OptionalJson)
    jobs: Mapped[list[str] | None] = mapped_column(OptionalJson)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    views: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
