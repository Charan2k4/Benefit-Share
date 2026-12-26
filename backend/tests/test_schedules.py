"""Household Code expiry, working times, hourly pay and overtime."""

from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import update
from sqlalchemy.exc import DBAPIError

from app.core.dates import add_months
from app.models import EmployerProfile, SalaryTransaction, WorkSchedule
from app.models.base import utcnow
from tests.conftest import household_code, month_param, notification_codes, requires_postgres, this_month
from tests.test_salary import API, month_row, pay, ref

MORNINGS = {"weekdays": [1, 2, 3, 4, 5, 6], "start_time": "08:00", "end_time": "11:00"}


@pytest.fixture
def job(client, onboard, connect):
    worker = onboard("worker", full_name="Lakshmi Devi")
    employer = onboard("employer", full_name="Ravi Kumar")
    return worker, employer, connect(worker, employer, salary=6000, start_date=add_months(this_month(), -1))


def agree(client, employer, employment_id, *slots, start=None, grace=15):
    body = {"slots": list(slots), "effective_from": (start or this_month()).isoformat(), "grace_minutes": grace}
    return client.post(f"{API}/employer/employments/{employment_id}/schedule", json=body, headers=employer.headers)


def overtime(client, employer, employment_id, hours, rate, reference=None):
    body = {
        "hours": hours,
        "hourly_rate": rate,
        "period_month": month_param(this_month()),
        "reason": "Guests",
        "client_reference": reference or ref(),
    }
    return client.post(f"{API}/employer/employments/{employment_id}/overtime", json=body, headers=employer.headers)


# --------------------------------------------------------------------------- Household Code
def try_code(client, worker, code):
    return client.post(f"{API}/worker/households/preview", json={"code": code}, headers=worker.headers)


def test_a_new_code_has_an_end_date(client, onboard):
    employer = onboard("employer")
    details = client.get(f"{API}/employer/profile", headers=employer.headers).json()["employer"]
    assert details["household_code_works"] is True
    assert details["household_code_expires_at"] is not None


def test_an_expired_code_does_not_work_until_it_is_renewed(client, db, onboard):
    worker, employer = onboard("worker"), onboard("employer")
    code = household_code(client, employer)
    db.execute(
        update(EmployerProfile)
        .where(EmployerProfile.user_id == employer.id)
        .values(connection_code_expires_at=utcnow() - timedelta(minutes=1))
    )
    db.commit()
    refused = try_code(client, worker, code)
    assert refused.status_code == 404 and refused.json()["error"]["code"] == "household_code_stopped"
    sent = client.post(f"{API}/worker/connection-requests", json={"code": code}, headers=worker.headers)
    assert sent.status_code == 404

    renewed = client.post(f"{API}/employer/household-code", headers=employer.headers).json()
    assert renewed["household_code"] != code and renewed["household_code_works"] is True
    assert try_code(client, worker, renewed["household_code"]).status_code == 200


def test_a_household_can_switch_its_code_off(client, job, onboard):
    _, employer, _ = job
    code = household_code(client, employer)
    stopped = client.post(f"{API}/employer/household-code/stop", headers=employer.headers).json()
    assert stopped["household_code_works"] is False
    assert try_code(client, onboard("worker"), code).json()["error"]["code"] == "household_code_stopped"
    # People who already joined stay connected.
    assert len(client.get(f"{API}/employer/employments", headers=employer.headers).json()) == 1


def test_a_code_without_an_end_date_keeps_working(client, db, onboard):
    """Codes from before this feature have no end date."""
    worker, employer = onboard("worker"), onboard("employer")
    db.execute(
        update(EmployerProfile).where(EmployerProfile.user_id == employer.id).values(connection_code_expires_at=None)
    )
    db.commit()
    assert try_code(client, worker, household_code(client, employer)).status_code == 200


