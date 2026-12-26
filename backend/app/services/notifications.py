"""In-app notifications.

Notifications are stored as a `code` plus small `params` (names, amounts,
months). The frontend translates the code, so a message appears in the
reader's own language. They are added to the caller's session and committed
together with the change they describe.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import exists, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Notification
from app.schemas.notification import NotificationList, NotificationOut
from app.services import messaging


def notify(
    db: Session,
    user_id: uuid.UUID,
    code: str,
    params: dict | None = None,
    link: str | None = None,
    *,
    dedupe_key: str | None = None,
) -> None:
    """Add a message for the user (and queue it for WhatsApp if they asked for that).

    `dedupe_key` is for reminders: the database accepts each key once per user.
    """
    notification = Notification(
        id=uuid.uuid4(), user_id=user_id, code=code, params=params or {}, link=link, dedupe_key=dedupe_key
    )
    db.add(notification)
    messaging.queue(db, notification)


def notify_once(db: Session, user_id: uuid.UUID, code: str, params: dict, link: str, key: str) -> bool:
    """A message that is created once per `key`, however often this runs. Commits. True if it is new."""
    already = select(exists().where(Notification.user_id == user_id, Notification.dedupe_key == key))
    if db.scalar(already):
        return False
    notify(db, user_id, code, params, link, dedupe_key=key)
    try:
        db.commit()
    except IntegrityError:  # another server created it a moment ago
        db.rollback()
        return False
    return True


def unread_count(db: Session, user_id: uuid.UUID) -> int:
    count = db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
    )
    return int(count or 0)


def list_for(db: Session, user_id: uuid.UUID, limit: int = 20, offset: int = 0) -> NotificationList:
    """The user's messages, newest first, plus how many are unread."""
    items = db.scalars(
        select(Notification)
        .where(Notification.user_id == user_id)
        .order_by(Notification.created_at.desc(), Notification.id)
        .limit(limit)
        .offset(offset)
    )
    return NotificationList(
        unread=unread_count(db, user_id), items=[NotificationOut.model_validate(item) for item in items]
    )


def mark_read(db: Session, user_id: uuid.UUID, notification_id: uuid.UUID | None = None) -> None:
    """Mark one (or, without an id, all) of the caller's notifications as read."""
    statement = update(Notification).where(Notification.user_id == user_id, Notification.read_at.is_(None))
    if notification_id is not None:
        statement = statement.where(Notification.id == notification_id)
    db.execute(statement.values(read_at=datetime.now(UTC)).execution_options(synchronize_session=False))
    db.commit()
