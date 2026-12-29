"""Office helpers of a society: invited, approved and limited by the administrator."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import text

from app.models import AuditLog, SocietyHelper
from app.models.base import utcnow
from app.services.invitations import create_invitation, hash_token
from tests.conftest import PROFILE_DEFAULTS, notification_codes, requires_postgres

API = "/api/v1"
JOIN = f"{API}/onboarding/society-helper"
VALIDATE = f"{API}/invitations/validate"


def invite(client, admin, email="helper@example.com", **rights):
    body = {"name": "Meena Rao", "email": email, "rights": rights or {"homes": True}}
    response = client.post(f"{API}/society/helpers", json=body, headers=admin.headers)
    assert response.status_code == 201, response.text
    return response.json()["helper"], response.json()["invitation_url"].split("token=")[1]


def join(client, user, token):
    return client.post(JOIN, json={**PROFILE_DEFAULTS, "invitation_token": token}, headers=user.headers)


def code(response):
    return response.status_code, response.json()["error"]["code"]


def helpers(client, admin):
    return client.get(f"{API}/society/helpers", headers=admin.headers).json()


def answer(client, admin, helper_id, **body):
    return client.post(f"{API}/society/helpers/{helper_id}/answer", json=body, headers=admin.headers)


@pytest.fixture
def second_admin(client, make_user, db):
    from app.models import Society

    society = Society(society_name="Palm Court", address="Road 1", city="Pune", state="Maharashtra")
    db.add(society)
    db.commit()
    user = make_user("admin@palmcourt.example")
    created = create_invitation(
        db, society_id=society.id, email=user.email, created_by=None, ttl_hours=24, frontend_url=""
    )
    body = {**PROFILE_DEFAULTS, "invitation_token": created.token}
    assert client.post(f"{API}/onboarding/society-admin", json=body, headers=user.headers).status_code == 201
    return user


def test_joining_gives_no_access_until_the_administrator_approves(client, society_admin, make_user, db):
    invited, token = invite(client, society_admin, homes=True, workers=True)
    assert (invited["status"], invited["rights"]) == ("invited", {"homes": True, "workers": True, "report": False})
    checked = client.post(VALIDATE, json={"kind": "office_helper", "token": token}).json()
    assert (checked["society_name"], checked["invited_name"]) == ("Green Meadows", "Meena Rao")

    user = make_user("helper@example.com")
    profile = join(client, user, token)
    assert (profile.status_code, profile.json()["role"]) == (201, "society_helper")
    home = client.get(f"{API}/office/home", headers=user.headers).json()
    assert (home["status"], home["rights"], home["homes"]) == ("pending", [], None)
    for path in ("households", "workers", "report"):
        assert code(client.get(f"{API}/society/{path}", headers=user.headers)) == (403, "helper_not_active")

    # The administrator sees it: on the dashboard, as a message, and on the page.
    dashboard = client.get(f"{API}/society/dashboard", headers=society_admin.headers).json()
    assert dashboard["stats"]["helpers_waiting"] == 1
    assert "society_helpers_waiting" in [alert["code"] for alert in dashboard["alerts"]]
    assert "helper_joined" in notification_codes(client, society_admin)

    # The administrator may still change what was ticked in the invitation.
    assert answer(client, society_admin, invited["id"], accept=True, rights={"homes": True}).status_code == 200
    assert client.get(f"{API}/society/households", headers=user.headers).status_code == 200
    assert code(client.get(f"{API}/society/workers", headers=user.headers)) == (403, "helper_no_right")
    assert "helper_approved" in notification_codes(client, user)
    assert code(answer(client, society_admin, invited["id"], accept=False)) == (409, "already_answered")

    actions = {entry.action for entry in db.query(AuditLog).filter_by(entity_type="society_helper")}
    assert actions == {"helper_invited", "helper_joined", "helper_approved"}


def test_each_right_opens_only_its_own_pages(client, helper):
    allowed = {
        "homes": {"buildings", "households"},
        "workers": {"buildings", "households", "workers"},  # homes are needed to say where somebody works
        "report": {"report"},
    }
    for right, pages in allowed.items():
        user = helper(right)
        for page in ("buildings", "households", "workers", "report"):
            response = client.get(f"{API}/society/{page}", headers=user.headers)
            assert response.status_code == (200 if page in pages else 403), f"{right} -> {page}"
        # Changing homes needs the right for homes.
        added = client.post(f"{API}/society/buildings", json={"name": f"Tower {right}"}, headers=user.headers)
        assert added.status_code == (201 if right == "homes" else 403)


def test_a_helper_without_any_right_sees_nothing(client, helper):
    user = helper()
    home = client.get(f"{API}/office/home", headers=user.headers).json()
    assert (home["status"], home["rights"], home["alerts"]) == ("active", [], [])
    assert client.get(f"{API}/society/households", headers=user.headers).status_code == 403


def test_helpers_cannot_reach_what_belongs_to_administrators(client, helper, society_admin, make_user):
    user = helper("homes", "workers", "report")
    body = {"name": "Friend", "email": "friend@example.com", "rights": {"homes": True}}
    assert client.post(f"{API}/society/helpers", json=body, headers=user.headers).status_code == 403
    own = helpers(client, society_admin)[0]["id"]
    rights = client.put(f"{API}/society/helpers/{own}/rights", json={"report": True}, headers=user.headers)
    assert rights.status_code == 403
    assert (
        client.post(f"{API}/society/invitations", json={"email": "x@example.com"}, headers=user.headers).status_code
        == 403
    )


def test_ended_access_stops_at_once_and_a_new_invitation_works(client, helper, society_admin):
    user = helper("homes")
    entry = helpers(client, society_admin)[0]
    ended = client.post(
        f"{API}/society/helpers/{entry['id']}/end", json={"reason": "Left"}, headers=society_admin.headers
    )
    assert ended.json()[0]["status"] == "revoked"
    assert code(client.get(f"{API}/society/households", headers=user.headers)) == (403, "helper_not_active")
    home = client.get(f"{API}/office/home", headers=user.headers).json()
    assert (home["status"], home["note"]) == ("revoked", "Left")

    _, token = invite(client, society_admin, user.email, report=True)
    joined = client.post(f"{API}/office/join", json={"invitation_token": token}, headers=user.headers)
    assert joined.json()["status"] == "pending"
    again = client.post(f"{API}/office/join", json={"invitation_token": token}, headers=user.headers)
    assert code(again) == (409, "helper_busy")


def test_a_rejected_helper_reads_the_reason(client, society_admin, helper):
    user = helper("homes", approve=False)
    entry = helpers(client, society_admin)[0]
    answer(client, society_admin, entry["id"], accept=False, note="We do not know you.")
    home = client.get(f"{API}/office/home", headers=user.headers).json()
    assert (home["status"], home["note"]) == ("rejected", "We do not know you.")
    assert "helper_rejected" in notification_codes(client, user)


def test_a_link_works_once_for_the_invited_email_only(client, society_admin, make_user, onboard, db):
    invited, token = invite(client, society_admin, "right@example.com")
    assert db.get(SocietyHelper, uuid.UUID(invited["id"])).invitation_token_hash == hash_token(token)
    assert code(join(client, make_user("wrong@example.com"), token)) == (400, "invitation_email_mismatch")
    assert code(join(client, make_user("right@example.com", confirmed=False), token)) == (403, "email_not_verified")
    # An account with another role stays what it is.
    employer = onboard("employer", email="employer@example.com")
    _, other = invite(client, society_admin, employer.email)
    assert code(join(client, employer, other)) == (409, "profile_exists")
    assert client.get(f"{API}/me", headers=employer.headers).json()["profile"]["role"] == "employer"


def test_refused_links_say_why(client, society_admin, helper, db):
    def why(token):
        return code(client.post(VALIDATE, json={"kind": "office_helper", "token": token}))[1]

    assert why("x" * 43) == "invalid_invitation"
    _, first = invite(client, society_admin)
    entry, second = invite(client, society_admin)  # invited again: the older link stops working
    assert why(first) == "invitation_revoked"
    db.query(SocietyHelper).filter_by(status="invited").update({"expires_at": utcnow() - timedelta(minutes=1)})
    db.commit()
    assert why(second) == "invitation_expired"
    assert helpers(client, society_admin)[0]["status"] == "expired"
    taken_back = client.post(f"{API}/society/helpers/{entry['id']}/end", json={}, headers=society_admin.headers)
    assert taken_back.json()[0]["status"] == "revoked"
    # A link for a helper is no link for an administrator.
    _, third = invite(client, society_admin, "third@example.com")
    assert code(client.post(VALIDATE, json={"token": third})) == (400, "invalid_invitation")


def test_another_society_cannot_touch_the_helper(client, helper, society_admin, second_admin):
    helper("homes")
    entry = helpers(client, society_admin)[0]
    assert helpers(client, second_admin) == []
    for path, method, body in [
        ("answer", "POST", {"accept": True}),
        ("rights", "PUT", {"report": True}),
        ("end", "POST", {}),
    ]:
        response = client.request(
            method, f"{API}/society/helpers/{entry['id']}/{path}", json=body, headers=second_admin.headers
        )
        assert code(response) == (404, "helper_not_found")


def test_no_wage_reaches_a_helper(client, helper, society_admin, onboard, connect):
    """The same privacy as for administrators: names and numbers, never money."""
    worker, employer = onboard("worker"), onboard("employer")
    connect(worker, employer, salary=7654)
    household = client.get(f"{API}/employer/profile", headers=employer.headers).json()["employer"]["household_code"]
    user = helper("homes", "workers", "report")
    asked = client.post(f"{API}/society/households", json={"code": household}, headers=user.headers)
    assert asked.status_code == 201, asked.text
    client.post(f"{API}/employer/society/answer", json={"accept": True}, headers=employer.headers)
    for page in ("households", "workers", "report", "report/workers.csv", "report/households.csv"):
        response = client.get(f"{API}/society/{page}", headers=user.headers)
        assert response.status_code == 200
        assert "7654" not in response.text and "salary" not in response.text.lower(), page
    for private in ("/employer/dashboard", "/worker/dashboard", "/operator/overview", "/volunteer"):
        assert client.get(f"{API}{private}", headers=user.headers).status_code == 403


@requires_postgres
def test_the_database_keeps_the_rules(helper, engine):
    helper("homes")
    attempts = [
        "update society_helpers set user_id = null",
        "update society_helpers set decided_at = null",
        "update society_helpers set status = 'owner'",
    ]
    for statement in attempts:
        with pytest.raises(Exception), engine.begin() as connection:  # noqa: B017, PT011
            connection.execute(text(statement))
    with engine.begin() as connection:
        connection.execute(text("set local role authenticated"))
        with pytest.raises(Exception):  # noqa: B017, PT011
            connection.execute(text("select * from public.society_helpers"))
