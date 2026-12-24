"""M4 - employment management: household codes, connection requests, approval,
multiple employments, confirmation letters and access control."""

import uuid

import pytest

from tests.conftest import this_month

API = "/api/v1"


def code_of(client, employer) -> str:
    return client.get(f"{API}/employer/profile", headers=employer.headers).json()["employer"]["household_code"]


@pytest.fixture
def people(onboard):
    return {
        "worker": onboard("worker", full_name="Lakshmi Devi"),
        "employer": onboard("employer", full_name="Ravi Kumar"),
        "employer2": onboard("employer", full_name="Meera Iyer"),
    }


# --------------------------------------------------------------------------- M4.1 / M4.6 household
def test_employer_gets_a_household_code_and_can_manage_household(client, people):
    employer = people["employer"]
    profile = client.get(f"{API}/employer/profile", headers=employer.headers).json()["employer"]
    assert len(profile["household_code"]) == 8 and profile["household_code"].isalnum()

    update = {"household_name": "Kumar residence", "household_size": 4, "household_address": "Flat 12B, Lake View"}
    response = client.patch(f"{API}/employer/profile", json=update, headers=employer.headers)
    assert response.status_code == 200
    saved = client.get(f"{API}/employer/profile", headers=employer.headers).json()["employer"]
    assert (saved["household_name"], saved["household_size"]) == ("Kumar residence", 4)


def test_regenerating_the_code_invalidates_the_old_one(client, people):
    employer, worker = people["employer"], people["worker"]
    old = code_of(client, employer)
    new = client.post(f"{API}/employer/household-code", headers=employer.headers).json()["household_code"]
    assert new != old
    assert (
        client.post(f"{API}/worker/households/preview", json={"code": old}, headers=worker.headers).status_code == 404
    )
    assert (
        client.post(f"{API}/worker/households/preview", json={"code": new}, headers=worker.headers).status_code == 200
    )


def test_household_size_is_validated(client, people):
    response = client.patch(f"{API}/employer/profile", json={"household_size": 0}, headers=people["employer"].headers)
    assert response.status_code == 422


# --------------------------------------------------------------------------- M4.2 requests
def test_preview_shows_only_public_household_details(client, people):
    employer, worker = people["employer"], people["worker"]
    client.patch(
        f"{API}/employer/profile",
        json={"household_name": "Kumar residence", "household_address": "Flat 12B, secret street"},
        headers=employer.headers,
    )
    preview = client.post(
        f"{API}/worker/households/preview", json={"code": code_of(client, employer).lower()}, headers=worker.headers
    ).json()
    assert preview == {
        "employer_name": "Ravi Kumar",
        "household_name": "Kumar residence",
        "society_name": None,
        "city": None,
    }
    assert "secret street" not in str(preview)


def test_worker_sends_request_and_employer_sees_it(client, people):
    worker, employer = people["worker"], people["employer"]
    sent = client.post(
        f"{API}/worker/connection-requests",
        json={"code": code_of(client, employer), "message": "I cook in the mornings"},
        headers=worker.headers,
    )
    assert sent.status_code == 201
    assert sent.json()["status"] == "pending"
    incoming = client.get(f"{API}/employer/connection-requests?status=pending", headers=employer.headers).json()
    assert len(incoming) == 1
    assert incoming[0]["worker"]["full_name"] == "Lakshmi Devi"
    assert incoming[0]["message"] == "I cook in the mornings"
    # The employer is notified of the new request.
    notes = client.get(f"{API}/notifications", headers=employer.headers).json()
    assert notes["unread"] == 1 and notes["items"][0]["code"] == "connection_request_received"


def test_duplicate_pending_request_is_rejected(client, people):
    worker, employer = people["worker"], people["employer"]
    code = code_of(client, employer)
    assert (
        client.post(f"{API}/worker/connection-requests", json={"code": code}, headers=worker.headers).status_code == 201
    )
    again = client.post(f"{API}/worker/connection-requests", json={"code": code}, headers=worker.headers)
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "request_pending"


def test_unknown_code_gives_a_clear_not_found(client, people):
    response = client.post(
        f"{API}/worker/connection-requests", json={"code": "ZZZZZZZZ"}, headers=people["worker"].headers
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "household_not_found"


def test_worker_can_cancel_own_pending_request(client, people):
    worker, employer = people["worker"], people["employer"]
    sent = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    ).json()
    cancelled = client.post(f"{API}/worker/connection-requests/{sent['id']}/cancel", headers=worker.headers)
    assert cancelled.json()["status"] == "cancelled"
    # A new request is allowed once the old one is closed.
    again = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    )
    assert again.status_code == 201


