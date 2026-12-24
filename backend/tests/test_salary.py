"""M5 - salary management: salary history, payments, advances, bonuses,
adjustments, outstanding salary, consolidated earnings, statements, privacy."""

import uuid

import pytest

from app.core.dates import add_months
from tests.conftest import month_param, this_month

API = "/api/v1"


def ref() -> str:
    return str(uuid.uuid4())


@pytest.fixture
def job(client, onboard, connect):
    """A worker employed by an employer since LAST month, salary 5000."""
    worker = onboard("worker", full_name="Lakshmi Devi")
    employer = onboard("employer", full_name="Ravi Kumar")
    employment_id = connect(worker, employer, salary=5000, start_date=add_months(this_month(), -1))
    return worker, employer, employment_id


def pay(client, employer, employment_id, amount, month=None, **extra):
    month = month or this_month()
    body = {
        "amount": amount,
        "payment_date": month.isoformat(),
        "period_month": month_param(month),
        "payment_method": "upi",
        "client_reference": ref(),
        **extra,
    }
    return client.post(f"{API}/employer/employments/{employment_id}/payments", json=body, headers=employer.headers)


def give_advance(client, employer, employment_id, amount, given_on=None):
    body = {
        "amount": amount,
        "given_on": (given_on or this_month()).isoformat(),
        "reason": "Medical",
        "client_reference": ref(),
    }
    return client.post(f"{API}/employer/employments/{employment_id}/advances", json=body, headers=employer.headers)


def deduct(client, employer, employment_id, advance_id, amount, month=None):
    month = month or this_month()
    body = {
        "amount": amount,
        "period_month": month_param(month),
        "deduction_date": this_month().isoformat(),
        "client_reference": ref(),
    }
    return client.post(
        f"{API}/employer/employments/{employment_id}/advances/{advance_id}/deductions",
        json=body,
        headers=employer.headers,
    )


def month_row(client, user, employment_id, month=None):
    overview = client.get(f"{API}/employments/{employment_id}/salary", headers=user.headers).json()
    wanted = month_param(month or this_month())
    return next(m for m in overview["months"] if m["month"] == wanted), overview


# --------------------------------------------------------------------------- M5.1 set salary
def test_salary_changes_keep_history(client, job):
    worker, employer, employment_id = job
    raise_ = client.post(
        f"{API}/employer/employments/{employment_id}/salary",
        json={"monthly_amount": 5500, "effective_month": month_param(this_month()), "notes": "Yearly raise"},
        headers=employer.headers,
    )
    assert raise_.status_code == 201
    detail = client.get(f"{API}/employments/{employment_id}", headers=worker.headers).json()
    assert [h["monthly_amount"] for h in detail["salary_history"]] == ["5500.00", "5000.00"]
    assert detail["current_salary"] == "5500.00"
    last_month, _ = month_row(client, worker, employment_id, add_months(this_month(), -1))
    this, _ = month_row(client, worker, employment_id)
    assert last_month["agreed_salary"] == "5000.00"  # old arrangement still applies to the past
    assert this["agreed_salary"] == "5500.00"


