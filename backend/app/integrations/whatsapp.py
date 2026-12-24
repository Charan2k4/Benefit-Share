"""Meta WhatsApp Business Platform (Cloud API).

Reference: developers.facebook.com/documentation/business-messaging/whatsapp
* send:    POST https://graph.facebook.com/<version>/<phone number id>/messages
* success: {"messages": [{"id": "wamid..."}]}. This means "accepted", not "delivered".
           Delivery is reported later through the webhook.
* webhook: signed with HMAC-SHA256 of the raw body, key = app secret.
"""

import hashlib
import hmac
from dataclasses import dataclass, field

import httpx

from app.core.config import Settings

GRAPH_URL = "https://graph.facebook.com"
# Too many messages at once; the message can be tried again later.
_RETRY_CODES = {"4", "80007", "130429", "131048", "131056", "133016"}


@dataclass(frozen=True)
class SendResult:
    message_id: str | None = None
    error_code: str | None = None
    retry: bool = False


@dataclass(frozen=True)
class StatusUpdate:
    message_id: str
    status: str
    error_code: str | None


@dataclass
class WebhookEvents:
    statuses: list[StatusUpdate] = field(default_factory=list)
    # (sender's number with "+", text in lower case)
    texts: list[tuple[str, str]] = field(default_factory=list)


class WhatsAppClient:
    def __init__(self, settings: Settings, client: httpx.Client | None = None) -> None:
        self._url = f"{GRAPH_URL}/{settings.whatsapp_api_version}/{settings.whatsapp_phone_number_id}/messages"
        self._headers = {"Authorization": f"Bearer {settings.whatsapp_access_token.get_secret_value()}"}
        self._client = client or httpx.Client(timeout=20)

    def send_template(self, *, to: str, template: str, language: str, values: list[str]) -> SendResult:
        body = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "template",
            "template": {
                "name": template,
                "language": {"code": language},
                "components": [{"type": "body", "parameters": [{"type": "text", "text": v} for v in values]}],
            },
        }
        try:
            response = self._client.post(self._url, json=body, headers=self._headers)
        except httpx.HTTPError as exc:
            return SendResult(error_code=type(exc).__name__, retry=True)
        try:
            data = response.json()
        except ValueError:
            data = {}
        if response.is_success:
            message_id = next((m.get("id") for m in data.get("messages", []) if m.get("id")), None)
            return SendResult(message_id=message_id) if message_id else SendResult(error_code="no_message_id")
        code = str(data.get("error", {}).get("code") or f"http_{response.status_code}")
        return SendResult(error_code=code, retry=response.status_code >= 500 or code in _RETRY_CODES)


def signature_is_valid(app_secret: str, body: bytes, header: str | None) -> bool:
    if not app_secret or not header or not header.startswith("sha256="):
        return False
    expected = hmac.new(app_secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header.removeprefix("sha256="))


def parse_webhook(payload: dict) -> WebhookEvents:
    """Pick out delivery reports and text replies. Everything else is ignored."""
    events = WebhookEvents()
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            for status in value.get("statuses") or []:
                errors = status.get("errors") or [{}]
                code = errors[0].get("code")
                events.statuses.append(
                    StatusUpdate(str(status.get("id")), str(status.get("status")), str(code) if code else None)
                )
            for message in value.get("messages") or []:
                text = (message.get("text") or {}).get("body")
                if message.get("from") and text:
                    events.texts.append((f"+{str(message['from']).lstrip('+')}", str(text).strip().lower()))
    return events
