"""M2.8 - the backend independently verifies Supabase access tokens."""

import uuid
from datetime import timedelta

import jwt
import pytest

from tests.conftest import OTHER_KEY, make_token

ME = "/api/v1/me"


def _get(client, token):
    return client.get(ME, headers={"Authorization": f"Bearer {token}"})


def test_valid_token_is_accepted(client, make_user):
    user = make_user()
    response = _get(client, user.token)
    assert response.status_code == 200
    body = response.json()
    assert body["user_id"] == str(user.id)
    assert body["has_profile"] is False


def test_missing_token_is_rejected(client):
    response = client.get(ME)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "not_authenticated"
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize(
    ("label", "kwargs", "code"),
    [
        ("expired", {"expires_in": timedelta(minutes=-5)}, "token_expired"),
        ("wrong audience", {"audience": "some-other-app"}, "invalid_token"),
        ("wrong issuer", {"issuer": "https://attacker.supabase.co/auth/v1"}, "invalid_token"),
        ("signed by another key", {"key": OTHER_KEY}, "invalid_token"),
        ("anon key used as session", {"role": "anon"}, "invalid_token"),
        ("service role key used as session", {"role": "service_role"}, "invalid_token"),
        ("anonymous sign-in", {"extra": {"is_anonymous": True}}, "invalid_token"),
    ],
)
def test_bad_tokens_are_rejected(client, label, kwargs, code):
    token = make_token(uuid.uuid4(), "x@example.com", **kwargs)
    response = _get(client, token)
    assert response.status_code == 401, label
    assert response.json()["error"]["code"] == code


def test_unsigned_alg_none_token_is_rejected(client):
    token = jwt.encode(
        {"sub": str(uuid.uuid4()), "aud": "authenticated", "role": "authenticated"}, key=None, algorithm="none"
    )
    assert _get(client, token).status_code == 401


def test_hs256_token_rejected_when_no_legacy_secret_configured(client):
    # Algorithm-confusion attempt: sign with HS256 using a guessable secret.
    token = make_token(uuid.uuid4(), "x@example.com", key="guessable-secret", algorithm="HS256")
    assert _get(client, token).status_code == 401


def test_garbage_token_is_rejected(client):
    assert _get(client, "not-a-jwt").status_code == 401


def test_non_uuid_subject_is_rejected(client):
    token = make_token(uuid.uuid4(), "x@example.com", extra={"sub": "admin"})
    assert _get(client, token).status_code == 401
