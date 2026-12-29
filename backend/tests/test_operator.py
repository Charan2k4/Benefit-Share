"""The BenefitShare team: who gets in, what they decide, and what they never see."""

import uuid

import httpx
import pytest
from pydantic import SecretStr

from app import cli
from app.api import deps
from app.core.config import get_settings
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import AuditLog, Profile
from tests.conftest import AGENCY_APPLICATION, PROFILE_DEFAULTS, new_phone, notification_codes

API = "/api/v1"


def call(client, user, method, path, body=None, status=200):
    response = client.request(method, f"{API}/operator{path}", json=body, headers=user.headers)
    assert response.status_code == status, response.text
    return response.json() if response.content else None


def refused(client, user, method, path, body=None):
    response = client.request(method, f"{API}/operator{path}", json=body, headers=user.headers)
    return response.status_code, response.json()["error"]["code"]


def me(client, user):
    return client.get(f"{API}/me", headers=user.headers).json()


def apply(client, user, **changes):
    sent = client.post(f"{API}/onboarding/application", json={**AGENCY_APPLICATION, **changes}, headers=user.headers)
    assert sent.status_code == 201, sent.text
    return sent.json()["id"]


# --------------------------------------------------------------------------- who gets in
@pytest.mark.parametrize("path", ["", "/volunteer", "/society-admin", "/society-helper", "/application"])
@pytest.mark.parametrize("field", ["role", "account_type", "kind"])
def test_nobody_can_register_as_an_operator(client, make_user, path, field):
    user = make_user()
    body = {**PROFILE_DEFAULTS, "account_type": "employer", field: "operator"}
    assert client.post(f"{API}/onboarding{path}", json=body, headers=user.headers).status_code == 422
    assert me(client, user)["has_profile"] is False


def test_a_role_cannot_be_changed_by_editing_a_request(client, onboard):
    user = onboard("employer")
    for change in ({"role": "operator"}, {"account_status": "active"}):
        assert client.patch(f"{API}/me/profile", json=change, headers=user.headers).status_code == 422
    assert me(client, user)["profile"]["role"] == "employer"


def test_the_first_operator_is_made_on_the_server(client, make_user, onboard, capsys, db):
    assert cli.main(["create-operator", "--email", "team@example.com", "--name", "Asha"]) == 2
    assert "Add user" in capsys.readouterr().err  # it explains what to do first
    make_user("waiting@example.com", confirmed=False)
    assert cli.main(["create-operator", "--email", "waiting@example.com", "--name", "Asha"]) == 2
    employer = onboard("employer", email="ravi@example.com")
    assert cli.main(["create-operator", "--email", "ravi@example.com", "--name", "Ravi"]) == 2
    assert me(client, employer)["profile"]["role"] == "employer"

    user = make_user("team@example.com")
    assert cli.main(["create-operator", "--email", "Team@Example.com", "--name", "Asha Verma"]) == 0
    assert me(client, user)["profile"]["role"] == "operator"
    assert call(client, user, "GET", "/overview")["users"] == 2
    assert cli.main(["create-operator", "--email", "team@example.com", "--name", "Asha"]) == 2
    assert cli.main(["list-operators"]) == 0
    assert "team@example.com" in capsys.readouterr().out

    assert cli.main(["stop-operator", "--email", "ravi@example.com"]) == 2
    assert cli.main(["stop-operator", "--email", "team@example.com"]) == 0
    assert refused(client, user, "GET", "/overview") == (403, "account_inactive")
    assert cli.main(["create-operator", "--email", "team@example.com", "--name", "Asha"]) == 0  # back again
    call(client, user, "GET", "/overview")
    assert db.query(AuditLog).filter(AuditLog.action.like("operator_%")).count() == 3


def test_an_operator_is_nobody_else(client, operator):
    for path in ("/worker/dashboard", "/employer/dashboard", "/society/dashboard", "/agency/dashboard", "/volunteer"):
        assert client.get(f"{API}{path}", headers=operator.headers).status_code == 403


