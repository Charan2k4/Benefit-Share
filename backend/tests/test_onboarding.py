"""M2.1/M2.3/M2.4 - registration, email verification handling and secure role assignment."""

import pytest

from tests.conftest import PROFILE_DEFAULTS

ONBOARD = "/api/v1/onboarding"


@pytest.mark.parametrize("account_type", ["worker", "employer"])
def test_public_registration_creates_profile_with_requested_role(client, make_user, account_type):
    user = make_user("Person@Example.com")
    response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": account_type}, headers=user.headers)
    assert response.status_code == 201
    profile = response.json()
    assert profile["role"] == account_type
    assert profile["account_status"] == "active"
    assert profile["email"] == "person@example.com"  # taken from the verified token, normalised

    me = client.get("/api/v1/me", headers=user.headers).json()
    assert me["has_profile"] is True
    assert me["profile"]["role"] == account_type


def test_role_specific_profile_is_created(client, onboard):
    worker = onboard("worker")
    employer = onboard("employer")
    assert client.get("/api/v1/worker/profile", headers=worker.headers).status_code == 200
    assert client.get("/api/v1/employer/profile", headers=employer.headers).status_code == 200


def test_unverified_email_cannot_onboard(client, make_user):
    user = make_user(confirmed=False)
    response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "worker"}, headers=user.headers)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "email_not_verified"


def test_society_admin_cannot_be_chosen_at_public_registration(client, make_user):
    user = make_user()
    response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "society_admin"}, headers=user.headers)
    assert response.status_code == 422
    assert client.get("/api/v1/me", headers=user.headers).json()["has_profile"] is False


def test_role_field_in_body_is_rejected(client, make_user):
    user = make_user()
    body = {**PROFILE_DEFAULTS, "account_type": "worker", "role": "society_admin"}
    assert client.post(ONBOARD, json=body, headers=user.headers).status_code == 422


def test_user_metadata_role_in_token_is_ignored(client, make_user):
    # make_token always embeds user_metadata.role = "society_admin".
    user = make_user()
    response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "worker"}, headers=user.headers)
    assert response.json()["role"] == "worker"


def test_duplicate_onboarding_is_rejected(client, make_user):
    user = make_user()
    first = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "worker"}, headers=user.headers)
    assert first.status_code == 201
    # A worker cannot become an employer by registering again.
    second = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "employer"}, headers=user.headers)
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "profile_exists"
    assert client.get("/api/v1/me", headers=user.headers).json()["profile"]["role"] == "worker"


def test_unauthenticated_onboarding_is_rejected(client):
    assert client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "worker"}).status_code == 401


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("full_name", "A"),
        ("full_name", "x" * 101),
        ("phone", "12345"),
        ("phone", "not-a-phone"),
        ("preferred_language", "xx"),
    ],
)
def test_invalid_input_is_rejected(client, make_user, field, value):
    user = make_user()
    body = {**PROFILE_DEFAULTS, "account_type": "worker", field: value}
    response = client.post(ONBOARD, json=body, headers=user.headers)
    assert response.status_code == 422
    assert response.json()["error"]["fields"][0]["field"] == field


def test_phone_is_optional_and_normalised(client, make_user):
    user = make_user()
    body = {**PROFILE_DEFAULTS, "account_type": "employer", "phone": "+91 98765-43210"}
    assert client.post(ONBOARD, json=body, headers=user.headers).json()["phone"] == "+919876543210"
    user2 = make_user()
    body2 = {"account_type": "worker", "full_name": "No Phone", "preferred_language": "hi"}
    profile = client.post(ONBOARD, json=body2, headers=user2.headers).json()
    assert profile["phone"] is None
    assert profile["preferred_language"] == "hi"


def test_validation_errors_do_not_echo_input(client, make_user):
    user = make_user()
    secret_looking = "<script>alert(1)</script>"
    body = {**PROFILE_DEFAULTS, "account_type": "worker", "phone": secret_looking}
    response = client.post(ONBOARD, json=body, headers=user.headers)
    assert secret_looking not in response.text
