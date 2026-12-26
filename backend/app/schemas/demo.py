"""The demo website: sample people without a password."""

from datetime import datetime

from pydantic import BaseModel

from app.core.constants import Role
from app.schemas.common import StrictModel


class DemoPerson(BaseModel):
    role: Role
    name: str


class DemoStart(StrictModel):
    role: Role


class DemoSession(BaseModel):
    access_token: str
    expires_at: datetime