# --------------------------------------------------------------------------- applications
def test_an_agency_is_approved_by_an_operator(client, operator, make_user, db):
    user = make_user("asha@agency.example")
    application_id = apply(client, user)
    assert me(client, user)["application"]["status"] == "pending"
    before = call(client, operator, "GET", "/overview")
    assert (before["agency_applications"], before["waiting"], before["agencies"]) == (1, 1, 0)
    shown = call(client, operator, "GET", "/applications")[0]
    assert (shown["organisation_name"], shown["applicant_email"], shown["gst_number"]) == (
        "Helping Hands Staffing",
        "asha@agency.example",
        "36ABCDE1234F1Z5",
    )
    after = call(client, operator, "POST", f"/applications/{application_id}/decision", {"decision": "approve"})
    assert (after["agency_applications"], after["agencies"]) == (0, 1)
    assert me(client, user)["profile"]["role"] == "staffing_agency"
    assert client.get(f"{API}/agency/dashboard", headers=user.headers).status_code == 200
    entry = db.query(AuditLog).filter_by(action="application_approved").one()
    assert (entry.actor_id, entry.actor_role) == (operator.id, "operator")
    twice = refused(client, operator, "POST", f"/applications/{application_id}/decision", {"decision": "approve"})
    assert twice == (409, "already_answered")


def test_a_rejected_agency_reads_why_and_can_send_it_again(client, operator, make_user):
    user = make_user()
    path = f"/applications/{apply(client, user)}/decision"
    assert refused(client, operator, "POST", path, {"decision": "reject"}) == (422, "reason_needed")
    call(client, operator, "POST", path, {"decision": "reject", "reason": "Please add your GST number."})
    state = me(client, user)["application"]
    assert (state["status"], state["decision_note"]) == ("rejected", "Please add your GST number.")
    assert client.get(f"{API}/agency/dashboard", headers=user.headers).status_code == 403
    assert len(call(client, operator, "GET", "/applications?status=rejected")) == 1
    apply(client, user)


def test_a_volunteer_waits_for_an_operator(client, operator, volunteer, onboard):
    user = volunteer()
    assert me(client, user)["profile"]["role"] == "volunteer"
    worker = onboard("worker")
    client.post(f"{API}/worker/paper-help", json={"kind": "ration_card", "city": "Hyderabad"}, headers=worker.headers)
    home = client.get(f"{API}/volunteer", headers=user.headers).json()
    assert (home["profile"]["status"], home["open_requests"]) == ("pending", [])

    path = f"/volunteers/{user.id}/decision"
    assert refused(client, operator, "POST", path, {"decision": "approve"}) == (422, "identity_not_checked")
    listed = call(client, operator, "POST", path, {"decision": "approve", "identity_checked": True})
    assert (listed[0]["status"], listed[0]["role"]) == ("active", "volunteer")
    assert len(client.get(f"{API}/volunteer", headers=user.headers).json()["open_requests"]) == 1
    assert "volunteer_approved" in notification_codes(client, user)

    call(client, operator, "POST", f"/volunteers/{user.id}/stop", {"reason": "Asked for money"})
    home = client.get(f"{API}/volunteer", headers=user.headers).json()
    assert (home["profile"]["status"], home["open_requests"]) == ("stopped", [])


def test_a_rejected_volunteer_can_ask_again(client, operator, volunteer):
    user = volunteer()
    call(client, operator, "POST", f"/volunteers/{user.id}/decision", {"decision": "reject", "reason": "Not reached"})
    home = client.get(f"{API}/volunteer", headers=user.headers).json()
    assert (home["profile"]["status"], home["profile"]["decision_reason"]) == ("rejected", "Not reached")
    details = {"contact_phone": "98765 43210", "city": "Pune", "skills": ["bank"], "times": ["weekend_morning"]}
    again = client.put(f"{API}/volunteer", json=details, headers=user.headers).json()
    assert again["profile"]["status"] == "pending"


# --------------------------------------------------------------------------- lost numbers
def test_a_lost_number_needs_an_identity_check(client, application, operator, onboard, make_user, connect):
    worker, employer = onboard("worker", full_name="Lakshmi Devi"), onboard("employer", full_name="Ravi Kumar")
    connect(worker, employer)
    new = make_user(phone=new_phone())
    body = {"full_name": "Lakshmi Devi", "old_phone": worker.phone}
    assert client.post(f"{API}/onboarding/recovery", json=body, headers=new.headers).status_code == 201
    request = call(client, operator, "GET", "/recoveries")[0]
    assert (request["account_name"], request["ask"]) == (
        "Lakshmi Devi",
        [{"name": "Ravi Kumar", "contact": employer.email}],
    )
    path = f"/recoveries/{request['id']}/decision"
    assert refused(client, operator, "POST", path, {"decision": "approve"}) == (422, "identity_not_checked")
    # Without the secret key nothing changes, and the answer says what is missing.
    checked = {"decision": "approve", "identity_checked": True}
    assert refused(client, operator, "POST", path, checked) == (503, "service_unavailable")

    transport = httpx.MockTransport(lambda _: httpx.Response(200, json={}))
    settings = get_settings().model_copy(update={"supabase_secret_key": SecretStr("test")})
    application.dependency_overrides[deps.get_supabase_admin] = lambda: (
        lambda: SupabaseAdmin(settings, httpx.Client(transport=transport))
    )
    try:
        assert call(client, operator, "POST", path, checked) == []
    finally:
        del application.dependency_overrides[deps.get_supabase_admin]
    assert call(client, operator, "GET", f"/people/{worker.id}")["phone"] == new.phone


