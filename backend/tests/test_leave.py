"""Leave requests and household holidays."""

from datetime import date, timedelta

import pytest
from sqlalchemy import update

from app.models import HouseholdHoliday
from app.services import reminders
from app.services.message_templates import render
from tests.conftest import notification_codes
from tests.test_attendance import API, MONDAY, START, THURSDAY, TUESDAY, WEDNESDAY, alert_codes, error, job, month

__all__ = ["job"]  # the fixture


def ask(client, worker, *jobs, start=WEDNESDAY, end=THURSDAY, **extra):
    body = {"employment_ids": list(jobs), "start_date": start.isoformat(), "end_date": end.isoformat(), **extra}
    return client.post(f"{API}/worker/leave", json=body, headers=worker.headers)


def answer(client, employer, request_id, word="approve", note=None):
    return client.post(f"{API}/employer/leave/{request_id}/{word}", json={"note": note}, headers=employer.headers)


def holiday(client, employer, start=WEDNESDAY, end=None, title="Diwali", **extra):
    body = {"start_date": start.isoformat(), "end_date": (end or start).isoformat(), "title": title, **extra}
    return client.post(f"{API}/employer/holidays", json=body, headers=employer.headers)


# --------------------------------------------------------------------------- leave
def test_every_household_answers_for_itself(client, job, onboard, connect):
    worker, employer, job_id = job
    other = onboard("employer", full_name="Meena Shah")
    other_job = connect(worker, other, start_date=START)
    created = ask(client, worker, job_id, other_job, reason="My sister's wedding")
    assert created.status_code == 201 and len(created.json()) == 2
    assert alert_codes(client, worker, "worker").count("worker_leave_waiting") == 2

    waiting = client.get(f"{API}/employer/leave?status=pending", headers=employer.headers).json()
    assert [(r["name"], r["reason"]) for r in waiting] == [("Lakshmi Devi", "My sister's wedding")]
    assert "employer_leave_waiting" in alert_codes(client, employer, "employer")
    assert "leave_requested" in notification_codes(client, employer)
    assert answer(client, employer, waiting[0]["id"], note="Have fun").json()["status"] == "approved"
    assert "leave_approved" in notification_codes(client, worker)

    theirs = client.get(f"{API}/employer/leave", headers=other.headers).json()
    assert answer(client, other, theirs[0]["id"], "reject", "We have guests").json()["status"] == "rejected"
    assert "leave_rejected" in notification_codes(client, worker)
    mine = {
        r["name"]: (r["status"], r["response_note"])
        for r in client.get(f"{API}/worker/leave", headers=worker.headers).json()
    }
    assert mine == {"Kumar family": ("approved", "Have fun"), "Meena Shah": ("rejected", "We have guests")}


def test_an_answer_is_final(client, job):
    worker, employer, job_id = job
    request = ask(client, worker, job_id).json()[0]
    answer(client, employer, request["id"])
    assert error(answer(client, employer, request["id"], "reject")) == (409, "leave_closed")


def test_the_same_days_are_asked_for_once(client, job):
    worker, employer, job_id = job
    request = ask(client, worker, job_id).json()[0]
    assert error(ask(client, worker, job_id, start=THURSDAY)) == (409, "leave_exists")
    answer(client, employer, request["id"], "reject")
    assert ask(client, worker, job_id, start=THURSDAY).status_code == 201


def test_all_requests_are_sent_or_none(client, job, onboard, connect):
    worker, _, job_id = job
    other_job = connect(worker, onboard("employer"), start_date=START)
    ask(client, worker, job_id)
    assert ask(client, worker, other_job, job_id).status_code == 409
    assert len(client.get(f"{API}/worker/leave", headers=worker.headers).json()) == 1


def test_the_worker_can_take_leave_back_until_it_is_over(client, job, clock):
    worker, employer, job_id = job
    request = ask(client, worker, job_id).json()[0]
    answer(client, employer, request["id"])
    assert month(client, employer, job_id)["days"][0]["entries"][0]["leave"] == "approved"
    cancelled = client.post(f"{API}/worker/leave/{request['id']}/cancel", headers=worker.headers).json()
    assert cancelled["status"] == "cancelled" and "leave_cancelled" in notification_codes(client, employer)
    assert month(client, employer, job_id)["days"] == []

    again = ask(client, worker, job_id).json()[0]
    answer(client, employer, again["id"])
    clock(THURSDAY + timedelta(days=1))
    assert client.get(f"{API}/worker/leave", headers=worker.headers).json()[0]["can_cancel"] is False
    assert error(client.post(f"{API}/worker/leave/{again['id']}/cancel", headers=worker.headers)) == (
        409,
        "leave_closed",
    )


@pytest.mark.parametrize(
    ("start", "end", "code"),
    [
        (THURSDAY, WEDNESDAY, "validation_error"),
        (WEDNESDAY, WEDNESDAY + timedelta(days=90), "validation_error"),
        (MONDAY - timedelta(days=32), MONDAY, "too_long_ago"),
        (MONDAY + timedelta(days=370), MONDAY + timedelta(days=370), "too_far_ahead"),
    ],
)
def test_wrong_dates_are_refused(client, job, start, end, code):
    worker, _, job_id = job
    assert error(ask(client, worker, job_id, start=start, end=end)) == (422, code)


