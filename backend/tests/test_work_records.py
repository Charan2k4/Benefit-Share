"""Shared work records: who entered what, who agreed, questions, new times, corrections, letters and the end of work."""

from datetime import date, datetime, timedelta

import pytest

from app.core.dates import add_months, at_business_time, business_today
from app.services import reminders
from tests.conftest import notification_codes, this_month
from tests.test_attendance import EVENINGS, MORNINGS, agree, alert_codes
from tests.test_salary import give_advance, pay, ref

API = "/api/v1"
TODAY = date(2026, 12, 15)  # a Tuesday


@pytest.fixture
def job(client, onboard, connect, clock):
    clock(TODAY)
    worker, employer = onboard("worker", full_name="Lakshmi Devi"), onboard("employer", full_name="Ravi Kumar")
    client.patch(f"{API}/employer/profile", json={"household_name": "Kumar family"}, headers=employer.headers)
    return worker, employer, connect(worker, employer, salary=6200, start_date=date(2026, 11, 1))


def detail(client, user, job_id):
    return client.get(f"{API}/employments/{job_id}", headers=user.headers).json()


def error(response):
    return response.status_code, response.json()["error"]["code"]


def salary(client, user, job_id):
    return client.get(f"{API}/employments/{job_id}/salary", headers=user.headers).json()


# --------------------------------------------------------------------------- who says so
def test_an_entry_of_the_household_alone_is_never_called_confirmed(client, job):
    worker, employer, job_id = job
    assert detail(client, worker, job_id)["agreement"] == {
        "state": "waiting",
        "entered_by": "employer",
        "waiting_for": "worker",
    }
    client.post(f"{API}/worker/employments/{job_id}/acknowledge", headers=worker.headers)
    assert detail(client, employer, job_id)["agreement"]["state"] == "confirmed"
    # A change asks the worker again.
    change = {"payment_day": 7, "confirm_details": True}
    client.patch(f"{API}/employer/employments/{job_id}", json=change, headers=employer.headers)
    assert detail(client, worker, job_id)["agreement"]["state"] == "waiting"


def test_the_history_keeps_the_first_values(client, job):
    worker, employer, job_id = job
    change = {"work_description": "Cooking only", "start_date": "2026-11-03", "confirm_details": True}
    assert (
        client.patch(f"{API}/employer/employments/{job_id}", json=change, headers=employer.headers).status_code == 200
    )
    for user in (worker, employer):
        steps = client.get(f"{API}/employments/{job_id}/timeline", headers=user.headers).json()
        by_kind = {step["kind"]: step for step in steps}
        assert by_kind["approved"]["params"]["start_date"] == "2026-11-01"
        assert by_kind["changed_start_date"]["params"] == {"old_value": "2026-11-01", "new_value": "2026-11-03"}
        assert by_kind["changed_work_description"]["by"] == "employer"
        assert {"asked_to_join", "salary_set"} <= set(by_kind)


def test_the_worker_questions_a_detail_and_the_household_takes_it_over(client, job):
    worker, employer, job_id = job
    ask = f"{API}/worker/employments/{job_id}/questions"
    assert error(client.post(ask, json={"topic": "start_date"}, headers=worker.headers)) == (422, "question_empty")
    wrong = {"topic": "start_date", "suggested_value": "last week"}
    assert error(client.post(ask, json=wrong, headers=worker.headers)) == (422, "suggestion_invalid")
    question = {"topic": "start_date", "suggested_value": "2026-10-20", "message": "I came in October."}
    asked = client.post(ask, json=question, headers=worker.headers).json()
    assert asked["agreement"]["state"] == "disputed" and asked["questions"][0]["status"] == "open"
    assert error(client.post(ask, json=question, headers=worker.headers)) == (409, "question_waiting")
    assert "employment_questioned" in notification_codes(client, employer)
    assert "employer_question_open" in alert_codes(client, employer, "employer")

    answer = f"{API}/employer/employments/{job_id}/questions/{asked['questions'][0]['id']}/answer"
    assert error(client.post(answer, json={"result": "kept"}, headers=employer.headers)) == (422, "answer_needed")
    taken = client.post(answer, json={"result": "corrected", "use_suggestion": True}, headers=employer.headers)
    assert taken.status_code == 200 and taken.json()["start_date"] == "2026-10-20"
    assert "employment_question_answered" in notification_codes(client, worker)
    assert error(client.post(answer, json={"result": "corrected"}, headers=employer.headers)) == (
        409,
        "question_closed",
    )


