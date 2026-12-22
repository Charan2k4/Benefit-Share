import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.schemas.common import StrictModel


class SocietyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    society_name: str
    address: str
    city: str
    state: str
    created_at: datetime


class SocietyUpdate(StrictModel):
    society_name: str | None = Field(default=None, min_length=2, max_length=150)
    address: str | None = Field(default=None, min_length=2, max_length=300)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    state: str | None = Field(default=None, min_length=2, max_length=100)


class SocietyDirectoryEntry(BaseModel):
    """Minimal public-to-members information used to pick a society."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    society_name: str
    city: str


class InvitationValidateRequest(StrictModel):
    token: str = Field(min_length=20, max_length=200)


class InvitationValidateResponse(BaseModel):
    valid: bool
    society_name: str
    invited_email: str
    expires_at: datetime


class InvitationCreateRequest(StrictModel):
    email: EmailStr


class InvitationCreatedResponse(BaseModel):
    """The raw token appears exactly once, here. Only its hash is stored."""

    invitation_id: uuid.UUID
    invited_email: str
    expires_at: datetime
    invitation_url: str


class PendingInvitationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    invited_email: str
    expires_at: datetime
    created_at: datetime
