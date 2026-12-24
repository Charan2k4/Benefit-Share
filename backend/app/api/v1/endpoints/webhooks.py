"""Reports from WhatsApp. Not for users: Meta calls these addresses."""

import hmac
import json
from typing import Annotated

from fastapi import APIRouter, Header, Query, Request, Response
from fastapi.concurrency import run_in_threadpool

from app.api.deps import DbSession
from app.core.config import get_settings
from app.core.errors import NotFoundError, PermissionDeniedError
from app.integrations.whatsapp import parse_webhook, signature_is_valid
from app.services import messaging

router = APIRouter(prefix="/webhooks", tags=["webhooks"], include_in_schema=False)

MAX_BODY = 1_000_000


@router.get("/whatsapp")
def confirm_webhook(
    mode: Annotated[str, Query(alias="hub.mode")] = "",
    token: Annotated[str, Query(alias="hub.verify_token")] = "",
    challenge: Annotated[str, Query(alias="hub.challenge", max_length=200)] = "",
) -> Response:
    """Meta checks once that this address belongs to us."""
    expected = get_settings().whatsapp_verify_token.get_secret_value()
    if not expected:
        raise NotFoundError()
    if mode != "subscribe" or not hmac.compare_digest(token.encode(), expected.encode()):
        raise PermissionDeniedError()
    return Response(content=challenge, media_type="text/plain")


@router.post("/whatsapp", status_code=200)
async def receive_reports(
    request: Request, db: DbSession, x_hub_signature_256: Annotated[str | None, Header()] = None
) -> dict:
    secret = get_settings().whatsapp_app_secret.get_secret_value()
    if not secret:
        raise NotFoundError()
    body = await request.body()
    if len(body) > MAX_BODY or not signature_is_valid(secret, body, x_hub_signature_256):
        raise PermissionDeniedError()
    try:
        payload = json.loads(body)
    except ValueError:
        return {"received": False}
    if isinstance(payload, dict):
        await run_in_threadpool(messaging.handle_events, db, parse_webhook(payload))
    return {"received": True}
