"""M3 - profile reads and updates persist, and escalation attempts fail."""

import pytest

from app.models import EmployerProfile, Profile, WorkerProfile


def test_account_details_update_persists(client, onboard, db):
    employer = onboard("employer")
    response = client.patch(
        "/api/v1/me/profile",
        json={"full_name": "Ravi Kumar", "phone": "98765 43211", "preferred_language": "hi"},
        headers=employer.headers,
    )
    assert response.status_code == 200
    db.expire_all()
    stored = db.get(Profile, employer.id)
    assert (stored.full_name, stored.phone, stored.preferred_language) == ("Ravi Kumar", "+919876543211", "hi")
    assert response.json()["phone_verified"] is False  # typed in, not confirmed with a code


def test_contact_number_can_be_cleared_and_name_cannot(client, onboard, db):
    employer = onboard("employer", phone="98765 43211")
    client.patch("/api/v1/me/profile", json={"phone": "", "full_name": None}, headers=employer.headers)
    db.expire_all()
    stored = db.get(Profile, employer.id)
    assert stored.phone is None
    assert stored.full_name == "Test Person"


@pytest.mark.parametrize(
    "payload",
    [
        {"role": "employer"},
        {"role": "society_admin"},
        {"account_status": "active"},
        {"email": "someone-else@example.com"},
        {"id": "00000000-0000-0000-0000-000000000000"},
    ],
)
def test_protected_profile_fields_cannot_be_changed(client, onboard, db, payload):
    worker = onboard("worker")
    response = client.patch("/api/v1/me/profile", json=payload, headers=worker.headers)
    assert response.status_code == 422
    db.expire_all()
    stored = db.get(Profile, worker.id)
    assert stored.role == "worker"
    assert stored.email == worker.email


def test_worker_profile_update_persists(client, onboard, db):
    worker = onboard("worker")
    response = client.patch(
        "/api/v1/worker/profile",
        json={"general_location": "Madhapur, Hyderabad", "profile_information": "Cooking and cleaning"},
        headers=worker.headers,
    )
    assert response.status_code == 200
    db.expire_all()
    stored = db.get(WorkerProfile, worker.id)
    assert stored.general_location == "Madhapur, Hyderabad"
    assert stored.verification_status == "unverified"


def test_worker_cannot_self_verify(client, onboard):
    worker = onboard("worker")
    response = client.patch("/api/v1/worker/profile", json={"verification_status": "verified"}, headers=worker.headers)
    assert response.status_code == 422


def test_worker_text_limits_enforced(client, onboard):
    worker = onboard("worker")
    response = client.patch("/api/v1/worker/profile", json={"general_location": "x" * 121}, headers=worker.headers)
    assert response.status_code == 422


def test_employer_profile_and_society_affiliation(client, onboard, db, society):
    employer = onboard("employer")
    directory = client.get("/api/v1/employer/societies", headers=employer.headers).json()
    assert directory == [{"id": str(society.id), "society_name": "Green Meadows", "city": "Hyderabad"}]

    response = client.patch(
        "/api/v1/employer/profile",
        json={"household_address": "Flat 402, Tower B", "society_id": str(society.id)},
        headers=employer.headers,
    )
    assert response.status_code == 200
    assert response.json()["society"]["society_name"] == "Green Meadows"
    db.expire_all()
    assert db.get(EmployerProfile, employer.id).society_id == society.id

    cleared = client.patch("/api/v1/employer/profile", json={"society_id": None}, headers=employer.headers)
    assert cleared.json()["society"] is None


def test_employer_cannot_join_unknown_society(client, onboard):
    employer = onboard("employer")
    response = client.patch(
        "/api/v1/employer/profile",
        json={"society_id": "11111111-1111-1111-1111-111111111111"},
        headers=employer.headers,
    )
    assert response.status_code == 422


def test_users_only_ever_see_their_own_profile(client, onboard):
    first = onboard("worker", full_name="First Worker")
    second = onboard("worker", full_name="Second Worker")
    assert client.get("/api/v1/worker/profile", headers=first.headers).json()["profile"]["full_name"] == "First Worker"
    assert (
        client.get("/api/v1/worker/profile", headers=second.headers).json()["profile"]["full_name"] == "Second Worker"
    )
    # Updating with one token never touches the other user's row.
    client.patch("/api/v1/me/profile", json={"full_name": "Changed"}, headers=first.headers)
    assert client.get("/api/v1/me", headers=second.headers).json()["profile"]["full_name"] == "Second Worker"


def test_dashboards_include_alerts(client, onboard, connect):
    worker, employer = onboard("worker"), onboard("employer", full_name="Ravi Kumar")
    alerts = client.get("/api/v1/worker/dashboard", headers=worker.headers).json()["alerts"]
    assert alerts == [{"code": "worker_add_location", "level": "info", "params": {}, "link": "/worker/profile"}]
    body = client.get("/api/v1/employer/dashboard", headers=employer.headers).json()
    assert body["connected_workers"] == []
    assert [a["code"] for a in body["alerts"]] == ["employer_complete_profile"]

    employment_id = connect(worker, employer)
    alerts = client.get("/api/v1/worker/dashboard", headers=worker.headers).json()["alerts"]
    assert alerts[0] == {
        "code": "worker_check_terms",
        "level": "warning",
        "params": {"household": "Ravi Kumar"},
        "link": f"/worker/work/{employment_id}",
    }
    alerts = client.get("/api/v1/employer/dashboard", headers=employer.headers).json()["alerts"]
    assert alerts[0]["code"] == "employer_salary_not_set"
    assert alerts[0]["params"] == {"worker": "Test Person"}
    assert alerts[0]["link"] == f"/employer/workers/{employment_id}"
