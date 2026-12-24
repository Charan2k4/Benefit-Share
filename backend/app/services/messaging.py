"""WhatsApp messages: who wants them, the queue, and what really happened.

A message is written to `message_deliveries` in the same database transaction
as the notification it belongs to, and sent afterwards by the job in jobs.py.
So a slow or broken provider can never block or undo what the user did.

Honest states: `sent` needs the message id that WhatsApp returned, `delivered`
and `read` come only from WhatsApp's signed reports. In test mode (dry-run) the
state is `simulated`, because nothing was sent.
"""

import logging
from collections.abc import Callable
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import DeliveryStatus
from app.core.errors import ValidationFailedError
from app.integrations.whatsapp import SendResult, StatusUpdate, WebhookEvents, WhatsAppClient
from app.models import MessageDelivery, Notification, NotificationPreference, Profile
from app.models.base import utcnow
from app.schemas.notification import PreferencesOut, PreferencesUpdate
from app.services.message_templates import LANGUAGES, TEMPLATES, render, template_name, values_for

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 5
# A message that waited longer than this is not useful any more.
MAX_AGE = timedelta(hours=24)
STOP_WORDS = {"stop", "unsubscribe", "बंद", "बंद करें", "रोकें"}
_ORDER = [DeliveryStatus.QUEUED, DeliveryStatus.SENT, DeliveryStatus.DELIVERED, DeliveryStatus.READ]

Send = Callable[..., SendResult]


# --------------------------------------------------------------------------- preferences
def _wants(preference: NotificationPreference | None, profile: Profile, topic: str) -> bool:
    return bool(
        preference
        and preference.whatsapp_since
        and getattr(preference, f"whatsapp_{topic}")
        and profile.phone_verified  # never write to a number nobody confirmed
    )


def preferences_out(db: Session, profile: Profile) -> PreferencesOut:
    settings = get_settings()
    preference = db.get(NotificationPreference, profile.id)
    return PreferencesOut(
        whatsapp_available=settings.whatsapp_mode != "off",
        whatsapp_test_mode=settings.whatsapp_mode == "dry-run",
        phone_verified=profile.phone_verified,
        whatsapp_on=bool(preference and preference.whatsapp_since),
        work=preference.whatsapp_work if preference else True,
        money=preference.whatsapp_money if preference else True,
        leave=preference.whatsapp_leave if preference else True,
        help=preference.whatsapp_help if preference else True,
    )


def update_preferences(db: Session, profile: Profile, update: PreferencesUpdate) -> PreferencesOut:
    if update.whatsapp_on and not profile.phone_verified:
        raise ValidationFailedError("First verify your mobile number in your profile.", code="phone_not_verified")
    preference = db.get(NotificationPreference, profile.id)
    if preference is None:
        preference = NotificationPreference(user_id=profile.id)
        db.add(preference)
    if update.whatsapp_on:
        preference.whatsapp_since = preference.whatsapp_since or utcnow()
    else:
        preference.whatsapp_since = None
    for topic in ("work", "money", "leave", "help"):
        setattr(preference, f"whatsapp_{topic}", getattr(update, topic))
    db.commit()
    return preferences_out(db, profile)


# --------------------------------------------------------------------------- queue
def queue(db: Session, notification: Notification) -> None:
    """Called by notify(): also send this on WhatsApp if the user asked for it."""
    template = TEMPLATES.get(notification.code)
    if template is None or get_settings().whatsapp_mode == "off":
        return
    preference = db.get(NotificationPreference, notification.user_id)
    if preference is None:
        return
    profile = db.get(Profile, notification.user_id)
    if profile is not None and _wants(preference, profile, template.topic):
        db.add(
            MessageDelivery(
                user_id=notification.user_id,
                notification_id=notification.id,
                template=template_name(notification.code),
            )
        )


def _send_function() -> Send | None:
    settings = get_settings()
    if settings.whatsapp_mode == "live" and not settings.whatsapp_missing:
        return WhatsAppClient(settings).send_template
    return None


