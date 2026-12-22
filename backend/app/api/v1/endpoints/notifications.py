"""In-app notifications for the signed-in user (any role). Only their own."""

import uuid

from fastapi import APIRouter, status

from app.api.deps import CurrentProfile, DbSession
from app.schemas.employment import NotificationList, NotificationOut
from app.services import notifications as notification_service

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=NotificationList)
def my_notifications(profile: CurrentProfile, db: DbSession) -> NotificationList:
    unread, items = notification_service.list_for(db, profile.id)
    return NotificationList(unread=unread, items=[NotificationOut.model_validate(n) for n in items])


@router.post("/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT)
def mark_read(notification_id: uuid.UUID, profile: CurrentProfile, db: DbSession) -> None:
    notification_service.mark_read(db, profile.id, notification_id)


@router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT)
def mark_all_read(profile: CurrentProfile, db: DbSession) -> None:
    notification_service.mark_read(db, profile.id)