# --------------------------------------------------------------------------- working times and hourly pay
def test_hourly_pay_compares_households_fairly(client, onboard, connect):
    """The example of the specification: 6000 for 3 hours a day beats 5000 for 5 hours a day."""
    worker = onboard("worker")
    results = {}
    for name, salary, end in [("A", 6000, "11:00"), ("B", 5000, "13:00")]:
        employer = onboard("employer", full_name=f"Family {name}")
        employment_id = connect(worker, employer, salary=salary)
        response = agree(client, employer, employment_id, {**MORNINGS, "end_time": end})
        assert response.status_code == 200, response.text
    for row in client.get(f"{API}/worker/employments", headers=worker.headers).json():
        results[row["employer"]["full_name"]] = (row["schedule"]["hours_per_month"], row["hourly_pay"])
    # 18 h a week x 52 / 12 = 78 h a month -> 76.92; 30 h -> 130 h -> 38.46
    assert results == {"Family A": ("78.00", "76.92"), "Family B": ("130.00", "38.46")}


def test_two_visits_a_day_and_work_past_midnight_are_counted(client, job):
    _, employer, employment_id = job
    evening = {"weekdays": [1, 2, 3, 4, 5], "start_time": "18:00", "end_time": "19:30"}
    night = {"weekdays": [6], "start_time": "22:00", "end_time": "06:00"}
    schedule = agree(client, employer, employment_id, MORNINGS, evening, night).json()["schedule"]
    assert schedule["hours_per_week"] == "33.50"  # 6x3 + 5x1.5 + 8
    assert [slot["start_time"] for slot in schedule["slots"]] == ["08:00", "18:00", "22:00"]


@pytest.mark.parametrize(
    ("slots", "code"),
    [
        ([MORNINGS, {**MORNINGS, "weekdays": [3], "start_time": "10:30"}], "times_overlap"),
        # Sunday night runs into Monday morning.
        (
            [
                {"weekdays": [7], "start_time": "22:00", "end_time": "09:00"},
                {"weekdays": [1], "start_time": "08:00", "end_time": "11:00"},
            ],
            "times_overlap",
        ),
        ([{**MORNINGS, "end_time": "08:00"}], None),
        ([{**MORNINGS, "weekdays": [8]}], None),
        ([], None),
    ],
)
def test_impossible_times_are_refused(client, job, slots, code):
    _, employer, employment_id = job
    response = agree(client, employer, employment_id, *slots)
    assert response.status_code == 422
    if code:
        assert response.json()["error"]["code"] == code


def test_visits_right_after_each_other_are_fine(client, job):
    _, employer, employment_id = job
    assert agree(client, employer, employment_id, MORNINGS, {**MORNINGS, "start_time": "11:00", "end_time": "12:00"})


def test_first_times_come_from_the_household_and_ask_the_worker_again(client, db, job):
    worker, employer, employment_id = job
    client.post(f"{API}/worker/employments/{employment_id}/acknowledge", headers=worker.headers)
    first = agree(client, employer, employment_id, MORNINGS, start=add_months(this_month(), -1))
    assert first.json()["worker_acknowledged_at"] is None
    assert notification_codes(client, worker).count("schedule_changed") == 1
    # From here on nobody changes the times alone.
    refused = agree(client, employer, employment_id, {**MORNINGS, "start_time": "09:00"})
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "schedule_needs_agreement")
    assert db.query(WorkSchedule).count() == 1


def test_times_can_be_agreed_while_approving(client, onboard):
    worker, employer = onboard("worker"), onboard("employer")
    request = client.post(
        f"{API}/worker/connection-requests", json={"code": household_code(client, employer)}, headers=worker.headers
    ).json()
    body = {
        "work_description": "Cooking",
        "start_date": this_month().isoformat(),
        "monthly_salary": 6000,
        "schedule": {"slots": [MORNINGS]},
        "confirm_details": True,
    }
    approved = client.post(
        f"{API}/employer/connection-requests/{request['id']}/approve", json=body, headers=employer.headers
    ).json()
    assert approved["schedule"]["grace_minutes"] == 15 and approved["hourly_pay"] == "76.92"
    letter = client.get(f"{API}/employments/{approved['id']}/letter", headers=worker.headers).json()
    assert letter["schedule"]["slots"][0]["weekdays"] == [1, 2, 3, 4, 5, 6]


def test_only_the_employer_sets_working_times(client, job, onboard):
    worker, _, employment_id = job
    assert agree(client, worker, employment_id, MORNINGS).status_code == 403
    assert agree(client, onboard("employer"), employment_id, MORNINGS).status_code == 404


