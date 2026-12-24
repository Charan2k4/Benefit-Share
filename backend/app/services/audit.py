"""Append-only history of what organisations and the operator did.

Entries are added to the caller's session, so an action and its history are
saved together or not at all. Details hold names only: never salaries, phone
numbers or other private values.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Profile

OPERATOR = "operator"


def record(
    db: Session,
    actor: Profile | None,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | None,
    *,
    organisation_id: uuid.UUID | None = None,
    **details: str | int | None,
) -> None:
    """`actor` is None when the platform operator acts through the command line."""
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            actor_role=actor.role if actor else OPERATOR,
            organisation_id=organisation_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
        )
    )


def history(db: Session, organisation_id: uuid.UUID, limit: int = 50, offset: int = 0) -> list[AuditLog]:
    return list(
        db.scalars(
            select(AuditLog)
            .where(AuditLog.organisation_id == organisation_id)
            .order_by(AuditLog.created_at.desc(), AuditLog.id)
            .limit(limit)
            .offset(offset)
        )
    )