def test_leave_can_be_written_down_after_an_illness(client, job):
    worker, _, job_id = job
    assert ask(client, worker, job_id, start=date(2026, 12, 10), end=date(2026, 12, 11)).status_code == 201


def test_strangers_cannot_ask_or_answer(client, job, onboard):
    worker, employer, job_id = job
    request = ask(client, worker, job_id).json()[0]
    assert error(ask(client, onboard("worker"), job_id)) == (404, "employment_not_found")
    assert error(answer(client, onboard("employer"), request["id"])) == (404, "leave_not_found")
    assert answer(client, worker, request["id"]).status_code == 403
    assert client.post(f"{API}/worker/leave/{request['id']}/cancel", headers=employer.headers).status_code == 403


def test_open_requests_end_with_the_work(client, job):
    worker, employer, job_id = job
    ask(client, worker, job_id)
    client.post(f"{API}/employments/{job_id}/end", json={"end_date": "2026-12-14"}, headers=worker.headers)
    assert client.get(f"{API}/worker/leave", headers=worker.headers).json()[0]["status"] == "cancelled"
    assert "employer_leave_waiting" not in alert_codes(client, employer, "employer")
    assert error(ask(client, worker, job_id)) == (409, "employment_ended")


# --------------------------------------------------------------------------- holidays
def test_a_holiday_for_everybody_or_for_one_worker(client, job, onboard, connect):
    worker, employer, job_id = job
    colleague = onboard("worker", full_name="Sunita Rao")
    connect(colleague, employer, start_date=START)
    outsider = onboard("worker")
    connect(outsider, onboard("employer"), start_date=START)

    assert holiday(client, employer).json()["worker_name"] is None
    assert holiday(client, employer, start=TUESDAY, title="Day off", employment_id=job_id).json()["worker_name"] == (
        "Lakshmi Devi"
    )
    assert notification_codes(client, worker).count("holiday_added") == 2
    assert notification_codes(client, colleague).count("holiday_added") == 1
    assert "holiday_added" not in notification_codes(client, outsider)

    def holidays_of(user):
        days = client.get(f"{API}/worker/calendar?month=2026-12", headers=user.headers).json()["days"]
        return {d["day"]: d["entries"][0]["holiday"] for d in days}

    assert holidays_of(worker) == {"2026-12-15": "Day off", "2026-12-16": "Diwali"}
    assert holidays_of(colleague) == {"2026-12-16": "Diwali"}
    assert holidays_of(outsider) == {}


def test_a_holiday_can_be_cancelled(client, job):
    worker, employer, job_id = job
    created = holiday(client, employer).json()
    assert error(holiday(client, employer)) == (409, "holiday_exists")
    path = f"{API}/employer/holidays/{created['id']}/cancel"
    assert client.post(path, headers=employer.headers).status_code == 204
    assert client.post(path, headers=employer.headers).status_code == 204
    assert notification_codes(client, worker).count("holiday_cancelled") == 1
    assert client.get(f"{API}/employer/holidays", headers=employer.headers).json() == []
    assert month(client, worker, job_id)["days"] == []
    assert holiday(client, employer).status_code == 201


def test_only_the_household_plans_its_holidays(client, job, onboard):
    worker, employer, job_id = job
    created = holiday(client, employer).json()
    stranger = onboard("employer")
    assert error(holiday(client, stranger, employment_id=job_id)) == (404, "employment_not_found")
    refused = client.post(f"{API}/employer/holidays/{created['id']}/cancel", headers=stranger.headers)
    assert error(refused) == (404, "holiday_not_found")
    assert holiday(client, worker).status_code == 403


def test_the_evening_before_a_holiday_the_worker_is_reminded_once(client, db, job, clock):
    worker, employer, _ = job
    holiday(client, employer)
    db.execute(update(HouseholdHoliday).values(created_at=clock(MONDAY, 9)))
    db.commit()
    assert reminders.run(db, clock(TUESDAY, 17)) == 0
    assert reminders.run(db, clock(TUESDAY, 18)) == 1
    assert reminders.run(db, clock(TUESDAY, 20)) == 0
    assert "holiday_tomorrow" in notification_codes(client, worker)


def test_no_second_message_for_a_holiday_added_today(client, db, job, clock):
    _, employer, _ = job
    holiday(client, employer)
    db.execute(update(HouseholdHoliday).values(created_at=clock(TUESDAY, 9)))
    db.commit()
    assert reminders.run(db, clock(TUESDAY, 19)) == 0


def test_days_and_times_are_written_for_people():
    params = {"worker_name": "Lakshmi", "leave_days": "2026-12-05/2026-12-07"}
    assert "5 December 2026 to 7 December 2026" in render("leave_requested", params, "en")
    assert "5 दिसंबर 2026 से 7 दिसंबर 2026" in render("leave_requested", params, "hi")
    one_day = {**params, "leave_days": "2026-12-05/2026-12-05"}
    assert "asks for leave: 5 December 2026. Open" in render("leave_requested", one_day, "en")
    late = {"worker_name": "Lakshmi", "arrival_time": "12:05", "agreed_time": "00:30"}
    assert "checked in at 12:05 pm. The agreed time was 12:30 am" in render("worker_arrived_late", late, "en")
