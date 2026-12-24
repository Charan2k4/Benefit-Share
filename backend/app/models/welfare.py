"""Government schemes, the worker's money plan and Employment Passport links (M7).

Mirrors database/migrations/0009_schemes_money_plan_passport.sql. Everything
about a worker in this file is private to that worker.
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
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import (
    SUPPORTED_LANGUAGES,
    DocumentKind,
    ExpenseCategory,
    IncomeCategory,
    SchemeCategory,
    WelfareStatus,
    in_list,
)
from app.models.base import Base, JsonType, OptionalJson, TimestampMixin, utcnow, uuid_pk

Money = Numeric(12, 2, asdecimal=True)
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
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    official_url: Mapped[str] = mapped_column(Text, nullable=False)
    apply_url: Mapped[str | None] = mapped_column(Text)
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
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    worker_id: Mapped[uuid.UUID] = _worker_id()
    scheme_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("welfare_schemes.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(Text, nullable=False)
    applied_on: Mapped[date | None] = mapped_column(Date)
    note: Mapped[str | None] = mapped_column(Text)


class WorkerDocument(TimestampMixin, Base):
    """The worker has this paper. Never a copy, never the number on it."""

    __tablename__ = "worker_documents"
    __table_args__ = (CheckConstraint(in_list("kind", DocumentKind), name="kind_valid"),)

    worker_id: Mapped[uuid.UUID] = _worker_id(primary_key=True)
    kind: Mapped[str] = mapped_column(Text, primary_key=True)
    valid_until: Mapped[date | None] = mapped_column(Date)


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
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    views: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
