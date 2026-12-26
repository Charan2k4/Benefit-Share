"""FastAPI application entry point.

Run locally with:  uvicorn app.main:app --reload
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.middleware.error_handlers import register_error_handlers
from app.middleware.security_headers import SecurityHeadersMiddleware
from app.services import jobs

API_PREFIX = "/api/v1"
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    if settings.whatsapp_mode == "live" and settings.whatsapp_missing:
        logger.error("WHATSAPP_MODE is live, but these are missing: %s", ", ".join(settings.whatsapp_missing))
    if settings.sms_mode == "live" and settings.sms_missing:
        logger.error("SMS_MODE is live, but these are missing: %s", ", ".join(settings.sms_missing))
    task = asyncio.create_task(jobs.loop()) if settings.background_jobs else None
    yield
    if task is not None:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(logging.DEBUG if settings.debug else logging.INFO)
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        # Interactive API docs are handy in development but not exposed in production.
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/openapi.json",
        lifespan=lifespan,
    )
    app.add_middleware(SecurityHeadersMiddleware, hsts=settings.is_production)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,  # auth uses the Authorization header, not cookies
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
        max_age=600,
    )
    register_error_handlers(app)
    app.include_router(api_router, prefix=API_PREFIX)
    return app


app = create_app()