def _next(db: Session) -> MessageDelivery | None:
    """Take the next message. skip_locked: several servers never take the same one."""
    return db.scalar(
        select(MessageDelivery)
        .where(MessageDelivery.status == DeliveryStatus.QUEUED.value, MessageDelivery.next_attempt_at <= utcnow())
        .order_by(MessageDelivery.next_attempt_at, MessageDelivery.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )


def send_queued(db: Session, send: Send | None = None, *, limit: int = 100) -> dict[str, int]:
    """Send what is waiting. Returns how many messages ended in which state."""
    settings = get_settings()
    counts: dict[str, int] = {}
    if settings.whatsapp_mode == "off":
        return counts
    if settings.whatsapp_mode == "live" and send is None:
        send = _send_function()
        if send is None:
            logger.error("WhatsApp is set to live, but these settings are missing: %s", settings.whatsapp_missing)
            return counts
    for _ in range(limit):
        delivery = _next(db)
        if delivery is None:
            break
        status = _deliver(db, delivery, send if settings.whatsapp_mode == "live" else None)
        counts[status] = counts.get(status, 0) + 1
    return counts


def _deliver(db: Session, delivery: MessageDelivery, send: Send | None) -> str:
    notification = db.get(Notification, delivery.notification_id)
    profile = db.get(Profile, delivery.user_id)
    code = notification.code
    language = profile.preferred_language if profile.preferred_language in LANGUAGES else "en"
    created = notification.created_at if notification.created_at.tzinfo else None
    too_old = created is not None and created < utcnow() - MAX_AGE
    if too_old or not _wants(db.get(NotificationPreference, profile.id), profile, TEMPLATES[code].topic):
        delivery.status = DeliveryStatus.SKIPPED.value
        delivery.error_code = "too_old" if too_old else "not_wanted"
        db.commit()
        return delivery.status
    if send is None:
        delivery.status = DeliveryStatus.SIMULATED.value
        db.commit()
        logger.info("WhatsApp test mode, not sent: %s", render(code, notification.params, language))
        return delivery.status

    # Count the attempt first: if this process stops now, the message waits
    # instead of being sent twice at once.
    delivery.attempts += 1
    delivery.next_attempt_at = utcnow() + timedelta(minutes=2**delivery.attempts)
    db.commit()
    result = send(
        to=profile.phone,
        template=delivery.template,
        language=language,
        values=values_for(code, notification.params, language),
    )
    if result.message_id:
        delivery.status = DeliveryStatus.SENT.value
        delivery.provider_message_id = result.message_id
        delivery.sent_at = utcnow()
        delivery.error_code = None
    else:
        delivery.error_code = result.error_code
        if not result.retry or delivery.attempts >= MAX_ATTEMPTS:
            delivery.status = DeliveryStatus.FAILED.value
        logger.warning("WhatsApp message %s: error %s", delivery.id, result.error_code)
    db.commit()
    return delivery.status


# --------------------------------------------------------------------------- reports from WhatsApp
def _apply_status(db: Session, update: StatusUpdate) -> None:
    delivery = db.scalar(select(MessageDelivery).where(MessageDelivery.provider_message_id == update.message_id))
    if delivery is None:
        return
    current = DeliveryStatus(delivery.status)
    if update.status == DeliveryStatus.FAILED.value:
        if current is DeliveryStatus.SENT:
            delivery.status = DeliveryStatus.FAILED.value
            delivery.error_code = update.error_code
        return
    # Reports can arrive in the wrong order: only ever move forward.
    known = {status.value: index for index, status in enumerate(_ORDER)}
    if update.status in known and known[update.status] > known.get(current.value, len(_ORDER)):
        delivery.status = update.status


def _stop(db: Session, phone: str) -> None:
    profile = db.scalar(select(Profile).where(Profile.phone == phone, Profile.phone_verified_at.is_not(None)))
    preference = db.get(NotificationPreference, profile.id) if profile else None
    if preference:
        preference.whatsapp_since = None


def handle_events(db: Session, events: WebhookEvents) -> None:
    for update in events.statuses:
        _apply_status(db, update)
    for phone, text in events.texts:
        if text in STOP_WORDS:
            _stop(db, phone)
    db.commit()
