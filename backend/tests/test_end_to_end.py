"""End-to-end: the 17 required M1-M5 scenarios, in order, through the HTTP API.

Only the Supabase sign-up itself is simulated (an auth.users row plus a token
signed like Supabase's). Everything after that is the real application: JWT
verification, onboarding, role checks, employment workflow, salary rules and,
when run with TEST_DATABASE_URL, the real SQL migrations and RLS policies.
"""

import uuid

from app.services.invitations import create_invitation
from tests.conftest import PROFILE_DEFAULTS, month_param, this_month

API = "/api/v1"
MONTH = month_param(this_month())


def test_m1_to_m5_end_to_end(client, make_user, db, society):
    # 1. Worker signs in with an SMS code (no email needed) -> onboarding as worker.
    worker = make_user(phone="+919812345678")
    r = client.post(
        f"{API}/onboarding",
        json={**PROFILE_DEFAULTS, "account_type": "worker", "full_name": "Lakshmi Devi"},
        headers=worker.headers,
    )
    assert r.status_code == 201 and r.json()["role"] == "worker"

    # 2. Two employers register and log in.
    employer = make_user("ravi@example.com")
    employer2 = make_user("meera@example.com")
    for user, name in [(employer, "Ravi Kumar"), (employer2, "Meera Iyer")]:
        r = client.post(
            f"{API}/onboarding",
            json={**PROFILE_DEFAULTS, "account_type": "employer", "full_name": name},
            headers=user.headers,
        )
        assert r.status_code == 201 and r.json()["role"] == "employer"

    # 3. Society admin: only through an invitation created by an authorised operator.
    admin = make_user("admin@greenmeadows.example")
    refused = client.post(
        f"{API}/onboarding", json={**PROFILE_DEFAULTS, "account_type": "society_admin"}, headers=admin.headers
    )
    assert refused.status_code == 422  # public onboarding cannot produce a society admin
    invitation = create_invitation(
        db, society_id=society.id, email=admin.email, created_by=None, ttl_hours=24, frontend_url="http://x"
    )
    r = client.post(
        f"{API}/onboarding/society-admin",
        json={**PROFILE_DEFAULTS, "full_name": "Anita Shah", "invitation_token": invitation.token},
        headers=admin.headers,
    )
    assert r.status_code == 201 and r.json()["role"] == "society_admin"

    # 4. Each role gets its role from the server (used for dashboard redirection)
    #    and can open only its own dashboard.
    for user, role in [(worker, "worker"), (employer, "employer"), (admin, "society_admin")]:
        assert client.get(f"{API}/me", headers=user.headers).json()["profile"]["role"] == role
    assert client.get(f"{API}/worker/dashboard", headers=worker.headers).status_code == 200
    assert client.get(f"{API}/employer/dashboard", headers=employer.headers).status_code == 200
    assert client.get(f"{API}/society/dashboard", headers=admin.headers).status_code == 200
    assert client.get(f"{API}/employer/dashboard", headers=worker.headers).status_code == 403

    # 5. Worker creates a connection request using the employer's household code.
    client.patch(
        f"{API}/employer/profile",
        json={"household_name": "Kumar residence", "society_id": str(society.id)},
        headers=employer.headers,
    )
    code = client.get(f"{API}/employer/profile", headers=employer.headers).json()["employer"]["household_code"]
    request = client.post(f"{API}/worker/connection-requests", json={"code": code}, headers=worker.headers).json()
    assert request["status"] == "pending"

    # 6. Employer approves (confirming the terms).
    approval = {
        "work_description": "Cooking and cleaning",
        "start_date": this_month().isoformat(),
        "work_schedule": "Mon-Sat 7-9 am",
        "payment_day": 5,
        "confirm_details": True,
    }
    r = client.post(
        f"{API}/employer/connection-requests/{request['id']}/approve", json=approval, headers=employer.headers
    )
    assert r.status_code == 200
    job1 = r.json()["id"]

    # 7. The employment relationship is active for the worker.
    jobs = client.get(f"{API}/worker/employments", headers=worker.headers).json()
    assert [(j["id"], j["status"]) for j in jobs] == [(job1, "active")]
    assert client.get(f"{API}/employments/{job1}/letter", headers=worker.headers).status_code == 200

    # 8. The worker connects with a second household.
    code2 = client.get(f"{API}/employer/profile", headers=employer2.headers).json()["employer"]["household_code"]
    request2 = client.post(f"{API}/worker/connection-requests", json={"code": code2}, headers=worker.headers).json()
    job2 = client.post(
        f"{API}/employer/connection-requests/{request2['id']}/approve",
        json={**approval, "work_description": "Cleaning", "monthly_salary": 3000},
        headers=employer2.headers,
    ).json()["id"]
    assert len(client.get(f"{API}/worker/employments", headers=worker.headers).json()) == 2

    # 9. Employer sets the salary.
    r = client.post(
        f"{API}/employer/employments/{job1}/salary",
        json={"monthly_amount": 5000, "effective_month": MONTH},
        headers=employer.headers,
    )
    assert r.status_code == 201

    # 10. Employer records a salary payment.
    def post(path, body, user=employer):
        response = client.post(
            f"{API}/employer/employments/{job1}/{path}",
            json={**body, "client_reference": str(uuid.uuid4())},
            headers=user.headers,
        )
        assert response.status_code == 201, response.text
        return response.json()

    post(
        "payments",
        {"amount": 2000, "payment_date": this_month().isoformat(), "period_month": MONTH, "payment_method": "cash"},
    )

    # 11. Employer records an advance and deducts it from this month's salary.
    advance = post("advances", {"amount": 1000, "given_on": this_month().isoformat(), "reason": "School fees"})
    post(
        f"advances/{advance['id']}/deductions",
        {"amount": 1000, "period_month": MONTH, "deduction_date": this_month().isoformat()},
    )

    # 12. Employer records a bonus.
    post("bonuses", {"amount": 500, "bonus_date": this_month().isoformat(), "reason": "Festival"})

    # 13. Outstanding salary is calculated correctly: 5000 - 2000 - 1000 = 2000 (bonus not counted).
    overview = client.get(f"{API}/employments/{job1}/salary", headers=worker.headers).json()
    month = next(m for m in overview["months"] if m["month"] == MONTH)
    assert (month["agreed_salary"], month["payments"], month["advance_deductions"], month["outstanding"]) == (
        "5000.00",
        "2000.00",
        "1000.00",
        "2000.00",
    )
    assert month["bonuses"] == "500.00"

    # 14. The worker sees consolidated earnings across both households.
    earnings = client.get(f"{API}/worker/earnings?month={MONTH}", headers=worker.headers).json()
    assert earnings["totals"]["agreed_salary"] == "8000.00"
    assert earnings["totals"]["outstanding"] == "5000.00"  # 2000 (Ravi) + 3000 (Meera, unpaid)
    assert earnings["totals"]["bonuses"] == "500.00"
    assert len(earnings["rows"]) == 2

    # 15. One employer cannot access the other employer's records.
    assert client.get(f"{API}/employments/{job1}/salary", headers=employer2.headers).status_code == 404
    assert client.get(f"{API}/employments/{job2}", headers=employer.headers).status_code == 404
    overview2 = client.get(f"{API}/employer/salary-overview", headers=employer2.headers).json()
    assert [r["employment_id"] for r in overview2["rows"]] == [job2]

    # 16. The society admin cannot access private salary information.
    for path in [f"/employments/{job1}/salary", f"/employments/{job1}/statement", "/worker/earnings"]:
        assert client.get(f"{API}{path}", headers=admin.headers).status_code == 403
    home = client.get(f"{API}/society/households", headers=admin.headers).json()[0]
    client.post(f"{API}/society/households/{home['id']}/answer", json={"accept": True}, headers=admin.headers)
    society_view = client.get(f"{API}/society/dashboard", headers=admin.headers).json()
    assert society_view["stats"]["workers_in_homes"] == 1  # a count, nothing more
    assert "amount" not in str(society_view) and "Lakshmi" not in str(society_view)

    # 17. Unauthenticated users cannot access protected APIs.
    for path in ["/me", "/worker/earnings", f"/employments/{job1}/salary", "/employer/employments"]:
        assert client.get(f"{API}{path}").status_code == 401
    forged = {"Authorization": "Bearer not-a-real-token"}
    assert client.get(f"{API}/worker/earnings", headers=forged).status_code == 401