def test_a_question_about_the_salary_is_answered_with_a_new_salary_or_a_reason(client, job):
    worker, employer, job_id = job
    question = {"topic": "salary", "suggested_value": "6500", "message": None}
    asked = client.post(f"{API}/worker/employments/{job_id}/questions", json=question, headers=worker.headers).json()
    answer = f"{API}/employer/employments/{job_id}/questions/{asked['questions'][0]['id']}/answer"
    take_over = {"result": "corrected", "use_suggestion": True}
    assert error(client.post(answer, json=take_over, headers=employer.headers)) == (422, "nothing_to_take_over")
    kept = client.post(answer, json={"result": "kept", "answer": "We agreed on 6200."}, headers=employer.headers).json()
    assert (kept["questions"][0]["status"], kept["questions"][0]["answer"]) == ("kept", "We agreed on 6200.")


# --------------------------------------------------------------------------- new times
def test_new_times_count_only_after_both_said_yes(client, job):
    worker, employer, job_id = job
    agree(client, employer, job_id, start=date(2026, 11, 1))
    path = f"{API}/employments/{job_id}/schedule-changes"
    later = {**MORNINGS, "start_time": "09:00", "end_time": "12:00"}
    body = {"slots": [later], "effective_from": "2026-12-20", "note": "School run"}
    asked = client.post(path, json=body, headers=worker.headers).json()
    change = asked["schedule_change"]
    assert change["proposed_by"] == "worker" and asked["schedule"]["slots"][0]["start_time"] == "08:00"
    assert error(client.post(path, json=body, headers=employer.headers)) == (409, "schedule_change_waiting")
    answer = f"{path}/{change['id']}/answer"
    assert error(client.post(answer, json={"accept": True}, headers=worker.headers)) == (409, "own_suggestion")
    assert "schedule_change_asked" in notification_codes(client, employer)
    assert "employer_schedule_suggested" in alert_codes(client, employer, "employer")
    assert client.post(answer, json={"accept": True}, headers=employer.headers).status_code == 200
    assert "schedule_change_accepted" in notification_codes(client, worker)
    assert error(client.post(answer, json={"accept": True}, headers=employer.headers)) == (
        409,
        "schedule_change_closed",
    )
    # The old times keep counting for the days before.
    days = client.get(f"{API}/employments/{job_id}/calendar?month=2026-12", headers=worker.headers).json()["days"]
    starts = {d["day"]: d["entries"][0]["visits"][0]["start_time"] for d in days if d["entries"][0]["visits"]}
    assert (starts["2026-12-19"], starts["2026-12-21"]) == ("08:00", "09:00")


def test_a_refused_or_withdrawn_suggestion_changes_nothing(client, job):
    worker, employer, job_id = job
    agree(client, employer, job_id, start=date(2026, 11, 1))
    path = f"{API}/employments/{job_id}/schedule-changes"
    body = {"slots": [EVENINGS], "effective_from": "2026-12-20"}
    first = client.post(path, json=body, headers=employer.headers).json()["schedule_change"]["id"]
    assert error(client.post(f"{path}/{first}/cancel", headers=worker.headers)) == (409, "not_your_suggestion")
    no = {"accept": False, "note": "I work elsewhere then"}
    declined = client.post(f"{path}/{first}/answer", json=no, headers=worker.headers).json()
    assert declined["schedule_change"] is None and declined["schedule"]["slots"][0]["start_time"] == "08:00"
    assert "schedule_change_declined" in notification_codes(client, employer)
    second = client.post(path, json=body, headers=employer.headers).json()["schedule_change"]["id"]
    assert client.post(f"{path}/{second}/cancel", headers=employer.headers).json()["schedule_change"] is None


def test_only_the_worker_hears_that_two_homes_overlap(client, job, onboard, connect):
    worker, employer, job_id = job
    agree(client, employer, job_id, start=date(2026, 11, 1))
    other = onboard("employer", full_name="Meera Shah")
    second = connect(worker, other, start_date=date(2026, 12, 1))
    late = {"weekdays": [1], "start_time": "10:00", "end_time": "12:00"}
    question = client.post(
        f"{API}/worker/employments/{second}/schedule-clashes", json={"slots": [late]}, headers=worker.headers
    )
    assert question.json() == [{"household": "Kumar family", "weekday": 1, "start_time": "10:00", "end_time": "11:00"}]
    agree(client, other, second, late, start=date(2026, 12, 1))
    assert detail(client, worker, second)["clashes"] == question.json()
    seen = client.get(f"{API}/employments/{second}", headers=other.headers)
    assert seen.json()["clashes"] == [] and "Kumar" not in seen.text
    assert "worker_times_overlap" in alert_codes(client, worker, "worker")
    monday = client.get(f"{API}/worker/calendar?month=2026-12", headers=worker.headers).json()["days"]
    entries = next(d for d in monday if d["day"] == "2026-12-21")["entries"]
    assert sorted(visit["overlaps"] for entry in entries for visit in entry["visits"]) == [
        ["Kumar family"],
        ["Meera Shah"],
    ]


