"""Read-only access to Supabase's auth.users table.

The backend's database role can read auth.users. We only ever read the email
confirmation timestamp, which cannot be forged by the user (unlike the
`email_verified` flag inside user-editable user_metadata).
"""

import uuid

from sqlalchemy import text
from sqlalchemy.orm import Session


class AuthUserRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def is_email_confirmed(self, user_id: uuid.UUID) -> bool:
        row = self._db.execute(
            text("SELECT email_confirmed_at IS NOT NULL FROM auth.users WHERE id = :id"), {"id": user_id}
        ).first()
        return bool(row and row[0])
