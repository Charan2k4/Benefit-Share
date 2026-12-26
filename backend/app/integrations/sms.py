"""SMS through Twilio Programmable Messaging (not the login codes: Supabase sends those).

Reference: twilio.com/docs/messaging/api/message-resource
* send:   POST https://api.twilio.com/2010-04-01/Accounts/<sid>/Messages.json
          201 with "sid" means "accepted", not "delivered".
* report: GET  .../Messages/<message sid>.json, field "status".
"""

import httpx

from app.core.config import Settings
from app.integrations.messages import SendResult, StatusUpdate

TWILIO_URL = "https://api.twilio.com/2010-04-01/Accounts"
# Too many requests at once; the message can be tried again later.
_RETRY_CODES = {"20429", "14107", "30022"}
_STATUS = {"delivered": "delivered", "read": "read", "undelivered": "failed", "failed": "failed", "canceled": "failed"}


def _json(response: httpx.Response) -> dict:
    try:
        data = response.json()
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


class SmsClient:
    def __init__(self, settings: Settings, client: httpx.Client | None = None) -> None:
        account = settings.twilio_account_sid
        self._url = f"{TWILIO_URL}/{account}/Messages"
        self._auth = (account, settings.twilio_auth_token.get_secret_value())
        sender = settings.twilio_sender
        self._sender = {"MessagingServiceSid" if sender.startswith("MG") else "From": sender}
        self._client = client or httpx.Client(timeout=20)

    def send_text(self, *, to: str, text: str) -> SendResult:
        try:
            response = self._client.post(
                f"{self._url}.json", data={"To": to, "Body": text, **self._sender}, auth=self._auth
            )
        except httpx.HTTPError as exc:
            return SendResult(error_code=type(exc).__name__, retry=True)
        data = _json(response)
        if response.is_success:
            sid = data.get("sid")
            return SendResult(message_id=sid) if sid else SendResult(error_code="no_message_id")
        code = str(data.get("code") or f"http_{response.status_code}")
        return SendResult(error_code=code, retry=response.status_code >= 500 or code in _RETRY_CODES)

    def report(self, message_id: str) -> StatusUpdate | None:
        """What happened to a message. None: not known yet, or Twilio could not be asked."""
        try:
            response = self._client.get(f"{self._url}/{message_id}.json", auth=self._auth)
        except httpx.HTTPError:
            return None
        data = _json(response) if response.is_success else {}
        status = _STATUS.get(str(data.get("status")))
        code = data.get("error_code")
        return StatusUpdate(message_id, status, str(code) if code else None) if status else None