def test_salary_cannot_start_before_employment(client, job):
    _, employer, employment_id = job
    response = client.post(
        f"{API}/employer/employments/{employment_id}/salary",
        json={"monthly_amount": 5000, "effective_month": month_param(add_months(this_month(), -3))},
        headers=employer.headers,
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "before_start"


@pytest.mark.parametrize("amount", [0, -100, "12.345", 100_000_000])
def test_invalid_salary_amounts_are_rejected(client, job, amount):
    _, employer, employment_id = job
    response = client.post(
        f"{API}/employer/employments/{employment_id}/salary",
        json={"monthly_amount": amount, "effective_month": month_param(this_month())},
        headers=employer.headers,
    )
    assert response.status_code == 422


# --------------------------------------------------------------------------- M5.2 payments + M5.5 outstanding
def test_specification_example_outstanding_is_2000(client, job):
    """Agreed 5000, payment 2000, advance deducted 1000 -> outstanding 2000."""
    worker, employer, employment_id = job
    assert pay(client, employer, employment_id, 2000).status_code == 201
    advance = give_advance(client, employer, employment_id, 1000).json()
    assert deduct(client, employer, employment_id, advance["id"], 1000).status_code == 201

    row, overview = month_row(client, worker, employment_id)
    assert row["agreed_salary"] == "5000.00"
    assert row["payments"] == "2000.00"
    assert row["advance_deductions"] == "1000.00"
    assert row["outstanding"] == "2000.00"
    assert row["advances_given"] == "1000.00"  # shown separately, not deducted twice
    assert overview["advance_balance"] == "0.00"
    adv = next(a for a in overview["advances"] if a["id"] == advance["id"])
    assert (adv["status"], adv["recovered"], adv["remaining"]) == ("recovered", "1000.00", "0.00")


def test_payment_records_all_details_and_worker_can_see_it(client, job):
    worker, employer, employment_id = job
    created = pay(client, employer, employment_id, 1500, notes="First half").json()
    assert created["payment_method"] == "upi"
    assert created["notes"] == "First half"
    assert created["period_month"] == this_month().isoformat()
    seen = client.get(f"{API}/employments/{employment_id}/salary", headers=worker.headers).json()["transactions"]
    assert [t["id"] for t in seen] == [created["id"]]
    codes = [n["code"] for n in client.get(f"{API}/notifications", headers=worker.headers).json()["items"]]
    assert "payment_recorded" in codes


def test_double_submitted_payment_is_recorded_once(client, job):
    worker, employer, employment_id = job
    reference = ref()
    first = pay(client, employer, employment_id, 2000, client_reference=reference)
    second = pay(client, employer, employment_id, 2000, client_reference=reference)
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    row, _ = month_row(client, worker, employment_id)
    assert row["payments"] == "2000.00"


def test_overpayment_is_refused(client, job):
    _, employer, employment_id = job
    assert pay(client, employer, employment_id, 4000).status_code == 201
    response = pay(client, employer, employment_id, 1500)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "exceeds_salary_due"


def test_payment_for_a_future_month_or_before_start_is_refused(client, job):
    _, employer, employment_id = job
    future = pay(client, employer, employment_id, 100, month=add_months(this_month(), 1))
    assert future.json()["error"]["code"] == "future_month"
    before = pay(client, employer, employment_id, 100, month=add_months(this_month(), -2))
    assert before.json()["error"]["code"] == "month_outside_employment"


def test_payment_needs_a_salary(client, onboard, connect):
    worker, employer = onboard("worker"), onboard("employer")
    employment_id = connect(worker, employer)  # no salary set
    response = pay(client, employer, employment_id, 100)
    assert response.json()["error"]["code"] == "salary_not_set"


def test_outstanding_includes_previous_unpaid_months(client, job):
    worker, employer, employment_id = job
    pay(client, employer, employment_id, 5000, month=add_months(this_month(), -1))
    pay(client, employer, employment_id, 1000)
    overview = client.get(f"{API}/employments/{employment_id}/salary", headers=worker.headers).json()
    assert overview["total_outstanding"] == "4000.00"


# --------------------------------------------------------------------------- M5.3 advances
def test_an_advance_is_never_deducted_twice_or_beyond_its_amount(client, job):
    _, employer, employment_id = job
    advance = give_advance(client, employer, employment_id, 1500).json()
    assert deduct(client, employer, employment_id, advance["id"], 1000).status_code == 201
    again = deduct(client, employer, employment_id, advance["id"], 500)
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "already_deducted"


def test_advance_cannot_be_over_recovered(client, onboard, connect):
    worker, employer = onboard("worker"), onboard("employer")
    employment_id = connect(worker, employer, salary=5000, start_date=add_months(this_month(), -1))
    advance = give_advance(client, employer, employment_id, 800, given_on=add_months(this_month(), -1)).json()
    assert (
        deduct(client, employer, employment_id, advance["id"], 500, month=add_months(this_month(), -1)).status_code
        == 201
    )
    too_much = deduct(client, employer, employment_id, advance["id"], 400)
    assert too_much.json()["error"]["code"] == "exceeds_advance_remaining"
    assert deduct(client, employer, employment_id, advance["id"], 300).status_code == 201
    overview = client.get(f"{API}/employments/{employment_id}/salary", headers=worker.headers).json()
    assert overview["advances"][0]["status"] == "recovered"


def test_waived_advance_stops_counting(client, job):
    worker, employer, employment_id = job
    advance = give_advance(client, employer, employment_id, 1000).json()
    deduct(client, employer, employment_id, advance["id"], 400)
    waived = client.post(
        f"{API}/employer/employments/{employment_id}/advances/{advance['id']}/waive", headers=employer.headers
    ).json()
    assert waived["status"] == "waived" and waived["remaining"] == "0.00" and waived["recovered"] == "400.00"
    assert deduct(client, employer, employment_id, advance["id"], 100, month=this_month()).status_code == 409


def test_voiding_a_deduction_frees_the_advance(client, job):
    worker, employer, employment_id = job
    advance = give_advance(client, employer, employment_id, 1000).json()
    deduction = deduct(client, employer, employment_id, advance["id"], 1000).json()
    voided = client.post(
        f"{API}/employer/employments/{employment_id}/transactions/{deduction['id']}/void",
        json={"reason": "Wrong month"},
        headers=employer.headers,
    )
    assert voided.status_code == 200
    _, overview = month_row(client, worker, employment_id)
    assert overview["advances"][0]["status"] == "outstanding"
    assert overview["advance_balance"] == "1000.00"
    # Deducting again in the same month is now allowed.
    assert deduct(client, employer, employment_id, advance["id"], 1000).status_code == 201


# --------------------------------------------------------------------------- M5.4 bonuses + adjustments
def test_bonus_is_separate_from_salary(client, job):
    worker, employer, employment_id = job
    bonus = client.post(
        f"{API}/employer/employments/{employment_id}/bonuses",
        json={"amount": 2000, "bonus_date": this_month().isoformat(), "reason": "Diwali", "client_reference": ref()},
        headers=employer.headers,
    )
    assert bonus.status_code == 201
    row, _ = month_row(client, worker, employment_id)
    assert row["bonuses"] == "2000.00"
    assert row["payments"] == "0.00"
    assert row["outstanding"] == "5000.00"  # a bonus does not pay off salary
    assert row["total_received"] == "2000.00"


def test_bonus_requires_a_reason(client, job):
    _, employer, employment_id = job
    response = client.post(
        f"{API}/employer/employments/{employment_id}/bonuses",
        json={"amount": 500, "bonus_date": this_month().isoformat(), "client_reference": ref()},
        headers=employer.headers,
    )
    assert response.status_code == 422


def test_adjustments_change_what_is_due(client, job):
    worker, employer, employment_id = job
    for amount, reason in [(-500, "2 days unpaid leave"), (300, "Extra cooking for guests")]:
        response = client.post(
            f"{API}/employer/employments/{employment_id}/adjustments",
            json={
                "amount": amount,
                "period_month": month_param(this_month()),
                "reason": reason,
                "client_reference": ref(),
            },
            headers=employer.headers,
        )
        assert response.status_code == 201, response.text
    pay(client, employer, employment_id, 4000)
    row, _ = month_row(client, worker, employment_id)
    assert (row["adjustments"], row["due"], row["outstanding"]) == ("-200.00", "4800.00", "800.00")


def test_negative_adjustment_cannot_undercut_payments(client, job):
    _, employer, employment_id = job
    pay(client, employer, employment_id, 5000)
    response = client.post(
        f"{API}/employer/employments/{employment_id}/adjustments",
        json={"amount": -100, "period_month": month_param(this_month()), "reason": "Leave", "client_reference": ref()},
        headers=employer.headers,
    )
    assert response.json()["error"]["code"] == "adjustment_below_paid"


def test_voided_payment_is_excluded_and_kept_in_history(client, job):
    worker, employer, employment_id = job
    payment = pay(client, employer, employment_id, 2000).json()
    client.post(
        f"{API}/employer/employments/{employment_id}/transactions/{payment['id']}/void",
        json={"reason": "Entered twice"},
        headers=employer.headers,
    )
    row, overview = month_row(client, worker, employment_id)
    assert row["payments"] == "0.00"
    kept = next(t for t in overview["transactions"] if t["id"] == payment["id"])
    assert kept["voided_at"] is not None and kept["void_reason"] == "Entered twice"


# --------------------------------------------------------------------------- worker response
def test_worker_acknowledges_or_disputes_records(client, job):
    worker, employer, employment_id = job
    payment = pay(client, employer, employment_id, 2000).json()
    response = client.post(
        f"{API}/worker/salary-records/transactions/{payment['id']}/respond",
        json={"response": "disputed", "note": "I received 1500"},
        headers=worker.headers,
    )
    assert response.json()["worker_status"] == "disputed"
    dashboard = client.get(f"{API}/employer/dashboard", headers=employer.headers).json()
    assert dashboard["open_disputes"] == 1
    assert "employer_disputes" in [a["code"] for a in dashboard["alerts"]]
    # Another worker cannot respond to it.
    advance = give_advance(client, employer, employment_id, 300).json()
    ok = client.post(
        f"{API}/worker/salary-records/advances/{advance['id']}/respond",
        json={"response": "acknowledged"},
        headers=worker.headers,
    )
    assert ok.json()["worker_status"] == "acknowledged"


def test_other_worker_cannot_respond(client, job, onboard):
    _, employer, employment_id = job
    payment = pay(client, employer, employment_id, 2000).json()
    stranger = onboard("worker")
    response = client.post(
        f"{API}/worker/salary-records/transactions/{payment['id']}/respond",
        json={"response": "acknowledged"},
        headers=stranger.headers,
    )
    assert response.status_code == 404


# --------------------------------------------------------------------------- M5.6 consolidated + privacy
def test_worker_sees_consolidated_earnings_across_households(client, onboard, connect):
    worker = onboard("worker", full_name="Lakshmi Devi")
    first_employer = onboard("employer", full_name="Ravi Kumar")
    second_employer = onboard("employer", full_name="Meera Iyer")
    first = connect(worker, first_employer, salary=5000, start_date=this_month())
    second = connect(worker, second_employer, salary=3000, start_date=this_month())
    pay(client, first_employer, first, 2000)
    pay(client, second_employer, second, 3000)
    client.post(
        f"{API}/employer/employments/{second}/bonuses",
        json={"amount": 500, "bonus_date": this_month().isoformat(), "reason": "Festival", "client_reference": ref()},
        headers=second_employer.headers,
    )
    advance = give_advance(client, first_employer, first, 1000).json()

    earnings = client.get(f"{API}/worker/earnings?month={month_param(this_month())}", headers=worker.headers).json()
    totals = earnings["totals"]
    assert totals["agreed_salary"] == "8000.00"
    assert totals["payments"] == "5000.00"
    assert totals["outstanding"] == "3000.00"
    assert totals["bonuses"] == "500.00"
    assert totals["advances_given"] == "1000.00"
    assert {r["counterpart_name"] for r in earnings["rows"]} == {"Ravi Kumar", "Meera Iyer"}

    # Each employer's overview contains only their own worker row.
    first_view = client.get(f"{API}/employer/salary-overview", headers=first_employer.headers).json()
    assert [r["employment_id"] for r in first_view["rows"]] == [first]
    assert first_view["totals"]["payments"] == "2000.00"
    assert "Meera" not in str(first_view)
    # ...and cannot read the other employment's money or statement, or touch it.
    assert client.get(f"{API}/employments/{second}/salary", headers=first_employer.headers).status_code == 404
    assert client.get(f"{API}/employments/{second}/statement", headers=first_employer.headers).status_code == 404
    assert pay(client, first_employer, second, 100).status_code == 404
    hijack = client.post(
        f"{API}/employer/employments/{first}/advances/{advance['id']}/deductions",
        json={
            "amount": 100,
            "period_month": month_param(this_month()),
            "deduction_date": this_month().isoformat(),
            "client_reference": ref(),
        },
        headers=second_employer.headers,
    )
    assert hijack.status_code == 404


def test_worker_dashboard_shows_real_earnings(client, job):
    worker, employer, employment_id = job
    pay(client, employer, employment_id, 2000)
    dashboard = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()
    assert dashboard["this_month"]["totals"]["payments"] == "2000.00"
    assert dashboard["this_month"]["totals"]["outstanding"] == "3000.00"
    assert dashboard["households"][0]["employer"]["full_name"] == "Ravi Kumar"
    assert dashboard["pending_acknowledgements"] == 1
    to_check = next(a for a in dashboard["alerts"] if a["code"] == "worker_records_to_check")
    assert to_check["params"] == {"count": 1}
    assert to_check["link"] == f"/worker/work/{employment_id}"


# --------------------------------------------------------------------------- M5.7 statement
def test_monthly_statement_json_and_csv(client, job):
    worker, employer, employment_id = job
    pay(client, employer, employment_id, 2000)
    advance = give_advance(client, employer, employment_id, 1000).json()
    deduct(client, employer, employment_id, advance["id"], 1000)
    month = month_param(this_month())
    for user in (worker, employer):
        statement = client.get(
            f"{API}/employments/{employment_id}/statement?month={month}", headers=user.headers
        ).json()
        assert statement["worker_name"] == "Lakshmi Devi" and statement["employer_name"] == "Ravi Kumar"
        assert statement["summary"]["outstanding"] == "2000.00"
        assert len(statement["transactions"]) == 2
    csv_response = client.get(f"{API}/employments/{employment_id}/statement.csv?month={month}", headers=worker.headers)
    assert csv_response.status_code == 200
    assert csv_response.headers["content-type"].startswith("text/csv")
    assert "attachment" in csv_response.headers["content-disposition"]
    text = csv_response.text
    assert "Outstanding salary,2000.00" in text and "Lakshmi Devi" in text


def test_the_last_salary_can_be_paid_after_the_work_has_ended(client, job):
    worker, employer, employment_id = job
    last_month = add_months(this_month(), -1)
    end = {"end_date": this_month().isoformat()}
    assert client.post(f"{API}/employments/{employment_id}/end", json=end, headers=employer.headers).status_code == 200

    assert pay(client, employer, employment_id, 5000, last_month).status_code == 201
    assert pay(client, employer, employment_id, 1, last_month).status_code != 201  # nothing is left
    earnings = client.get(f"{API}/worker/earnings?month={month_param(last_month)}", headers=worker.headers).json()
    assert earnings["totals"]["outstanding"] == "0.00"
    advance = give_advance(client, employer, employment_id, 100)
    assert (advance.status_code, advance.json()["error"]["code"]) == (409, "employment_ended")


def test_invalid_month_is_rejected(client, job):
    worker, _, employment_id = job
    assert (
        client.get(f"{API}/employments/{employment_id}/statement?month=2026-13", headers=worker.headers).status_code
        == 422
    )
    assert client.get(f"{API}/worker/earnings?month=bad", headers=worker.headers).status_code == 422