# --------------------------------------------------------------------------- M4.3 approval / rejection
def test_approval_creates_active_employment_and_notifies_worker(client, people):
    worker, employer = people["worker"], people["employer"]
    sent = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    ).json()
    # Nothing exists before approval.
    assert client.get(f"{API}/worker/employments", headers=worker.headers).json() == []

    body = {
        "work_description": "Cooking and cleaning",
        "start_date": this_month().isoformat(),
        "work_schedule": "Mon-Sat, 7-9 am",
        "payment_day": 5,
        "monthly_salary": 5000,
        "confirm_details": True,
    }
    approved = client.post(
        f"{API}/employer/connection-requests/{sent['id']}/approve", json=body, headers=employer.headers
    )
    assert approved.status_code == 200, approved.text
    detail = approved.json()
    assert detail["status"] == "active"
    assert detail["current_salary"] == "5000.00"
    assert detail["worker"]["full_name"] == "Lakshmi Devi"

    jobs = client.get(f"{API}/worker/employments", headers=worker.headers).json()
    assert [j["employer"]["full_name"] for j in jobs] == ["Ravi Kumar"]
    requests = client.get(f"{API}/worker/connection-requests", headers=worker.headers).json()
    assert requests[0]["status"] == "approved" and requests[0]["employment_id"] == detail["id"]
    codes = [n["code"] for n in client.get(f"{API}/notifications", headers=worker.headers).json()["items"]]
    assert "connection_approved" in codes


def test_approval_requires_explicit_confirmation(client, people):
    worker, employer = people["worker"], people["employer"]
    sent = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    ).json()
    body = {"work_description": "Cooking", "start_date": this_month().isoformat(), "confirm_details": False}
    response = client.post(
        f"{API}/employer/connection-requests/{sent['id']}/approve", json=body, headers=employer.headers
    )
    assert response.status_code == 422


def test_rejection_closes_request_without_employment(client, people):
    worker, employer = people["worker"], people["employer"]
    sent = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    ).json()
    rejected = client.post(
        f"{API}/employer/connection-requests/{sent['id']}/reject",
        json={"response_note": "We already have help"},
        headers=employer.headers,
    )
    assert rejected.json()["status"] == "rejected"
    assert client.get(f"{API}/worker/employments", headers=worker.headers).json() == []
    mine = client.get(f"{API}/worker/connection-requests", headers=worker.headers).json()[0]
    assert mine["response_note"] == "We already have help"
    codes = [n["code"] for n in client.get(f"{API}/notifications", headers=worker.headers).json()["items"]]
    assert "connection_rejected" in codes
    # It cannot be approved afterwards.
    body = {"work_description": "Cooking", "start_date": this_month().isoformat(), "confirm_details": True}
    late = client.post(f"{API}/employer/connection-requests/{sent['id']}/approve", json=body, headers=employer.headers)
    assert late.status_code == 409


def test_employer_cannot_answer_another_employers_request(client, people):
    worker, employer, other = people["worker"], people["employer"], people["employer2"]
    sent = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    ).json()
    body = {"work_description": "Cooking", "start_date": this_month().isoformat(), "confirm_details": True}
    response = client.post(f"{API}/employer/connection-requests/{sent['id']}/approve", json=body, headers=other.headers)
    assert response.status_code == 404
    assert client.get(f"{API}/employer/connection-requests", headers=other.headers).json() == []


def test_cannot_request_a_household_you_already_work_for(client, people, connect):
    worker, employer = people["worker"], people["employer"]
    connect(worker, employer)
    response = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "already_employed"


# --------------------------------------------------------------------------- M4.4 multiple employments
def test_worker_can_work_for_several_households_with_separate_terms(client, people, connect):
    worker = people["worker"]
    first = connect(worker, people["employer"], salary=5000, work="Cooking")
    second = connect(worker, people["employer2"], salary=3000, work="Cleaning")
    jobs = {j["id"]: j for j in client.get(f"{API}/worker/employments", headers=worker.headers).json()}
    assert set(jobs) == {first, second}
    assert jobs[first]["work_description"] == "Cooking" and jobs[first]["current_salary"] == "5000.00"
    assert jobs[second]["work_description"] == "Cleaning" and jobs[second]["current_salary"] == "3000.00"


def test_employer_sees_only_their_own_workers(client, people, connect, onboard):
    worker, employer, other = people["worker"], people["employer"], people["employer2"]
    first = connect(worker, employer)
    second_worker = onboard("worker", full_name="Sunita")
    second = connect(second_worker, other)
    mine = [e["id"] for e in client.get(f"{API}/employer/employments", headers=employer.headers).json()]
    assert mine == [first]
    # The other employer's employment is invisible (404, not 403, so ids cannot be probed).
    assert client.get(f"{API}/employments/{second}", headers=employer.headers).status_code == 404
    assert client.get(f"{API}/employments/{second}/salary", headers=employer.headers).status_code == 404
    assert client.get(f"{API}/employments/{second}/letter", headers=employer.headers).status_code == 404
    # Even for a shared worker, an employer sees only their own employment.
    connect(worker, other)
    jobs_seen_by_employer = client.get(f"{API}/employer/employments", headers=employer.headers).json()
    assert [e["id"] for e in jobs_seen_by_employer] == [first]


def test_employer_updates_terms_and_worker_must_reacknowledge(client, people, connect):
    worker, employer = people["worker"], people["employer"]
    employment_id = connect(worker, employer)
    ack = client.post(f"{API}/worker/employments/{employment_id}/acknowledge", headers=worker.headers)
    assert ack.json()["worker_acknowledged_at"] is not None
    updated = client.patch(
        f"{API}/employer/employments/{employment_id}",
        json={"work_schedule": "Mon-Fri, 8-10 am", "confirm_details": True},
        headers=employer.headers,
    ).json()
    assert updated["work_schedule"] == "Mon-Fri, 8-10 am"
    assert updated["worker_acknowledged_at"] is None