# --------------------------------------------------------------------------- societies and invitations
SOCIETY = {"society_name": "Palm Residency", "address": "Road 12", "city": "Hyderabad", "state": "Telangana"}


def test_a_society_and_its_administrator(client, operator, make_user):
    society = call(client, operator, "POST", "/societies", SOCIETY, 201)[0]
    assert (society["administrators"], society["homes"]) == (0, 0)
    assert refused(client, operator, "POST", "/societies", SOCIETY) == (409, "society_exists")

    link = call(
        client, operator, "POST", "/invitations", {"society_id": society["id"], "email": "Anita@Example.com"}, 201
    )
    token = link["url"].split("/register/society?token=")[1]
    listed = call(client, operator, "GET", "/invitations")
    assert (listed[0]["status"], listed[0]["email"], listed[0]["used_at"]) == ("active", "anita@example.com", None)
    assert token not in str(listed)

    user = make_user("anita@example.com")
    joined = client.post(
        f"{API}/onboarding/society-admin", json={**PROFILE_DEFAULTS, "invitation_token": token}, headers=user.headers
    )
    assert joined.json()["role"] == "society_admin"  # no approval after a valid invitation
    assert client.get(f"{API}/society/dashboard", headers=user.headers).status_code == 200
    assert call(client, operator, "GET", "/invitations")[0]["status"] == "used"
    assert call(client, operator, "GET", "/societies")[0]["administrators"] == 1
    used = call(client, operator, "GET", "/invitations")[0]
    assert refused(client, operator, "POST", f"/invitations/{used['id']}/revoke") == (409, "invitation_closed")


def test_an_invitation_can_be_taken_back(client, operator, society, make_user):
    link = call(client, operator, "POST", "/invitations", {"society_id": str(society.id), "email": "a@b.example"}, 201)
    invitation = call(client, operator, "GET", "/invitations")[0]
    assert call(client, operator, "POST", f"/invitations/{invitation['id']}/revoke")[0]["status"] == "revoked"
    token = link["url"].split("token=")[1]
    answer = client.post(f"{API}/invitations/validate", json={"token": token})
    assert answer.json()["error"]["code"] == "invitation_revoked"


def test_an_email_that_has_an_account_is_not_invited(client, operator, society, onboard):
    employer = onboard("employer")
    body = {"society_id": str(society.id), "email": employer.email}
    assert refused(client, operator, "POST", "/invitations", body) == (409, "email_has_account")


# --------------------------------------------------------------------------- accounts
def test_people_can_be_found(client, operator, onboard, volunteer, helper):
    worker = onboard("worker", full_name="Lakshmi 100% Devi")
    onboard("employer", full_name="Ravi Kumar")
    volunteer()
    helper("homes", approve=False)

    def names(query):
        page = call(client, operator, "GET", f"/people?{query}")
        assert page["total"] == len(page["people"])
        return {person["full_name"] for person in page["people"]}

    assert names("search=lakshmi") == {"Lakshmi 100% Devi"}
    assert names("search=100%25") == {"Lakshmi 100% Devi"}  # % is a letter here, not "everything"
    assert names("search=_") == set()
    assert names(f"search={worker.phone[-6:]}") == {"Lakshmi 100% Devi"}
    assert names("role=employer") == {"Ravi Kumar"}
    assert names("approval=pending") == {"Kiran Rao", "Office Helper"}
    assert names("status=suspended") == set()
    assert len(names("")) == 6


