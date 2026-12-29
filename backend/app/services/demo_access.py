"""The demo website (DEMO_MODE=true): look around as a sample person, without a password.

* It is a separate installation with its own database. The settings refuse
  DEMO_MODE together with ENVIRONMENT=production.
* A session is a token this server signs itself. It is accepted only while
  DEMO_MODE is on, and it can only read: every change answers `demo_read_only`,
  so the sample data stays the same for the next visitor.
"""

import hashlib
import hmac
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.constants import AccountStatus, Role
from app.core.errors import AuthenticationError, NotFoundError, PermissionDeniedError
from app.core.security import AuthenticatedUser
from app.models import Profile
from app.schemas.demo import DemoPerson, DemoSession

ISSUER = "benefitshare-demo"
SESSION_TIME = timedelta(hours=2)
READING = ("GET", "HEAD", "OPTIONS")
# Never the team's pages: they show the contact details of everybody.
SAMPLES = (Role.WORKER, Role.EMPLOYER, Role.SOCIETY_ADMIN, Role.STAFFING_AGENCY)


def require_demo(settings: Settings) -> None:
    if not settings.demo_mode:
        raise NotFoundError()


def _key(settings: Settings) -> bytes:
    """Known only to this server, and the same for all of its processes."""
    return hmac.new(settings.database_url.encode(), ISSUER.encode(), hashlib.sha256).digest()


def _sample(db: Session, role: Role) -> Profile | None:
    """The first person of this role: the one the sample story is about."""
    return db.scalar(
        select(Profile)
        .where(Profile.role == role.value, Profile.account_status == AccountStatus.ACTIVE.value)
        .order_by(Profile.created_at, Profile.id)
        .limit(1)
    )


def people(db: Session) -> list[DemoPerson]:
    found = [(role, _sample(db, role)) for role in SAMPLES]
    return [DemoPerson(role=role, name=profile.full_name) for role, profile in found if profile is not None]


def start(db: Session, settings: Settings, role: Role) -> DemoSession:
    profile = _sample(db, role) if role in SAMPLES else None
    if profile is None:
        raise NotFoundError("There is no sample account of this kind. Run seed-demo first.", code="demo_not_ready")
    ends = datetime.now(UTC) + SESSION_TIME
    token = jwt.encode({"iss": ISSUER, "sub": str(profile.id), "exp": ends}, _key(settings), algorithm="HS256")
    return DemoSession(access_token=token, expires_at=ends)


def read_session(token: str, settings: Settings) -> AuthenticatedUser | None:
    """The sample person of a demo token, or None for any other token."""
    if not settings.demo_mode:
        return None
    try:
        if jwt.decode(token, options={"verify_signature": False}).get("iss") != ISSUER:
            return None
        claims = jwt.decode(
            token, _key(settings), algorithms=["HS256"], issuer=ISSUER, options={"require": ["exp", "sub", "iss"]}
        )
        return AuthenticatedUser(user_id=uuid.UUID(claims["sub"]), email=None, claims={"demo": True})
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("Your session has expired. Please log in again.", code="token_expired") from exc
    except (jwt.PyJWTError, ValueError) as exc:
        raise AuthenticationError("Your session is not valid. Please log in again.", code="invalid_token") from exc


def require_reading(method: str, path: str) -> None:
    """A preview only shows something, although it is sent as POST."""
    if method not in READING and not path.endswith("/preview"):
        raise PermissionDeniedError("This is sample data. Nothing can be changed here.", code="demo_read_only")
