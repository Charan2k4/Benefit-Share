"""In-app notification payloads. The frontend turns code + params into a sentence."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.schemas.common import StrictModel


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    params: dict
    link: str | None
    read_at: datetime | None
    created_at: datetime


class NotificationList(BaseModel):
    unread: int
    items: list[NotificationOut]


class UnreadCount(BaseModel):
    unread: int


class PreferencesUpdate(StrictModel):
    """WhatsApp messages and SMS stay off until the user switches them on. The topics count for both."""

    whatsapp_on: bool
    sms_on: bool | None = None  # left out: as before
    work: bool = True
    money: bool = True
    leave: bool = True
    help: bool = True


class PreferencesOut(BaseModel):
    # False: the operator has not switched WhatsApp on, so the app hides the option.
    whatsapp_available: bool
    # True: messages are only simulated. The app says so.
    whatsapp_test_mode: bool
    sms_available: bool
    sms_test_mode: bool
    phone_verified: bool
    whatsapp_on: bool
    sms_on: bool
    work: bool
    money: bool
    leave: bool
    help: bool


class DeliveryOut(BaseModel):
    """One message outside the app. `status` is what the provider reported, never a guess."""

    id: uuid.UUID
    code: str
    params: dict
    read_at: datetime | None
    channel: str
    status: str
    created_at: datetime