def test_either_party_can_end_employment_and_records_remain(client, people, connect):
    worker, employer = people["worker"], people["employer"]
    employment_id = connect(worker, employer)
    ended = client.post(
        f"{API}/employments/{employment_id}/end",
        json={"end_date": this_month().isoformat(), "reason": "Moved away"},
        headers=worker.headers,
    )
    assert ended.status_code == 200
    assert ended.json()["status"] == "ended"
    jobs = client.get(f"{API}/worker/employments", headers=worker.headers).json()
    assert jobs[0]["status"] == "ended"
    # After ending, the pair can connect again (new employment).
    again = client.post(
        f"{API}/worker/connection-requests", json={"code": code_of(client, employer)}, headers=worker.headers
    )
    assert again.status_code == 201


# --------------------------------------------------------------------------- M4.5 letters
def test_confirmation_letter_uses_real_employment_data(client, people, connect):
    worker, employer = people["worker"], people["employer"]
    client.patch(
        f"{API}/employer/profile",
        json={"household_name": "Kumar residence", "household_address": "Flat 12B, Lake View"},
        headers=employer.headers,
    )
    employment_id = connect(worker, employer, salary=5000, work="Cooking and cleaning")
    for user in (worker, employer):
        letter = client.get(f"{API}/employments/{employment_id}/letter", headers=user.headers)
        assert letter.status_code == 200
        body = letter.json()
        assert body["worker_name"] == "Lakshmi Devi" and body["employer_name"] == "Ravi Kumar"
        assert body["household_address"] == "Flat 12B, Lake View"
        assert body["work_description"] == "Cooking and cleaning"
        assert body["monthly_salary"] == "5000.00"
        assert body["employer_confirmed_at"] is not None
        assert body["worker_acknowledged_at"] is None  # not claimed until the worker confirms
        assert body["reference"].startswith("BS-EMP-")


def test_no_letter_without_an_approved_employment(client, people):
    response = client.get(f"{API}/employments/{uuid.uuid4()}/letter", headers=people["worker"].headers)
    assert response.status_code == 404


# --------------------------------------------------------------------------- access control
def test_society_admin_cannot_use_employment_endpoints(client, people, connect, society_admin):
    employment_id = connect(people["worker"], people["employer"])
    for path in [
        f"/employments/{employment_id}",
        f"/employments/{employment_id}/salary",
        f"/employments/{employment_id}/letter",
        f"/employments/{employment_id}/statement",
        "/employer/employments",
        "/worker/employments",
        "/worker/earnings",
        "/employer/salary-overview",
    ]:
        assert client.get(f"{API}{path}", headers=society_admin.headers).status_code == 403, path


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/worker/employments"),
        ("get", "/worker/earnings"),
        ("get", "/worker/connection-requests"),
        ("post", "/worker/households/preview"),
        ("get", "/employer/employments"),
        ("get", "/employer/connection-requests"),
        ("get", "/employer/salary-overview"),
        ("get", f"/employments/{uuid.uuid4()}"),
        ("get", f"/employments/{uuid.uuid4()}/letter"),
        ("get", "/notifications"),
    ],
)
def test_unauthenticated_requests_are_rejected(client, method, path):
    assert getattr(client, method)(f"{API}{path}").status_code == 401


def test_workers_cannot_call_employer_actions(client, people, connect):
    worker, employer = people["worker"], people["employer"]
    employment_id = connect(worker, employer)
    assert client.get(f"{API}/employer/employments", headers=worker.headers).status_code == 403
    response = client.post(
        f"{API}/employer/employments/{employment_id}/salary",
        json={"monthly_amount": 9999, "effective_month": "2026-01"},
        headers=worker.headers,
    )
    assert response.status_code == 403


def test_society_dashboard_shows_counts_only(client, people, connect, society, society_admin):
    employer = people["employer"]
    client.patch(f"{API}/employer/profile", json={"society_id": str(society.id)}, headers=employer.headers)
    employment_id = connect(people["worker"], employer, salary=5000)
    client.post(
        f"{API}/employer/employments/{employment_id}/payments",
        json={
            "amount": 1000,
            "payment_date": this_month().isoformat(),
            "period_month": f"{this_month():%Y-%m}",
            "payment_method": "cash",
            "client_reference": str(uuid.uuid4()),
        },
        headers=employer.headers,
    )
    home = client.get(f"{API}/society/households", headers=society_admin.headers).json()[0]
    client.post(f"{API}/society/households/{home['id']}/answer", json={"accept": True}, headers=society_admin.headers)
    body = client.get(f"{API}/society/dashboard", headers=society_admin.headers).json()
    assert body["stats"]["workers_in_homes"] == 1
    text = str(body)
    for private in ("Lakshmi", "cash", "salary", "payment", "amount"):
        assert private not in text
