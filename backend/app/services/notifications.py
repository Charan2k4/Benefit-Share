"""In-app notifications.

Notifications are stored as a `code` plus small `params` (names, amounts,
months). The frontend translates the code, so a message appears in the
reader's own language. They are added to the caller's session and committed
together with the change they describe.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import Notification


def notify(db: Session, user_id: uuid.UUID, code: str, params: dict | None = None, link: str | None = None) -> None:
    db.add(Notification(user_id=user_id, code=code, params=params or {}, link=link))


def list_for(db: Session, user_id: uuid.UUID, limit: int = 30) -> tuple[int, list[Notification]]:
    unread = db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
    )
    items = db.scalars(
        select(Notification)
        .where(Notification.user_id == user_id)
        .order_by(Notification.created_at.desc())
        .limit(limit)
    )
    return int(unread or 0), list(items)


def mark_read(db: Session, user_id: uuid.UUID, notification_id: uuid.UUID | None = None) -> None:
    """Mark one (or, without an id, all) of the caller's notifications as read."""
    statement = update(Notification).where(Notification.user_id == user_id, Notification.read_at.is_(None))
    if notification_id is not None:
        statement = statement.where(Notification.id == notification_id)
    db.execute(statement.values(read_at=datetime.now(UTC)).execution_options(synchronize_session=False))
    db.commit()
