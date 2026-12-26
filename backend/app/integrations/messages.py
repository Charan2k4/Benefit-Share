"""What every provider of messages (WhatsApp, SMS) answers."""

from dataclasses import dataclass


@dataclass(frozen=True)
class SendResult:
    """`message_id` is the provider's receipt. Without it nothing may be called sent."""

    message_id: str | None = None
    error_code: str | None = None
    retry: bool = False


@dataclass(frozen=True)
class StatusUpdate:
    message_id: str
    status: str
    error_code: str | None
