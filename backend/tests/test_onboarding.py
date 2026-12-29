"""M2 - joining with a confirmed number or email, and secure role assignment."""

import pytest

from app.models import EmployerProfile, Profile
from app.models.base import utcnow
from tests.conftest import PROFILE_DEFAULTS

ONBOARD = "/api/v1/onboarding"


def test_worker_joins_with_a_confirmed_mobile_number_and_no_email(client, make_user):
    user = make_user(phone="+919812345678")
    body = {**PROFILE_DEFAULTS, "account_type": "worker", "general_location": "Madhapur", "profile_information": "Cook"}
    response = client.post(ONBOARD, json=body, headers=user.headers)
    assert response.status_code == 201, response.text
    profile = response.json()
    assert (profile["role"], profile["account_status"]) == ("worker", "active")
    assert (profile["phone"], profile["phone_verified"], profile["email"]) == ("+919812345678", True, None)

    me = client.get("/api/v1/me", headers=user.headers).json()
    assert me["has_profile"] is True and me["profile"]["role"] == "worker"
    details = client.get("/api/v1/worker/profile", headers=user.headers).json()["worker"]
    assert (details["general_location"], details["profile_information"]) == ("Madhapur", "Cook")


def test_employer_joins_with_a_confirmed_email(client, make_user):
    user = make_user("Person@Example.com")
    response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "employer"}, headers=user.headers)
    assert response.status_code == 201
    profile = response.json()
    assert profile["role"] == "employer"
    assert profile["email"] == "person@example.com"  # from Supabase Auth, normalised
    assert profile["phone"] is None


def test_role_specific_profile_is_created(client, onboard):
    worker = onboard("worker")
    employer = onboard("employer")
    assert client.get("/api/v1/worker/profile", headers=worker.headers).status_code == 200
    assert client.get("/api/v1/employer/profile", headers=employer.headers).status_code == 200


def test_employer_needs_a_confirmed_email(client, make_user):
    body = {**PROFILE_DEFAULTS, "account_type": "employer"}
    # A confirmed mobile number is the login of workers. It does not make an employer.
    for user in (make_user(confirmed=False), make_user(phone="+919812345678")):
        response = client.post(ONBOARD, json=body, headers=user.headers)
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "email_not_verified"
    by_email = make_user()
    assert client.post(ONBOARD, json=body, headers=by_email.headers).status_code == 201


def test_employer_who_joined_with_a_number_before_keeps_the_account(client, make_user, db):
    user = make_user(phone="+919812345679")
    db.add(Profile(id=user.id, full_name="Ravi", role="employer", phone=user.phone, phone_verified_at=utcnow()))
    db.flush()
    db.add(EmployerProfile(user_id=user.id))
    db.commit()
    assert client.get("/api/v1/employer/dashboard", headers=user.headers).status_code == 200


def test_worker_needs_a_confirmed_mobile_number(client, make_user):
    # An email login alone, or a number whose SMS code was never entered, is not enough.
    for user in (make_user("worker@example.com"), make_user(phone="+919812345678", confirmed=False)):
        response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "worker"}, headers=user.headers)
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "phone_not_verified"
        assert client.get("/api/v1/me", headers=user.headers).json()["has_profile"] is False


def test_worker_number_is_never_taken_from_the_form(client, make_user):
    user = make_user(phone="+919812345678")
    body = {**PROFILE_DEFAULTS, "account_type": "worker", "phone": "+919999999999"}
    assert client.post(ONBOARD, json=body, headers=user.headers).status_code == 422


@pytest.mark.parametrize("role", ["society_admin", "staffing_agency", "admin"])
def test_other_roles_cannot_be_chosen_at_public_registration(client, make_user, role):
    user = make_user()
    response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": role}, headers=user.headers)
    assert response.status_code == 422
    assert client.get("/api/v1/me", headers=user.headers).json()["has_profile"] is False


def test_role_field_in_body_is_rejected(client, make_user):
    user = make_user()
    body = {**PROFILE_DEFAULTS, "account_type": "worker", "role": "society_admin"}
    assert client.post(ONBOARD, json=body, headers=user.headers).status_code == 422


def test_user_metadata_role_in_token_is_ignored(client, make_user):
    # make_token always embeds user_metadata.role = "society_admin".
    user = make_user()
    response = client.post(ONBOARD, json={**PROFILE_DEFAULTS, "account_type": "employer"}, headers=user.headers)
    assert response.json()["role"] == "employer"


def test_duplicate_onboarding_is_rejected(client, make_user):
    user = make_user("both@example.com", phone="+919812345678")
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
    body = {**PROFILE_DEFAULTS, "account_type": "employer", field: value}
    response = client.post(ONBOARD, json=body, headers=user.headers)
    assert response.status_code == 422
    assert response.json()["error"]["fields"][0]["field"] == field


@pytest.mark.parametrize(
    ("typed", "stored"),
    [
        ("+91 98765-43210", "+919876543210"),
        ("98765 43210", "+919876543210"),
        ("098765 43210", "+919876543210"),
        ("919876543210", "+919876543210"),
        ("0091 98765 43210", "+919876543210"),
        ("040 1234 5678", "+914012345678"),  # a landline is fine as a contact number
        ("+44 7700 900123", "+447700900123"),
        ("", None),
    ],
)
def test_employer_contact_number_is_optional_and_stored_with_country_code(client, make_user, typed, stored):
    body = {**PROFILE_DEFAULTS, "account_type": "employer", "phone": typed}
    profile = client.post(ONBOARD, json=body, headers=make_user().headers).json()
    assert (profile["phone"], profile["phone_verified"]) == (stored, False)


def test_validation_errors_do_not_echo_input(client, make_user):
    user = make_user()
    secret_looking = "<script>alert(1)</script>"
    body = {**PROFILE_DEFAULTS, "account_type": "employer", "phone": secret_looking}
    response = client.post(ONBOARD, json=body, headers=user.headers)
    assert secret_looking not in response.text
