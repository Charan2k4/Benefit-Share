"""M2.7/M2.9 - role-based authorization on every protected endpoint."""

import re
import uuid

import pytest
from fastapi.routing import APIRoute

WORKER_ONLY = ["/api/v1/worker/profile", "/api/v1/worker/dashboard"]
EMPLOYER_ONLY = ["/api/v1/employer/profile", "/api/v1/employer/dashboard", "/api/v1/employer/societies"]
SOCIETY_ONLY = [
    f"/api/v1/society/{page}"
    for page in (
        "profile",
        "dashboard",
        "invitations",
        "helpers",
        "buildings",
        "households",
        "workers",
        "report",
        "history",
    )
]
AGENCY_ONLY = [
    "/api/v1/agency/profile",
    "/api/v1/agency/dashboard",
    "/api/v1/agency/workers",
    "/api/v1/agency/placements",
    "/api/v1/agency/history",
]
OPERATOR_ONLY = [
    f"/api/v1/operator/{page}"
    for page in (
        "overview",
        "applications",
        "volunteers",
        "recoveries",
        "deletions",
        "societies",
        "invitations",
        "people",
        "history",
    )
]
ALL_PROTECTED = WORKER_ONLY + EMPLOYER_ONLY + SOCIETY_ONLY + AGENCY_ONLY + OPERATOR_ONLY


@pytest.fixture
def users(onboard, society_admin, agency, helper, volunteer, operator):
    return {
        "society_helper": helper("homes", "workers", "report"),
        "volunteer": volunteer(),
        "operator": operator,
        "worker": onboard("worker"),
        "employer": onboard("employer"),
        "society_admin": society_admin,
        "staffing_agency": agency(),
    }


@pytest.mark.parametrize("path", ALL_PROTECTED + ["/api/v1/me"])
def test_unauthenticated_requests_are_rejected(client, path):
    assert client.get(path).status_code == 401


def test_each_role_reaches_only_its_own_endpoints(client, users):
    allowed = {
        "worker": WORKER_ONLY,
        "employer": EMPLOYER_ONLY,
        "society_admin": SOCIETY_ONLY,
        "staffing_agency": AGENCY_ONLY,
        # Only what an administrator can allow. Everything else of the society stays closed.
        "society_helper": [f"/api/v1/society/{page}" for page in ("buildings", "households", "workers", "report")],
        "volunteer": [],
        "operator": OPERATOR_ONLY,
    }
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


# --------------------------------------------------------------------------- every route of the application
# Who may use the routes below a prefix. The longest matching prefix counts.
AREAS = {
    "/worker": {"worker"},
    "/employer": {"employer"},
    "/employments": {"worker", "employer"},
    "/agency": {"staffing_agency"},
    "/society": {"society_admin", "society_helper"},
    # A helper never manages helpers, administrators or the society itself, and sees no history.
    "/society/helpers": {"society_admin"},
    "/society/invitations": {"society_admin"},
    "/society/profile": {"society_admin"},
    "/society/dashboard": {"society_admin"},
    "/society/history": {"society_admin"},
    "/office": {"society_helper"},
    "/volunteer": {"volunteer", "worker", "employer", "society_admin", "staffing_agency"},
    "/operator": {"operator"},
}
# Everything else needs a login, except these. A new public route must be added here on purpose.
PUBLIC = {
    "GET /health",
    "GET /health/ready",
    "POST /invitations/validate",
    "GET /passport/{token}",
    # Only with DEMO_MODE on: names of sample accounts and a session that can only read.
    "GET /demo/people",
    "POST /demo/session",
    "GET /schemes",
    "GET /schemes/{slug}",
    "GET /webhooks/whatsapp",
    "POST /webhooks/whatsapp",
}


def _routes(application):
    for route in application.routes:
        if isinstance(route, APIRoute) and route.path.startswith("/api/v1"):
            for method in sorted(route.methods):
                yield method, route.path.removeprefix("/api/v1")


def test_every_route_checks_the_login_and_the_role(application, client, users):
    checked = 0
    for method, path in _routes(application):
        url = "/api/v1" + re.sub(r"\{\w+\}", str(uuid.uuid4()), path)
        if f"{method} {path}" in PUBLIC:
            continue
        assert client.request(method, url).status_code == 401, f"{method} {path} works without a login"
        area = max((prefix for prefix in AREAS if path == prefix or path.startswith(f"{prefix}/")), key=len, default="")
        for role, user in users.items() if area else ():
            if role not in AREAS[area]:
                response = client.request(method, url, headers=user.headers)
                assert response.status_code == 403, f"{role} -> {method} {path}: {response.status_code}"
                checked += 1
    assert checked > 700
