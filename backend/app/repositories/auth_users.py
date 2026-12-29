"""Read-only access to Supabase's auth.users table.

Only confirmed contact details are returned: an email whose link was opened and
a phone number whose SMS code was entered. A user cannot forge these, unlike
user_metadata or anything in a request body.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import Uuid, bindparam, text
from sqlalchemy.orm import Session

_CONFIRMED_CONTACT = text(
    """
    SELECT CASE WHEN email_confirmed_at IS NOT NULL THEN email END,
           CASE WHEN phone_confirmed_at IS NOT NULL THEN phone END
    FROM auth.users
    WHERE id = :id
    """
).bindparams(bindparam("id", type_=Uuid))


_BY_EMAIL = text("SELECT id FROM auth.users WHERE lower(email) = :email AND email_confirmed_at IS NOT NULL").columns(
    id=Uuid
)


@dataclass(frozen=True)
class AuthContact:
    """What Supabase Auth has confirmed about a login. Unconfirmed values are None."""

    email: str | None = None
    phone: str | None = None


class AuthUserRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def confirmed_contact(self, user_id: uuid.UUID) -> AuthContact:
        row = self._db.execute(_CONFIRMED_CONTACT, {"id": user_id}).first()
        if row is None:
            return AuthContact()
        email, phone = row
        return AuthContact(
            email=email.strip().lower() if email else None,
            # Supabase stores numbers without the leading "+".
            phone="+" + phone.lstrip("+") if phone else None,
        )

    def find_confirmed_email(self, email: str) -> uuid.UUID | None:
        """The login with this confirmed address. Only for the operator's command line."""
        return self._db.execute(_BY_EMAIL, {"email": email.strip().lower()}).scalar()