def test_the_dashboard_knows_the_next_workday(client, job, clock):
    worker, employer, job_id = job
    assert client.get(f"{API}/worker/dashboard", headers=worker.headers).json()["next_workday"] is None
    agree(client, employer, job_id, start=date(2026, 11, 1))
    clock(date(2026, 12, 19), 20)  # Saturday evening: Sunday is free
    home = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()
    assert home["next_workday"]["day"] == "2026-12-21"
    leave = {"employment_ids": [job_id], "start_date": "2026-12-21", "end_date": "2026-12-21", "reason_kind": "sick"}
    request = client.post(f"{API}/worker/leave", json=leave, headers=worker.headers).json()[0]
    assert request["reason_kind"] == "sick"
    client.post(f"{API}/employer/leave/{request['id']}/approve", json={}, headers=employer.headers)
    home = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()
    assert home["next_workday"]["day"] == "2026-12-22"


# --------------------------------------------------------------------------- payments both sides agree on
def test_a_payment_counts_as_received_only_when_the_worker_says_so(client, job):
    worker, employer, job_id = job
    record = pay(client, employer, job_id, 5000, date(2026, 12, 1), payment_date="2026-12-15").json()["id"]
    december = next(m for m in salary(client, worker, job_id)["months"] if m["month"] == "2026-12")
    assert (december["outstanding"], december["confirmed"], december["waiting"]) == ("1200.00", "0.00", "5000.00")
    assert december["to_receive"] == "6200.00"
    # "I got less": the household hears it, answers, and writes down the right amount in one step.
    answer = {"response": "disputed", "received_amount": 4500, "note": "500 is missing"}
    url = f"{API}/worker/salary-records/transactions/{record}/respond"
    assert client.post(url, json=answer, headers=worker.headers).status_code == 200
    records = f"{API}/employer/employments/{job_id}"
    replied = client.post(
        f"{records}/records/transactions/{record}/reply", json={"reply": "You are right."}, headers=employer.headers
    )
    assert replied.status_code == 200 and "record_answered" in notification_codes(client, worker)
    correction = {"amount": 4500, "client_reference": ref()}
    right = client.post(f"{records}/transactions/{record}/correct", json=correction, headers=employer.headers)
    assert right.status_code == 201, right.text
    again = client.post(f"{records}/transactions/{record}/correct", json=correction, headers=employer.headers)
    assert again.status_code == 201 and again.json()["id"] == right.json()["id"]
    assert "record_corrected" in notification_codes(client, worker)
    by_id = {t["id"]: t for t in salary(client, employer, job_id)["transactions"]}
    assert by_id[record]["voided_at"] and by_id[record]["amount"] == "5000.00"  # the first entry stays visible
    assert [step["action"] for step in by_id[record]["history"]] == ["recorded", "disputed", "replied", "cancelled"]
    # It is exactly what the worker said, so nobody has to ask again.
    assert by_id[right.json()["id"]]["worker_status"] == "acknowledged"
    december = next(m for m in salary(client, employer, job_id)["months"] if m["month"] == "2026-12")
    assert (december["outstanding"], december["confirmed"], december["to_receive"]) == ("1700.00", "4500.00", "1700.00")


def test_a_payment_nobody_answered_is_remembered_once(client, db, onboard, connect):
    worker, employer = onboard("worker"), onboard("employer")
    job_id = connect(worker, employer, salary=5000, start_date=add_months(this_month(), -1))
    pay(client, employer, job_id, 5000, add_months(this_month(), -1))

    def remind(days: int) -> int:
        noon = datetime.min.time().replace(hour=12)
        reminders.run(db, at_business_time(business_today() + timedelta(days=days), noon))
        return notification_codes(client, worker).count("payment_to_confirm")

    assert [remind(days) for days in (1, 3, 4)] == [0, 1, 1]


# --------------------------------------------------------------------------- the letter
def test_the_letter_is_created_once_and_keeps_its_content(client, job):
    worker, employer, job_id = job
    draft = client.get(f"{API}/employments/{job_id}/letter", headers=worker.headers).json()
    assert draft["issued_at"] is None
    assert client.post(f"{API}/worker/employments/{job_id}/ask-letter", headers=worker.headers).status_code == 204
    assert "letter_requested" in notification_codes(client, employer)
    assert "employer_letter_to_create" in alert_codes(client, employer, "employer")
    create = f"{API}/employer/employments/{job_id}/letter"
    first = client.post(create, headers=employer.headers).json()
    assert first["issued_at"] and first["is_current"] is True and first["monthly_salary"] == "6200.00"
    assert "letter_created" in notification_codes(client, worker)
    assert "employer_letter_to_create" not in alert_codes(client, employer, "employer")
    client.patch(
        f"{API}/employer/employments/{job_id}",
        json={"work_description": "Cooking only", "confirm_details": True},
        headers=employer.headers,
    )
    kept = client.get(f"{API}/employments/{job_id}/letter", headers=worker.headers).json()
    assert kept["work_description"] == first["work_description"] and kept["is_current"] is False


