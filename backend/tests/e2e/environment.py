"""Settings of the end-to-end stack. Import this before anything from `app`.

Nothing here can reach a real project: the settings are complete, backend/.env
is not read, and the database server must be on this computer.
"""

import os

from sqlalchemy.engine import URL, make_url

API_PORT = 8100
AUTH_PORT = 8101
WEB_URL = "http://localhost:4173"
AUTH_URL = f"http://127.0.0.1:{AUTH_PORT}"
# Made and removed by the stack. Use no other database: it is deleted at every start.
DATABASE = "benefitshare_e2e"


def server_url() -> URL:
    """E2E_DATABASE_URL: a local PostgreSQL superuser, any existing database."""
    value = os.environ.get("E2E_DATABASE_URL", "")
    if not value:
        raise SystemExit(
            "Set E2E_DATABASE_URL to a local PostgreSQL server, for example "
            "postgresql://postgres:postgres@127.0.0.1:5432/postgres"
        )
    url = make_url(value).set(drivername="postgresql+psycopg")
    if url.host not in ("127.0.0.1", "localhost", "::1"):
        raise SystemExit("The end-to-end tests only run on a PostgreSQL server on this computer.")
    return url


def configure() -> URL:
    """Set the environment of the API and return the address of its database."""
    url = server_url().set(database=DATABASE)
    os.environ.update(
        {
            "ENVIRONMENT": "test",
            "DATABASE_URL": url.render_as_string(hide_password=False),
            "SUPABASE_URL": AUTH_URL,
            "FRONTEND_URL": WEB_URL,
            "CORS_ORIGINS": WEB_URL,
            "WHATSAPP_MODE": "dry-run",
        }
    )
    from app.core.config import Settings

    Settings.model_config["env_file"] = None
    return url
