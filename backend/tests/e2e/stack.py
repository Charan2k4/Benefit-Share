"""Start the API and the auth stand-in on a fresh database: python -m tests.e2e.stack"""

import asyncio
from pathlib import Path

import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text

from tests.e2e.environment import API_PORT, AUTH_PORT, DATABASE, configure, server_url

BACKEND = Path(__file__).resolve().parents[2]


def fresh_database(url) -> None:
    """Remove the database of the last run (only this one) and build a new one with the real migrations."""
    server = create_engine(server_url(), isolation_level="AUTOCOMMIT")
    with server.connect() as db:
        db.execute(text(f"drop database if exists {DATABASE} with (force)"))
        db.execute(text(f"create database {DATABASE}"))
    server.dispose()
    engine = create_engine(url)
    with engine.connect() as db:
        connection = db.connection.driver_connection
        connection.autocommit = True
        connection.execute((BACKEND / "tests/sql/supabase_stub.sql").read_text(encoding="utf-8"))
    engine.dispose()
    command.upgrade(Config(str(BACKEND / "alembic.ini")), "head")
    from app.cli import main as operator

    operator(["load-schemes"])


async def serve(url) -> None:
    from app.main import app
    from tests.e2e.auth_server import create_auth_app

    auth = create_auth_app(create_engine(url))
    servers = [
        uvicorn.Server(uvicorn.Config(target, host="127.0.0.1", port=port, log_level="warning"))
        for target, port in ((app, API_PORT), (auth, AUTH_PORT))
    ]
    print(f"API on port {API_PORT}, auth stand-in on port {AUTH_PORT}", flush=True)
    await asyncio.gather(*(server.serve() for server in servers))


if __name__ == "__main__":
    database_url = configure()
    fresh_database(database_url)
    asyncio.run(serve(database_url))
