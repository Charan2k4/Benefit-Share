"""Limits how often one user can repeat an action that could be abused:
guessing Household Codes, inviting strangers, sending applications.

The counter lives in the database, so the limit holds across several backend
processes. One INSERT ... ON CONFLICT statement counts the attempt, which is
safe when two requests arrive at the same moment.
"""

import uuid
from datetime import timedelta

from sqlalchemy import case
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.core.errors import RateLimitedError
from app.models import RateLimit
from app.models.base import utcnow


def limit_action(db: Session, action: str, user_id: uuid.UUID, *, tries: int, minutes: int) -> None:
    """Count one attempt; raise 429 after `tries` attempts within `minutes`.

    Call it first in a service function: it commits, so that the attempt is
    counted even when the action itself fails.
    """
    now = utcnow()
    expired = RateLimit.window_start < now - timedelta(minutes=minutes)
    insert = postgresql_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    statement = insert(RateLimit).values(key=f"{action}:{user_id}", window_start=now, hits=1)
    statement = statement.on_conflict_do_update(
        index_elements=[RateLimit.key],
        set_={
            "hits": case((expired, 1), else_=RateLimit.hits + 1),
            "window_start": case((expired, now), else_=RateLimit.window_start),
        },
    ).returning(RateLimit.hits)
    hits = db.execute(statement).scalar_one()
    db.commit()
    if hits > tries:
        raise RateLimitedError()
