"""Regular work: create reminders, send queued WhatsApp messages and SMS, close accounts that are due.

Two ways to run it (choose one):
* BACKGROUND_JOBS=true: the API process does it every minute.
* `python -m app.cli run-jobs` from a scheduler (cron, Render Cron Job...).
Running both, or several servers, is safe: reminders are created once and each
message is taken by one process only.
"""

import asyncio
import logging

from fastapi.concurrency import run_in_threadpool

from app.core.database import get_session_factory
from app.services import account_deletion, messaging, reminders

logger = logging.getLogger(__name__)

EVERY_SECONDS = 60


def run_jobs() -> dict[str, int]:
    with get_session_factory()() as db:
        results = {"reminders": reminders.run(db), **messaging.send_queued(db)}
        results["sms_reports"] = messaging.check_sms(db)
        results["closed_accounts"] = account_deletion.process_due(db)
        return results


async def loop() -> None:
    while True:
        try:
            await run_in_threadpool(run_jobs)
        except Exception:  # noqa: BLE001  (one bad run, e.g. no database for a moment, must not end the loop)
            logger.exception("The regular jobs failed. Trying again in a minute.")
        await asyncio.sleep(EVERY_SECONDS)
