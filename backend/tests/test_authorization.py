"""M2.7/M2.9 - role-based authorization on every protected endpoint."""

import pytest

WORKER_ONLY = ["/api/v1/worker/profile", "/api/v1/worker/dashboard"]
EMPLOYER_ONLY = ["/api/v1/employer/profile", "/api/v1/employer/dashboard", "/api/v1/employer/societies"]
SOCIETY_ONLY = ["/api/v1/society/profile", "/api/v1/society/dashboard", "/api/v1/society/invitations"]
ALL_PROTECTED = WORKER_ONLY + EMPLOYER_ONLY + SOCIETY_ONLY


@pytest.fixture
def users(onboard, society_admin):
    return {"worker": onboard("worker"), "employer": onboard("employer"), "society_admin": society_admin}


@pytest.mark.parametrize("path", ALL_PROTECTED + ["/api/v1/me"])
def test_unauthenticated_requests_are_rejected(client, path):
    assert client.get(path).status_code == 401


def test_each_role_reaches_only_its_own_endpoints(client, users):
    allowed = {"worker": WORKER_ONLY, "employer": EMPLOYER_ONLY, "society_admin": SOCIETY_ONLY}
    for role, user in users.items():
        for path in ALL_PROTECTED:
            response = client.get(path, headers=user.headers)
            expected = 200 if path in allowed[role] else 403
            assert response.status_code == expected, f"{role} -> {path}: {response.status_code}"
            if expected == 403:
                assert response.json()["error"]["code"] == "role_forbidden"


def test_cross_role_writes_are_rejected(client, users):
    worker, employer, admin = users["worker"], users["employer"], users["society_admin"]
    assert (
        client.patch("/api/v1/employer/profile", json={"household_address": "x"}, headers=worker.headers).status_code
        == 403
    )
    assert (
        client.patch("/api/v1/worker/profile", json={"general_location": "x"}, headers=employer.headers).status_code
        == 403
    )
    assert client.patch("/api/v1/society/profile", json={"city": "Pune"}, headers=employer.headers).status_code == 403
    assert (
        client.patch("/api/v1/worker/profile", json={"general_location": "x"}, headers=admin.headers).status_code == 403
    )


def test_signed_in_user_without_profile_must_onboard(client, make_user):
    user = make_user()
    response = client.get("/api/v1/worker/dashboard", headers=user.headers)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "onboarding_required"


def test_suspended_account_is_blocked_everywhere(client, onboard, db):
    from app.models import Profile

    worker = onboard("worker")
    profile = db.get(Profile, worker.id)
    profile.account_status = "suspended"
    db.commit()
    for path in ["/api/v1/me", "/api/v1/worker/dashboard", "/api/v1/worker/profile"]:
        response = client.get(path, headers=worker.headers)
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "account_inactive"
