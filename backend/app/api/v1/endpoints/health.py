"""Health checks. /health is a cheap liveness probe; /health/ready also checks
that the database answers and that auth verification is configured."""

import logging

from fastapi import APIRouter, Response
from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import get_session_factory
from app.schemas.health import HealthResponse, ReadinessResponse

router = APIRouter(prefix="/health", tags=["health"])
logger = logging.getLogger(__name__)


@router.get("", response_model=HealthResponse)
def health() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(status="ok", service=settings.app_name, version=settings.app_version)


@router.get("/ready", response_model=ReadinessResponse)
def readiness(response: Response) -> ReadinessResponse:
    settings = get_settings()
    auth = "configured" if settings.supabase_url else "not_configured"
    if not settings.database_url:
        database = "not_configured"
    else:
        try:
            with get_session_factory()() as session:
                session.execute(text("SELECT 1"))
            database = "ok"
        except Exception:  # noqa: BLE001 - report, never crash a health probe
            logger.warning("Readiness check: database unavailable")
            database = "unavailable"
    healthy = database == "ok" and auth == "configured"
    if not healthy:
        response.status_code = 503
    return ReadinessResponse(status="ok" if healthy else "degraded", database=database, auth=auth)
