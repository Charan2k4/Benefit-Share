"""WhatsApp messages and SMS: who wants them, the queue, and what really happened.

A message is written to `message_deliveries` in the same database transaction
as the notification it belongs to, and sent afterwards by the job in jobs.py.
So a slow or broken provider can never block or undo what the user did.

Honest states: `sent` needs the message id that the provider returned, `delivered`
and `read` come only from its reports. In test mode (dry-run) the state is
`simulated`, because nothing was sent. The message in the app is always there,
whatever happens to the others.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import DeliveryStatus, MessageChannel
from app.core.errors import ValidationFailedError
from app.integrations.messages import SendResult, StatusUpdate
from app.integrations.sms import SmsClient
from app.integrations.whatsapp import WebhookEvents, WhatsAppClient
from app.models import MessageDelivery, Notification, NotificationPreference, Profile
from app.models.base import utcnow
from app.schemas.notification import DeliveryOut, PreferencesOut, PreferencesUpdate
from app.services.message_templates import LANGUAGES, TEMPLATES, render, template_name, values_for

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 5
# A message that waited longer than this is not useful any more.
MAX_AGE = timedelta(hours=24)
STOP_WORDS = {"stop", "unsubscribe", "बंद", "बंद करें", "रोकें"}
_ORDER = [DeliveryStatus.QUEUED, DeliveryStatus.SENT, DeliveryStatus.DELIVERED, DeliveryStatus.READ]

WHATSAPP, SMS = MessageChannel.WHATSAPP, MessageChannel.SMS
# After an SMS was accepted, ask for its report this often at most.
MAX_REPORT_CHECKS = 6


@dataclass(frozen=True)
class Outgoing:
    """One message, ready for either provider."""

    to: str
    code: str
    params: dict
    language: str


Send = Callable[[Outgoing], SendResult]


# --------------------------------------------------------------------------- providers
def _mode(channel: MessageChannel) -> str:
    settings = get_settings()
    return settings.whatsapp_mode if channel is WHATSAPP else settings.sms_mode


def _missing(channel: MessageChannel) -> list[str]:
    settings = get_settings()
    return settings.whatsapp_missing if channel is WHATSAPP else settings.sms_missing


def _provider(channel: MessageChannel) -> Send:
    settings = get_settings()
    if channel is SMS:
        sms = SmsClient(settings)
        return lambda message: sms.send_text(to=message.to, text=render(message.code, message.params, message.language))
    whatsapp = WhatsAppClient(settings)
    return lambda message: whatsapp.send_template(
        to=message.to,
        template=template_name(message.code),
        language=message.language,
        values=values_for(message.code, message.params, message.language),
    )


# --------------------------------------------------------------------------- preferences
def _wants(preference: NotificationPreference | None, profile: Profile, topic: str, channel: MessageChannel) -> bool:
    return bool(
        preference
        and getattr(preference, f"{channel.value}_since")
        and getattr(preference, f"whatsapp_{topic}")  # the topics count for both channels
        and profile.phone_verified  # never write to a number nobody confirmed
    )


def preferences_out(db: Session, profile: Profile) -> PreferencesOut:
    preference = db.get(NotificationPreference, profile.id)
    return PreferencesOut(
        whatsapp_available=_mode(WHATSAPP) != "off",
        whatsapp_test_mode=_mode(WHATSAPP) == "dry-run",
        sms_available=_mode(SMS) != "off",
        sms_test_mode=_mode(SMS) == "dry-run",
        phone_verified=profile.phone_verified,
        whatsapp_on=bool(preference and preference.whatsapp_since),
        sms_on=bool(preference and preference.sms_since),
        work=preference.whatsapp_work if preference else True,
        money=preference.whatsapp_money if preference else True,
        leave=preference.whatsapp_leave if preference else True,
        help=preference.whatsapp_help if preference else True,
    )


def update_preferences(db: Session, profile: Profile, update: PreferencesUpdate) -> PreferencesOut:
    if (update.whatsapp_on or update.sms_on) and not profile.phone_verified:
        raise ValidationFailedError("First verify your mobile number in your profile.", code="phone_not_verified")
    preference = db.get(NotificationPreference, profile.id)
    if preference is None:
        preference = NotificationPreference(user_id=profile.id)
        db.add(preference)
    preference.whatsapp_since = (preference.whatsapp_since or utcnow()) if update.whatsapp_on else None
    if update.sms_on is not None:  # left out: as before
        preference.sms_since = (preference.sms_since or utcnow()) if update.sms_on else None
    for topic in ("work", "money", "leave", "help"):
        setattr(preference, f"whatsapp_{topic}", getattr(update, topic))
    db.commit()
    return preferences_out(db, profile)


def recent_deliveries(db: Session, profile: Profile, limit: int = 10) -> list[DeliveryOut]:
    """What really happened to the last messages outside the app."""
    rows = db.execute(
        select(MessageDelivery, Notification)
        .join(Notification, Notification.id == MessageDelivery.notification_id)
        .where(MessageDelivery.user_id == profile.id)
        .order_by(MessageDelivery.created_at.desc())
        .limit(limit)
    )
    return [
        DeliveryOut(
            id=delivery.id,
            code=notification.code,
            params=notification.params,
            read_at=notification.read_at,
            channel=delivery.channel,
            status=delivery.status,
            created_at=delivery.created_at,
        )
        for delivery, notification in rows
    ]


# --------------------------------------------------------------------------- queue
def queue(db: Session, notification: Notification) -> None:
    """Called by notify(): also send this outside the app if the user asked for it."""
    template = TEMPLATES.get(notification.code)
    channels = [channel for channel in MessageChannel if _mode(channel) != "off"]
    if template is None or not channels:
        return
    preference = db.get(NotificationPreference, notification.user_id)
    if preference is None:
        return
    profile = db.get(Profile, notification.user_id)
    for channel in channels:
        if profile is not None and _wants(preference, profile, template.topic, channel):
            db.add(
                MessageDelivery(
                    user_id=notification.user_id,
                    notification_id=notification.id,
                    channel=channel.value,
                    template=template_name(notification.code),
                )
            )


def _next(db: Session, channel: MessageChannel) -> MessageDelivery | None:
    """Take the next message. skip_locked: several servers never take the same one."""
    return db.scalar(
        select(MessageDelivery)
        .where(
            MessageDelivery.status == DeliveryStatus.QUEUED.value,
            MessageDelivery.channel == channel.value,
            MessageDelivery.next_attempt_at <= utcnow(),
        )
        .order_by(MessageDelivery.next_attempt_at, MessageDelivery.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )


def send_queued(
    db: Session, providers: dict[MessageChannel, Send] | None = None, *, limit: int = 100
) -> dict[str, int]:
    """Send what is waiting. Returns how many messages ended in which state."""
    counts: dict[str, int] = {}
    for channel in MessageChannel:
        mode = _mode(channel)
        send = None
        if mode == "off":
            continue
        if mode == "live":
            send = (providers or {}).get(channel)
            if send is None and _missing(channel):
                logger.error("%s is set to live, but these settings are missing: %s", channel, _missing(channel))
                continue
            send = send or _provider(channel)
        for _ in range(limit):
            delivery = _next(db, channel)
            if delivery is None:
                break
            status = _deliver(db, delivery, channel, send)
            counts[status] = counts.get(status, 0) + 1
    return counts


def _deliver(db: Session, delivery: MessageDelivery, channel: MessageChannel, send: Send | None) -> str:
    notification = db.get(Notification, delivery.notification_id)
    profile = db.get(Profile, delivery.user_id)
    code = notification.code
    language = profile.preferred_language if profile.preferred_language in LANGUAGES else "en"
    created = notification.created_at if notification.created_at.tzinfo else None
    too_old = created is not None and created < utcnow() - MAX_AGE
    if too_old or not _wants(db.get(NotificationPreference, profile.id), profile, TEMPLATES[code].topic, channel):
        delivery.status = DeliveryStatus.SKIPPED.value
        delivery.error_code = "too_old" if too_old else "not_wanted"
        db.commit()
        return delivery.status
    if send is None:
        delivery.status = DeliveryStatus.SIMULATED.value
        db.commit()
        # Never the text: it holds names, and logs are kept.
        logger.info("Test mode (%s): the message %s was prepared, not sent.", channel, code)
        return delivery.status

    # Count the attempt first: if this process stops now, the message waits
    # instead of being sent twice at once.
    delivery.attempts += 1
    delivery.next_attempt_at = utcnow() + timedelta(minutes=2**delivery.attempts)
    db.commit()
    result = send(Outgoing(to=profile.phone, code=code, params=notification.params, language=language))
    if result.message_id:
        delivery.status = DeliveryStatus.SENT.value
        delivery.provider_message_id = result.message_id
        delivery.sent_at = utcnow()
        delivery.error_code = None
        delivery.attempts = 0  # from here on: how often the report was asked for
        delivery.next_attempt_at = utcnow() + timedelta(minutes=2)
    else:
        delivery.error_code = result.error_code
        if not result.retry or delivery.attempts >= MAX_ATTEMPTS:
            delivery.status = DeliveryStatus.FAILED.value
        logger.warning("%s message %s: error %s", channel, delivery.id, result.error_code)
    db.commit()
    return delivery.status


# --------------------------------------------------------------------------- reports about SMS
def check_sms(db: Session, report: Callable[[str], StatusUpdate | None] | None = None, *, limit: int = 50) -> int:
    """Ask Twilio what happened to accepted messages. Returns how many states changed."""
    if _mode(SMS) != "live":
        return 0
    if report is None:
        if _missing(SMS):
            return 0
        report = SmsClient(get_settings()).report
    changed = 0
    for delivery in list(
        db.scalars(
            select(MessageDelivery)
            .where(
                MessageDelivery.channel == SMS.value,
                MessageDelivery.status == DeliveryStatus.SENT.value,
                MessageDelivery.attempts < MAX_REPORT_CHECKS,
                MessageDelivery.next_attempt_at <= utcnow(),
            )
            .order_by(MessageDelivery.next_attempt_at)
            .limit(limit)
        )
    ):
        delivery.attempts += 1
        delivery.next_attempt_at = utcnow() + timedelta(minutes=2 ** (delivery.attempts + 1))
        update = report(delivery.provider_message_id)
        if update is not None:
            _apply_status(db, update)
            changed += delivery.status != DeliveryStatus.SENT.value
        db.commit()
    return changed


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