def test_a_paused_account_is_locked_out_and_comes_back(client, operator, onboard, connect, db):
    worker, employer = onboard("worker"), onboard("employer")
    job = connect(worker, employer, salary=5000)
    path = f"/people/{employer.id}"
    assert call(client, operator, "GET", path)["can_suspend"] is True
    person = call(client, operator, "POST", f"{path}/suspend", {"reason": "Reported by a worker"})
    assert (person["account_status"], person["can_reactivate"]) == ("suspended", True)
    assert (
        client.get(f"{API}/employer/dashboard", headers=employer.headers).json()["error"]["code"] == "account_inactive"
    )
    # The worker's records stay.
    assert client.get(f"{API}/employments/{job}", headers=worker.headers).status_code == 200
    assert refused(client, operator, "POST", f"{path}/suspend", {"reason": "Again"}) == (409, "account_changed")
    person = call(client, operator, "POST", f"{path}/reactivate", {"reason": "It was a mistake"})
    assert [entry["action"] for entry in person["history"][:2]] == ["account_reactivated", "account_suspended"]
    assert person["history"][0]["by"] == "Asha Operator"
    assert client.get(f"{API}/employer/dashboard", headers=employer.headers).status_code == 200
    assert refused(client, operator, "POST", f"/people/{operator.id}/suspend", {"reason": "Myself"}) == (
        409,
        "operator_account",
    )
    assert refused(client, operator, "POST", f"/people/{uuid.uuid4()}/suspend", {"reason": "Who"})[0] == 404


def test_an_unused_account_with_the_wrong_role_can_start_again(client, operator, make_user, db):
    """Somebody joined as an employer by mistake. Nothing was recorded, so they may choose again."""
    user = make_user("mistake@example.com")
    client.post(f"{API}/onboarding", json={**PROFILE_DEFAULTS, "account_type": "employer"}, headers=user.headers)
    path = f"/people/{user.id}"
    assert call(client, operator, "GET", path)["reset_problem"] is None
    call(client, operator, "POST", f"{path}/reset-setup", {"reason": "Wrong choice"}, 204)
    assert me(client, user)["has_profile"] is False
    entry = db.query(AuditLog).filter_by(action="account_setup_reset").one()
    assert (entry.entity_id, entry.actor_id, entry.details["reason"]) == (user.id, operator.id, "Wrong choice")
    apply(client, user)  # the same login now asks to join as an agency


def test_an_account_with_records_keeps_its_role(client, operator, onboard, connect, agency, society_admin, db):
    worker, employer = onboard("worker"), onboard("employer")
    connect(worker, employer)
    expected = [
        (worker, "records"),
        (employer, "records"),
        (agency(), "role"),
        (society_admin, "role"),
        (operator, "role"),
    ]
    for user, problem in expected:
        path = f"/people/{user.id}"
        assert call(client, operator, "GET", path)["reset_problem"] == problem
        assert refused(client, operator, "POST", f"{path}/reset-setup", {"reason": "Try"}) == (409, "account_in_use")
        assert db.get(Profile, user.id) is not None


def test_the_team_sees_no_wages_and_no_private_help(client, operator, onboard, connect, make_user):
    worker, employer = onboard("worker"), onboard("employer")
    job = connect(worker, employer, salary=7654)
    ask = {"kind": "gift", "purpose": "health", "message": "Secret illness", "employment_ids": [job]}
    asked = client.post(
        f"{API}/worker/assistance",
        json={**ask, "amount": 4321, "client_reference": str(uuid.uuid4())},
        headers=worker.headers,
    )
    assert asked.status_code == 201, asked.text
    seen = ""
    for path in ("overview", "applications", "volunteers", "recoveries", "deletions", "societies", "invitations"):
        seen += str(call(client, operator, "GET", f"/{path}"))
    for path in ("people", f"people/{worker.id}", f"people/{employer.id}", "history"):
        seen += str(call(client, operator, "GET", f"/{path}"))
    for secret in ("7654", "4321", "Secret illness", "salary", "Cooking and cleaning"):
        assert secret not in seen, secret


def test_the_history_of_the_team(client, operator, society):
    call(client, operator, "POST", "/invitations", {"society_id": str(society.id), "email": "a@b.example"}, 201)
    entries = call(client, operator, "GET", "/history")
    assert [(entry["action"], entry["by"]) for entry in entries] == [
        ("administrator_invited", "Asha Operator"),
        ("operator_created", "command line"),
    ]


def test_an_operator_account_is_not_closed_in_the_app(client, operator):
    view = client.get(f"{API}/me/deletion", headers=operator.headers).json()
    assert view["blocked"] == "operator_account"