def test_times_need_a_sensible_start(client, job):
    _, employer, employment_id = job
    assert agree(client, employer, employment_id, MORNINGS, start=add_months(this_month(), -2)).status_code == 422
    assert agree(client, employer, employment_id, MORNINGS, start=add_months(this_month(), 20)).status_code == 422


# --------------------------------------------------------------------------- salary changes are never silent
def test_a_new_salary_asks_the_worker_to_check_the_terms(client, job):
    worker, employer, employment_id = job
    client.post(f"{API}/worker/employments/{employment_id}/acknowledge", headers=worker.headers)
    client.post(
        f"{API}/employer/employments/{employment_id}/salary",
        json={"monthly_amount": 5500, "effective_month": month_param(this_month())},
        headers=employer.headers,
    )
    detail = client.get(f"{API}/employments/{employment_id}", headers=worker.headers).json()
    assert detail["worker_acknowledged_at"] is None
    alerts = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()["alerts"]
    assert "worker_check_terms" in [alert["code"] for alert in alerts]


# --------------------------------------------------------------------------- overtime
def test_overtime_adds_to_the_salary_of_the_month(client, job):
    worker, employer, employment_id = job
    created = overtime(client, employer, employment_id, "2.5", "80.50")
    assert created.status_code == 201, created.text
    assert created.json()["amount"] == "201.25"
    month, _ = month_row(client, worker, employment_id)
    assert (month["overtime"], month["due"], month["outstanding"]) == ("201.25", "6201.25", "6201.25")
    assert pay(client, employer, employment_id, "6201.25").status_code == 201
    month, _ = month_row(client, worker, employment_id)
    assert month["outstanding"] == "0.00"
    # Paid overtime cannot disappear from under the payment.
    void = client.post(
        f"{API}/employer/employments/{employment_id}/transactions/{created.json()['id']}/void",
        json={"reason": "Mistake"},
        headers=employer.headers,
    )
    assert void.status_code == 409


def test_overtime_is_recorded_once_and_the_worker_can_question_it(client, job):
    worker, employer, employment_id = job
    reference = ref()
    first = overtime(client, employer, employment_id, 2, 100, reference).json()
    again = overtime(client, employer, employment_id, 2, 100, reference).json()
    assert first["id"] == again["id"]
    assert "overtime_recorded" in notification_codes(client, worker)
    answer = client.post(
        f"{API}/worker/salary-records/transactions/{first['id']}/respond",
        json={"response": "disputed", "note": "It was 3 hours"},
        headers=worker.headers,
    )
    assert answer.json()["worker_status"] == "disputed"


def test_overtime_is_on_the_statement(client, job):
    worker, employer, employment_id = job
    overtime(client, employer, employment_id, 2, 100)
    path = f"{API}/employments/{employment_id}/statement"
    statement = client.get(f"{path}?month={month_param(this_month())}", headers=worker.headers).json()
    assert statement["summary"]["overtime"] == "200.00"
    csv = client.get(f"{path}.csv?month={month_param(this_month())}", headers=worker.headers).text
    assert "Overtime,200.00" in csv and "2 hours x 100.00" in csv


@pytest.mark.parametrize(("hours", "rate"), [(0, 100), (-1, 100), (301, 1), (2, 0), ("1.234", 100)])
def test_wrong_overtime_is_refused(client, job, hours, rate):
    _, employer, employment_id = job
    assert overtime(client, employer, employment_id, hours, rate).status_code == 422


@requires_postgres
def test_the_database_protects_overtime_and_working_times(client, db, job):
    _, employer, employment_id = job
    record_id = overtime(client, employer, employment_id, 2, 100).json()["id"]
    agree(client, employer, employment_id, MORNINGS)
    for statement in [
        update(SalaryTransaction).where(SalaryTransaction.id == record_id).values(hourly_rate=Decimal(90)),
        update(SalaryTransaction).where(SalaryTransaction.id == record_id).values(hours=Decimal(1)),
        update(WorkSchedule).values(grace_minutes=60),
    ]:
        with pytest.raises(DBAPIError):
            db.execute(statement)
        db.rollback()
