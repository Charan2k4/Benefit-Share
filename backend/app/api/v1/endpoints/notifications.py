"""In-app notifications for the signed-in user (any role). Only their own."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentProfile, DbSession
from app.schemas.notification import DeliveryOut, NotificationList, PreferencesOut, PreferencesUpdate, UnreadCount
from app.services import messaging
from app.services import notifications as notification_service

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=NotificationList)
def my_notifications(
    profile: CurrentProfile,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10_000)] = 0,
) -> NotificationList:
    return notification_service.list_for(db, profile.id, limit, offset)


@router.get("/unread-count", response_model=UnreadCount)
def my_unread_count(profile: CurrentProfile, db: DbSession) -> UnreadCount:
    return UnreadCount(unread=notification_service.unread_count(db, profile.id))


@router.get("/preferences", response_model=PreferencesOut)
def my_preferences(profile: CurrentProfile, db: DbSession) -> PreferencesOut:
    return messaging.preferences_out(db, profile)


@router.put("/preferences", response_model=PreferencesOut)
def update_my_preferences(update: PreferencesUpdate, profile: CurrentProfile, db: DbSession) -> PreferencesOut:
    return messaging.update_preferences(db, profile, update)


@router.get("/deliveries", response_model=list[DeliveryOut])
def my_deliveries(profile: CurrentProfile, db: DbSession) -> list[DeliveryOut]:
    """The last messages by WhatsApp or SMS, and whether they arrived."""
    return messaging.recent_deliveries(db, profile)


@router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT)
def mark_all_read(profile: CurrentProfile, db: DbSession) -> None:
    notification_service.mark_read(db, profile.id)


@router.post("/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT)
def mark_read(notification_id: uuid.UUID, profile: CurrentProfile, db: DbSession) -> None:
    notification_service.mark_read(db, profile.id, notification_id)