# --------------------------------------------------------------------------- the end
def test_ending_work_step_by_step(client, job, onboard, connect):
    worker, employer, job_id = job
    other = onboard("employer")
    elsewhere = connect(worker, other, salary=1000, start_date=date(2026, 11, 1))
    pay(client, employer, job_id, 6200, date(2026, 11, 1), payment_date="2026-12-05")
    give_advance(client, employer, job_id, 500, given_on=date(2026, 12, 3))
    look = client.get(f"{API}/employments/{job_id}/ending?last_day=2026-12-10", headers=employer.headers)
    preview = look.json()
    assert (preview["part_month"], preview["days_in_employment"], preview["days_in_month"]) == (True, 10, 31)
    assert (preview["final_month_salary"], preview["part_month_salary"]) == ("6200.00", "2000.00")
    assert (preview["advance_balance"], preview["waiting_payments"]) == ("500.00", 1)
    assert detail(client, worker, job_id)["status"] == "active"  # looking changes nothing

    end = f"{API}/employments/{job_id}/end"
    tomorrow = {"end_date": (TODAY + timedelta(days=1)).isoformat()}
    assert error(client.post(end, json=tomorrow, headers=employer.headers)) == (422, "end_in_future")
    body = {"end_date": "2026-12-10", "reason": "We are moving", "part_month_salary": 2000}
    ended = client.post(end, json=body, headers=employer.headers)
    assert ended.status_code == 200, ended.text
    assert ended.json()["closing_summary"]["outstanding"] == "2000.00"
    assert "worker_confirm_end" in alert_codes(client, worker, "worker")
    confirm = f"{end}/confirm"
    assert error(client.post(confirm, headers=employer.headers)) == (409, "own_suggestion")
    assert client.post(confirm, headers=worker.headers).json()["end_confirmed_at"]
    assert "employment_end_confirmed" in notification_codes(client, employer)
    # What is open can still be paid; the other home is untouched.
    assert pay(client, employer, job_id, 2000, date(2026, 12, 1), payment_date="2026-12-15").status_code == 201
    assert salary(client, worker, job_id)["total_outstanding"] == "0.00"
    second = detail(client, worker, elsewhere)
    assert second["status"] == "active" and second["end_date"] is None
    kinds = [s["kind"] for s in client.get(f"{API}/employments/{job_id}/timeline", headers=worker.headers).json()]
    assert {"ended", "end_confirmed"} <= set(kinds)


def test_a_last_day_before_recorded_work_is_refused(client, job):
    worker, employer, job_id = job
    pay(client, employer, job_id, 1000, date(2026, 12, 1), payment_date="2026-12-12")
    body = {"end_date": "2026-11-20"}
    assert error(client.post(f"{API}/employments/{job_id}/end", json=body, headers=worker.headers)) == (
        422,
        "records_after_end",
    )


# --------------------------------------------------------------------------- the whole working life
def test_earlier_work_is_marked_as_the_workers_own_words(client, job, onboard):
    worker, employer, job_id = job
    past = {
        "household": "Reddy family",
        "city": "Hyderabad",
        "work_description": "Child care",
        "start_month": "2024-03",
        "end_month": "2025-02",
    }
    url = f"{API}/worker/past-jobs"
    assert error(client.post(url, json={**past, "end_month": "2024-01"}, headers=worker.headers)) == (
        422,
        "months_in_wrong_order",
    )
    added = client.post(url, json=past, headers=worker.headers)
    assert added.status_code == 201
    history = client.get(f"{API}/worker/work-history", headers=worker.headers).json()
    assert [(h["household"], h["entered_by"], h["state"]) for h in history] == [
        ("Kumar family", "employer", "waiting"),
        ("Reddy family", "worker", "own"),
    ]
    assert "Reddy" not in client.get(f"{API}/employments/{job_id}", headers=employer.headers).text
    stranger = onboard("worker")
    assert client.delete(f"{url}/{added.json()['id']}", headers=stranger.headers).status_code == 404
    assert client.delete(f"{url}/{added.json()['id']}", headers=worker.headers).status_code == 204
    assert len(client.get(f"{API}/worker/work-history", headers=worker.headers).json()) == 1


def test_confirmed_times_can_be_opened_again(client, job, clock):
    worker, employer, job_id = job
    from tests.test_attendance import add, confirm

    record = add(client, worker, job_id, day=date(2026, 12, 14)).json()
    confirm(client, employer, record)
    path = f"{API}/employer/attendance/{record['id']}/reopen"
    opened = client.post(path, headers=employer.headers)
    assert opened.status_code == 200 and opened.json()["status"] == "pending"
    assert [c["action"] for c in opened.json()["changes"]][-1] == "reopened"
