"""Society-administrator invitations.

Rules:
* Only an authorised person creates invitations: the platform operator (the
  operator pages or app/cli.py), or an existing society admin for their own
  society. There is no public endpoint that creates one.
* The token is 32 random bytes (secrets.token_urlsafe). Only its SHA-256 hash is
  stored, so a database leak does not reveal usable invitation links.
* An invitation is single-use, expires, can be revoked, and is bound to the
  invited email address.
"""

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.errors import AppError, NotFoundError
from app.models import Profile, Society, SocietyInvitation
from app.repositories.societies import InvitationRepository, SocietyRepository
from app.services import audit

ASK_AGAIN = "Ask the person who invited you for a new one."


class InvalidInvitationError(AppError):
    """Only somebody who holds the secret link learns why it does not work. A token has 256
    random bits, so nobody can find out by trying which invitations exist."""

    status_code = 400
    code = "invalid_invitation"
    message = f"This invitation link is not correct. {ASK_AGAIN}"

    @classmethod
    def expired(cls) -> "InvalidInvitationError":
        return cls(f"This invitation link is too old. {ASK_AGAIN}", code="invitation_expired")

    @classmethod
    def used(cls) -> "InvalidInvitationError":
        return cls("This invitation was already used. Log in with the invited email.", code="invitation_used")

    @classmethod
    def revoked(cls) -> "InvalidInvitationError":
        return cls(f"This invitation was taken back. {ASK_AGAIN}", code="invitation_revoked")


def utc_now() -> datetime:
    return datetime.now(UTC)


def as_aware(value: datetime) -> datetime:
    """SQLite returns naive datetimes; Postgres returns aware ones. Normalise to UTC."""
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_token() -> str:
    return secrets.token_urlsafe(32)


@dataclass(frozen=True)
class CreatedInvitation:
    invitation: SocietyInvitation
    token: str
    url: str


def create_invitation(
    db: Session,
    *,
    society_id: uuid.UUID,
    email: str,
    created_by: Profile | None,
    ttl_hours: int,
    frontend_url: str,
) -> CreatedInvitation:
    society = SocietyRepository(db).get(society_id)
    if society is None:
        raise NotFoundError("Society not found.")
    email = email.strip().lower()
    now = utc_now()
    repo = InvitationRepository(db)
    # Re-inviting someone invalidates any older link they were sent.
    repo.revoke_pending_for(society_id, email, now)
    token = generate_token()
    invitation = SocietyInvitation(
        society_id=society_id,
        invitation_token_hash=hash_token(token),
        invited_email=email,
        expires_at=now + timedelta(hours=ttl_hours),
        created_by=created_by.id if created_by else None,
    )
    db.add(invitation)
    audit.record(
        db,
        created_by,
        "administrator_invited",
        "society_invitation",
        None,
        organisation_id=society_id,
        society=society.society_name,
    )
    db.commit()
    return CreatedInvitation(invitation=invitation, token=token, url=f"{frontend_url}/register/society?token={token}")


def get_valid_invitation(db: Session, token: str) -> tuple[SocietyInvitation, Society]:
    """Look up an invitation by its secret token, or say why it does not work."""
    invitation = InvitationRepository(db).get_by_token_hash(hash_token(token))
    if invitation is None:
        raise InvalidInvitationError()
    if invitation.used_at is not None:
        raise InvalidInvitationError.used()
    if invitation.revoked_at is not None:
        raise InvalidInvitationError.revoked()
    if as_aware(invitation.expires_at) <= utc_now():
        raise InvalidInvitationError.expired()
    society = SocietyRepository(db).get(invitation.society_id)
    if society is None:
        raise InvalidInvitationError()
    return invitation, society
