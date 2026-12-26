"""Copies of papers: private storage, one person at a time, and the permission can be taken back."""

import json
import uuid

import pytest
from sqlalchemy import text

from app.models import FileShare
from tests.conftest import notification_codes, requires_postgres
from tests.test_row_level_security import _query
from tests.test_salary import ref

pytestmark = requires_postgres
API = "/api/v1"
FILES = f"{API}/worker/files"


def store(db, path, *, mime="image/jpeg", size=120_000):
    """What the phone does with the private storage before it tells the API."""
    db.execute(
        text(
            "insert into storage.objects (bucket_id, name, owner_id, metadata) "
            "values ('worker-files', :path, :owner, cast(:meta as jsonb))"
        ),
        {"path": path, "owner": path.split("/")[0], "meta": json.dumps({"mimetype": mime, "size": size})},
    )
    db.commit()


def register(client, worker, path, kind="aadhaar"):
    return client.post(FILES, json={"path": path, "kind": kind}, headers=worker.headers)


def upload(client, db, worker, **stored) -> str:
    path = f"{worker.id}/{uuid.uuid4()}.jpg"
    store(db, path, **stored)
    answer = register(client, worker, path)
    assert answer.status_code == 201, answer.text
    return path


@pytest.fixture
def asked_home(client, onboard, connect):
    """A worker who asked the household for help, so the household may be shown a paper."""
    worker, employer = onboard("worker", full_name="Lakshmi Devi"), onboard("employer", full_name="Ravi Kumar")
    job = connect(worker, employer)
    body = {"purpose": "health", "amount": 1000, "employment_ids": [job], "client_reference": ref()}
    asked = client.post(f"{API}/worker/assistance", json=body, headers=worker.headers)
    assert asked.status_code == 201, asked.text
    return worker, employer, asked.json()


def home(client, worker):
    return client.get(FILES, headers=worker.headers).json()


def test_a_copy_is_registered_only_after_it_arrived(client, db, onboard):
    worker, other = onboard("worker"), onboard("worker")
    path = f"{worker.id}/{uuid.uuid4()}.jpg"
    assert register(client, worker, path).json()["error"]["code"] == "file_not_uploaded"
    store(db, path)
    assert register(client, other, path).status_code == 404  # somebody else's folder
    for _ in range(2):  # the button was pressed twice
        assert register(client, worker, path).status_code == 201
    assert [(f["kind"], f["mime_type"]) for f in home(client, worker)["files"]] == [("aadhaar", "image/jpeg")]
    assert home(client, other)["files"] == []
    for wrong in ({"mime": "text/html"}, {"size": 6 * 1024 * 1024}):
        path = f"{worker.id}/{uuid.uuid4()}.jpg"
        store(db, path, **wrong)
        assert register(client, worker, path).json()["error"]["code"] == "file_type_invalid"


def test_one_home_may_look_until_the_worker_takes_it_back(client, db, asked_home, onboard):
    worker, employer, request = asked_home
    path = upload(client, db, worker)
    file = home(client, worker)["files"][0]["id"]
    open_it = f"{API}/files/{file}/open"
    assert client.post(open_it, headers=employer.headers).status_code == 404  # asking for help shows no papers
    [reader] = home(client, worker)["readers"]
    assert (reader["name"], reader["reason"]) == ("Ravi Kumar", "household")
    shares = f"{FILES}/{file}/shares"
    nobody = client.post(shares, json={"recipient_id": str(uuid.uuid4())}, headers=worker.headers)
    assert nobody.json()["error"]["code"] == "reader_not_allowed"
    shared = client.post(shares, json={"recipient_id": reader["recipient_id"]}, headers=worker.headers).json()
    [share] = shared["files"][0]["shares"]
    assert share["last_opened_at"] is None and "file_shared" in notification_codes(client, employer)
    seen = client.get(f"{API}/employer/assistance", headers=employer.headers).json()[0]["files"]
    assert [item["id"] for item in seen] == [file]

    assert client.post(open_it, headers=employer.headers).json() == {"path": path, "mime_type": "image/jpeg"}
    assert client.post(open_it, headers=onboard("employer").headers).status_code == 404
    assert home(client, worker)["files"][0]["shares"][0]["last_opened_at"] is not None  # the worker sees it
    client.post(f"{shares}/{share['id']}/stop", headers=worker.headers)
    assert client.post(open_it, headers=employer.headers).status_code == 404


def test_the_permission_ends_with_the_help(client, db, asked_home):
    worker, employer, request = asked_home
    upload(client, db, worker)
    state = home(client, worker)
    file, reader = state["files"][0]["id"], state["readers"][0]["recipient_id"]
    client.post(f"{FILES}/{file}/shares", json={"recipient_id": reader}, headers=worker.headers)
    client.post(f"{API}/worker/assistance/{request['id']}/close", headers=worker.headers)
    assert client.post(f"{API}/files/{file}/open", headers=employer.headers).status_code == 404
    assert home(client, worker)["readers"] == []


def test_a_removed_copy_is_gone_for_everybody(client, db, asked_home):
    worker, employer, _ = asked_home
    upload(client, db, worker)
    state = home(client, worker)
    file, reader = state["files"][0]["id"], state["readers"][0]["recipient_id"]
    client.post(f"{FILES}/{file}/shares", json={"recipient_id": reader}, headers=worker.headers)
    assert client.delete(f"{FILES}/{file}", headers=worker.headers).status_code == 204
    assert home(client, worker)["files"] == []
    for user in (worker, employer):
        assert client.post(f"{API}/files/{file}/open", headers=user.headers).status_code == 404


def test_the_storage_checks_the_permission_itself(client, db, engine, asked_home, onboard):
    """The app reads a file with the user's own login, so the rule stands in the database."""
    worker, employer, _ = asked_home
    path = upload(client, db, worker)
    look = "select name from storage.objects where bucket_id = 'worker-files'"

    def visible(user):
        return [row.name for row in _query(engine, "authenticated", user.id, look)]

    assert visible(worker) == [path] and visible(employer) == [] and visible(onboard("worker")) == []
    state = home(client, worker)
    file, reader = state["files"][0]["id"], state["readers"][0]["recipient_id"]
    client.post(f"{FILES}/{file}/shares", json={"recipient_id": reader}, headers=worker.headers)
    assert visible(employer) == [path] and visible(onboard("employer")) == []
    share = db.query(FileShare).one()
    client.post(f"{FILES}/{file}/shares/{share.id}/stop", headers=worker.headers)
    assert visible(employer) == []
