"""Office helpers of a society: invited, approved and limited by the society's administrator."""

import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field

from app.core.constants import HelperRight
from app.schemas.common import FullName, Language, Phone, StrictModel, optional_text
from app.schemas.dashboard import DashboardAlert
from app.schemas.notification import NotificationList
from app.schemas.profile import ProfileOut


class HelperRights(StrictModel):
    """What the helper may do. Never included: wages, other helpers, the society's details."""

    homes: bool = False
    workers: bool = False
    report: bool = False


class HelperInvite(StrictModel):
    name: FullName
    email: EmailStr
    rights: HelperRights


class HelperAnswer(StrictModel):
    accept: bool
    rights: HelperRights = HelperRights()
    note: optional_text(500) = None


class HelperEnd(StrictModel):
    reason: optional_text(500) = None


class HelperOut(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    status: str  # invited, expired, pending, active, rejected, revoked
    rights: HelperRights
    invited_at: datetime
    expires_at: datetime
    joined_at: datetime | None
    decided_at: datetime | None
    note: str | None


class HelperInvited(BaseModel):
    """The link appears exactly once, here. Only a hash of its token is stored."""

    helper: HelperOut
    invitation_url: str


class HelperOnboardingRequest(StrictModel):
    invitation_token: str = Field(min_length=20, max_length=200)
    full_name: FullName
    phone: Phone = None
    preferred_language: Language = "en"
    accept_terms: bool = False


class HelperJoinRequest(StrictModel):
    """An office helper who already has an account and was invited again."""

    invitation_token: str = Field(min_length=20, max_length=200)


class OfficeHome(BaseModel):
    """The first page of an office helper. Numbers appear only for what they may do."""

    profile: ProfileOut
    society: str | None
    city: str | None
    status: str  # pending, active, rejected, revoked
    note: str | None
    rights: list[HelperRight]
    homes: int | None
    workers: int | None
    staff: int | None
    alerts: list[DashboardAlert]
    notifications: NotificationList
