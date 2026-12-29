"""M2.10 - invitation-only society administrator registration."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.models import SocietyInvitation, SocietyMember
from app.services.invitations import create_invitation, hash_token
from tests.conftest import PROFILE_DEFAULTS

VALIDATE = "/api/v1/invitations/validate"
ACCEPT = "/api/v1/onboarding/society-admin"


def _invite(db, society, email, hours=24):
    return create_invitation(
        db, society_id=society.id, email=email, created_by=None, ttl_hours=hours, frontend_url="http://app"
    )


def _accept(client, user, token):
    return client.post(ACCEPT, json={**PROFILE_DEFAULTS, "invitation_token": token}, headers=user.headers)


def test_valid_invitation_can_be_checked_publicly(client, db, society):
    created = _invite(db, society, "New.Admin@Example.com")
    response = client.post(VALIDATE, json={"token": created.token})
    assert response.status_code == 200
    body = response.json()
    assert body["society_name"] == "Green Meadows"
    assert body["invited_email"] == "new.admin@example.com"
    assert created.url == f"http://app/register/society?token={created.token}"


def test_only_token_hash_is_stored(db, society):
    created = _invite(db, society, "a@example.com")
    stored = db.scalar(select(SocietyInvitation))
    assert stored.invitation_token_hash == hash_token(created.token)
    assert created.token not in stored.invitation_token_hash


def test_a_refused_link_says_why(client, db, society, make_user):
    """Only somebody with the secret link can ask, so the reason helps and reveals nothing."""

    def why(token):
        response = client.post(VALIDATE, json={"token": token})
        assert response.status_code == 400
        return response.json()["error"]["code"]

    assert why("x" * 43) == "invalid_invitation"
    old, new = _invite(db, society, "a@example.com"), _invite(db, society, "a@example.com")
    assert why(old.token) == "invitation_revoked"
    new.invitation.created_at = datetime.now(UTC) - timedelta(days=2)
    new.invitation.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db.commit()
    assert why(new.token) == "invitation_expired"
    user = make_user("b@example.com")
    used = _invite(db, society, user.email)
    assert _accept(client, user, used.token).status_code == 201
    assert why(used.token) == "invitation_used"


def test_expired_invitation_is_rejected(client, db, society, make_user):
    user = make_user("late@example.com")
    created = _invite(db, society, user.email)
    created.invitation.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    created.invitation.created_at = datetime.now(UTC) - timedelta(days=2)
    db.commit()
    assert client.post(VALIDATE, json={"token": created.token}).status_code == 400
    assert _accept(client, user, created.token).status_code == 400


def test_society_admin_registers_through_invitation(client, db, society, make_user):
    user = make_user("admin@example.com")
    created = _invite(db, society, user.email)
    response = _accept(client, user, created.token)
    assert response.status_code == 201
    assert response.json()["role"] == "society_admin"

    membership = db.scalar(select(SocietyMember).where(SocietyMember.user_id == user.id))
    assert membership.society_id == society.id
    assert membership.membership_role == "admin"
    db.refresh(created.invitation)
    assert created.invitation.used_at is not None
    assert created.invitation.used_by == user.id
    assert client.get("/api/v1/society/dashboard", headers=user.headers).status_code == 200


def test_invitation_is_single_use(client, db, society, make_user):
    first = make_user("shared@example.com")
    created = _invite(db, society, first.email)
    assert _accept(client, first, created.token).status_code == 201
    assert client.post(VALIDATE, json={"token": created.token}).status_code == 400
    # Even the same person cannot reuse it (they already have a profile -> 409).
    assert _accept(client, first, created.token).status_code == 409


def test_invitation_is_bound_to_invited_email(client, db, society, make_user):
    created = _invite(db, society, "intended@example.com")
    intruder = make_user("intruder@example.com")
    response = _accept(client, intruder, created.token)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invitation_email_mismatch"
    assert client.get("/api/v1/me", headers=intruder.headers).json()["has_profile"] is False


def test_reinviting_revokes_previous_link(client, db, society):
    old = _invite(db, society, "again@example.com")
    new = _invite(db, society, "again@example.com")
    assert client.post(VALIDATE, json={"token": old.token}).status_code == 400
    assert client.post(VALIDATE, json={"token": new.token}).status_code == 200


def test_unverified_email_cannot_accept_invitation(client, db, society, make_user):
    user = make_user("unverified@example.com", confirmed=False)
    created = _invite(db, society, user.email)
    assert _accept(client, user, created.token).status_code == 403


def test_existing_worker_cannot_accept_invitation(client, db, society, onboard):
    worker = onboard("worker", email="worker@example.com")
    created = _invite(db, society, worker.email)
    assert _accept(client, worker, created.token).status_code == 409


def test_society_admin_can_invite_co_admin_for_own_society(client, society_admin, society):
    response = client.post(
        "/api/v1/society/invitations", json={"email": "co@example.com"}, headers=society_admin.headers
    )
    assert response.status_code == 201
    body = response.json()
    assert body["invited_email"] == "co@example.com"
    token = body["invitation_url"].split("token=")[1]
    check = client.post(VALIDATE, json={"token": token}).json()
    assert check["society_name"] == society.society_name

    pending = client.get("/api/v1/society/invitations", headers=society_admin.headers).json()
    assert [p["invited_email"] for p in pending] == ["co@example.com"]
    assert "token" not in str(pending)


def test_workers_and_employers_cannot_create_invitations(client, onboard):
    for role in ("worker", "employer"):
        user = onboard(role)
        response = client.post("/api/v1/society/invitations", json={"email": "x@example.com"}, headers=user.headers)
        assert response.status_code == 403


def test_anonymous_cannot_create_invitations(client):
    assert client.post("/api/v1/society/invitations", json={"email": "x@example.com"}).status_code == 401
