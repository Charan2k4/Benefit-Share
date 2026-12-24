"""Keeps a profile's email and phone equal to what Supabase Auth has confirmed.

Supabase sends the SMS codes and confirmation links and is the only source of
truth. When a user confirms a new number or email there, the next `GET /me`
copies it into the profile. Nothing the browser sends can set these fields.
"""

from sqlalchemy.orm import Session

from app.models import Profile
from app.models.base import utcnow
from app.repositories.auth_users import AuthContact, AuthUserRepository
from app.repositories.profiles import ProfileRepository
from app.services import audit
from app.services.notifications import notify
from app.services.roster import link_invitations, unlink_invitations


def _out_of_date(profile: Profile, contact: AuthContact) -> bool:
    new_phone = contact.phone is not None and (contact.phone != profile.phone or not profile.phone_verified)
    new_email = contact.email is not None and contact.email != profile.email
    return new_phone or new_email


def _apply(db: Session, profile: Profile, contact: AuthContact) -> None:
    if contact.email is not None and contact.email != profile.email:
        profile.email = contact.email
    if contact.phone is not None and (contact.phone != profile.phone or not profile.phone_verified):
        moved = profile.phone_verified and contact.phone != profile.phone
        if moved:
            unlink_invitations(db, profile)
        profile.phone = contact.phone
        profile.phone_verified_at = utcnow()
        if moved:
            audit.record(db, profile, "phone_changed", "profile", profile.id)
            notify(db, profile.id, "phone_changed")


def release_stale_contact(db: Session, contact: AuthContact, keep: Profile | None) -> None:
    """Supabase lets one login own a number or email. If another profile still
    shows it, that person moved to a new one: bring their profile up to date first."""
    repo = ProfileRepository(db)
    others = [
        repo.by_email(contact.email) if contact.email else None,
        repo.by_verified_phone(contact.phone) if contact.phone else None,
    ]
    for other in others:
        if other is not None and (keep is None or other.id != keep.id):
            _apply(db, other, AuthUserRepository(db).confirmed_contact(other.id))
            db.flush()


def sync_contact(db: Session, profile: Profile, contact: AuthContact) -> Profile:
    """Copy newly confirmed contact details into the profile (no-op when equal)."""
    if not _out_of_date(profile, contact):
        return profile
    release_stale_contact(db, contact, profile)
    _apply(db, profile, contact)
    db.flush()
    link_invitations(db, profile)
    db.commit()
    db.refresh(profile)
    return profile
