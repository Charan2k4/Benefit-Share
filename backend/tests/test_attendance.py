"""Attendance: check-in and check-out, corrections, answers of the household, late arrivals.

The clock is set by each test. The week used here: Monday 14 to Sunday 20 December 2026."""

from datetime import date, timedelta

import pytest
from sqlalchemy import select, text, update
from sqlalchemy.exc import DBAPIError

from app.models import AttendanceRecord, HouseholdHoliday
from app.services import reminders
from tests.conftest import notification_codes, requires_postgres
from tests.test_row_level_security import _query

API = "/api/v1"
MONDAY = date(2026, 12, 14)
TUESDAY, WEDNESDAY, THURSDAY = (MONDAY + timedelta(days=n) for n in (1, 2, 3))
START = date(2026, 11, 1)
MORNINGS = {"weekdays": [1, 2, 3, 4, 5, 6], "start_time": "08:00", "end_time": "11:00"}
EVENINGS = {"weekdays": [1, 2, 3, 4, 5, 6], "start_time": "18:00", "end_time": "19:30"}


@pytest.fixture
def job(client, onboard, connect, clock):
    """Lakshmi works for Ravi since 1 November. The clock says Monday, 7:00."""
    clock(MONDAY, 7)
    worker = onboard("worker", full_name="Lakshmi Devi")
    employer = onboard("employer", full_name="Ravi Kumar")
    client.patch(f"{API}/employer/profile", json={"household_name": "Kumar family"}, headers=employer.headers)
    return worker, employer, connect(worker, employer, salary=6000, start_date=START)


def agree(client, employer, job_id, *slots, start=START, grace=15):
    body = {"slots": list(slots) or [MORNINGS], "effective_from": start.isoformat(), "grace_minutes": grace}
    response = client.post(f"{API}/employer/employments/{job_id}/schedule", json=body, headers=employer.headers)
    assert response.status_code == 200, response.text


def change_times(client, employer, worker, job_id, *slots, start):
    """Times that are agreed already change only when both sides say yes."""
    body = {"slots": list(slots), "effective_from": start.isoformat()}
    path = f"{API}/employments/{job_id}/schedule-changes"
    asked = client.post(path, json=body, headers=employer.headers)
    assert asked.status_code == 200, asked.text
    change = asked.json()["schedule_change"]["id"]
    answered = client.post(f"{path}/{change}/answer", json={"accept": True}, headers=worker.headers)
    assert answered.status_code == 200, answered.text
    return answered.json()


def check_in(client, worker, job_id):
    return client.post(f"{API}/worker/attendance/check-in", json={"employment_id": job_id}, headers=worker.headers)


def check_out(client, worker, record_id, finished_at=None):
    body = {"finished_at": finished_at} if finished_at else {}
    return client.post(f"{API}/worker/attendance/{record_id}/check-out", json=body, headers=worker.headers)


def add(client, worker, job_id, day=MONDAY, start="08:00", end="11:00", **extra):
    body = {"employment_id": job_id, "work_date": day.isoformat(), "start_time": start, "end_time": end, **extra}
    return client.post(f"{API}/worker/attendance", json=body, headers=worker.headers)


def correct(client, worker, record_id, start="08:00", end="11:00", **extra):
    body = {"start_time": start, "end_time": end, **extra}
    return client.post(f"{API}/worker/attendance/{record_id}/correct", json=body, headers=worker.headers)


def confirm(client, employer, *records):
    seen = [{"id": r["id"], "updated_at": r["updated_at"]} for r in records]
    return client.post(f"{API}/employer/attendance/confirm", json={"records": seen}, headers=employer.headers)


def dispute(client, employer, record_id, reason="You left at 10"):
    return client.post(
        f"{API}/employer/attendance/{record_id}/dispute", json={"reason": reason}, headers=employer.headers
    )


def month(client, user, job_id, value="2026-12"):
    response = client.get(f"{API}/employments/{job_id}/calendar?month={value}", headers=user.headers)
    assert response.status_code == 200, response.text
    return response.json()


def summary(client, user, job_id, value="2026-12"):
    return month(client, user, job_id, value)["jobs"][0]["summary"]


def alert_codes(client, user, role):
    return [a["code"] for a in client.get(f"{API}/{role}/dashboard", headers=user.headers).json()["alerts"]]


def error(response):
    return response.status_code, response.json()["error"]["code"]


# --------------------------------------------------------------------------- checking in and out
def test_the_server_clock_writes_the_times(client, job, clock):
    worker, employer, job_id = job
    clock(MONDAY, 8, 2)
    started = check_in(client, worker, job_id)
    assert started.status_code == 201, started.text
    assert started.json()["check_in_at"] == "2026-12-14T08:02:00+05:30"
    today = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()["today"][0]
    assert today["name"] == "Kumar family" and today["open_record"]["id"] == started.json()["id"]
    assert today["has_times"] is False
    agree(client, employer, job_id, MORNINGS)
    assert client.get(f"{API}/worker/dashboard", headers=worker.headers).json()["today"][0]["has_times"] is True
    assert (
        client.get(f"{API}/employer/dashboard", headers=employer.headers).json()["today"][0]["name"] == "Lakshmi Devi"
    )

    clock(MONDAY, 11, 32)
    finished = check_out(client, worker, started.json()["id"]).json()
    assert (finished["minutes"], finished["status"], finished["source"]) == (210, "pending", "check_in")
    assert [c["action"] for c in finished["changes"]] == ["checked_in", "checked_out"]


def test_tapping_twice_changes_nothing(client, job, clock):
    worker, _, job_id = job
    clock(MONDAY, 8)
    first = check_in(client, worker, job_id).json()
    clock(MONDAY, 8, 5)
    assert check_in(client, worker, job_id).json()["id"] == first["id"]
    clock(MONDAY, 11)
    done = check_out(client, worker, first["id"]).json()
    clock(MONDAY, 11, 10)
    assert check_out(client, worker, first["id"]).json()["check_out_at"] == done["check_out_at"]


def test_two_visits_on_one_day(client, job, clock):
    worker, _, job_id = job
    for start, end in [(8, 11), (18, 19)]:
        clock(MONDAY, start)
        record = check_in(client, worker, job_id).json()
        clock(MONDAY, end)
        assert check_out(client, worker, record["id"]).status_code == 200
    result = summary(client, worker, job_id)
    assert (result["worked_days"], result["worked_minutes"], result["waiting"]) == (1, 240, 2)


def test_a_forgotten_check_out_asks_for_the_time(client, job, clock):
    worker, _, job_id = job
    clock(MONDAY, 8)
    record = check_in(client, worker, job_id).json()
    clock(TUESDAY, 8)
    assert "worker_end_time_needed" in alert_codes(client, worker, "worker")
    assert error(check_in(client, worker, job_id)) == (409, "end_time_needed")
    assert error(check_out(client, worker, record["id"])) == (422, "end_time_needed")
    # Every month shows it, so it is not forgotten a second time when the month changes.
    assert month(client, worker, job_id, "2027-01")["jobs"][0]["open_record"]["end_time_needed"] is True
    finished = check_out(client, worker, record["id"], "11:15").json()
    assert finished["check_out_at"] == "2026-12-14T11:15:00+05:30"  # Monday, not Tuesday
    assert check_in(client, worker, job_id).status_code == 201
    assert "worker_end_time_needed" not in alert_codes(client, worker, "worker")


def test_work_past_midnight(client, job, clock):
    worker, _, job_id = job
    clock(MONDAY, 21)
    record = check_in(client, worker, job_id).json()
    clock(TUESDAY, 7)
    finished = check_out(client, worker, record["id"], "06:30").json()
    assert (finished["minutes"], finished["work_date"]) == (570, "2026-12-14")


def test_the_end_cannot_be_in_the_future(client, job, clock):
    worker, _, job_id = job
    clock(MONDAY, 8)
    record = check_in(client, worker, job_id).json()
    clock(MONDAY, 10)
    assert error(check_out(client, worker, record["id"], "12:00")) == (422, "time_in_future")


def test_work_must_have_started_and_not_ended(client, onboard, connect, clock):
    clock(MONDAY, 9)
    worker, employer = onboard("worker"), onboard("employer")
    job_id = connect(worker, employer, start_date=WEDNESDAY)
    assert error(check_in(client, worker, job_id)) == (422, "work_not_started")
    clock(WEDNESDAY, 9)
    assert check_in(client, worker, job_id).status_code == 201
    end = {"end_date": WEDNESDAY.isoformat()}
    client.post(f"{API}/employments/{job_id}/end", json=end, headers=worker.headers)
    record = month(client, worker, job_id)["days"][0]["entries"][0]["records"][0]
    clock(WEDNESDAY, 12)
    assert check_out(client, worker, record["id"]).status_code == 200  # the last day still counts
    assert error(check_in(client, worker, job_id)) == (409, "employment_ended")


# --------------------------------------------------------------------------- adding and correcting
def test_a_forgotten_day_can_be_added(client, job, clock):
    worker, _, job_id = job
    clock(TUESDAY, 9)
    record = add(client, worker, job_id, note="The phone was empty").json()
    assert (record["source"], record["status"], record["minutes"]) == ("added_later", "pending", 180)
    assert record["changes"][0]["note"] == "The phone was empty"


@pytest.mark.parametrize(
    ("details", "expected"),
    [
        ({"start": "09:00", "end": "10:00"}, (409, "work_time_overlap")),
        ({"day": TUESDAY, "start": "08:00", "end": "11:00"}, (422, "time_in_future")),
        ({"day": START - timedelta(days=1)}, (422, "outside_employment")),
        ({"day": date(2026, 11, 2)}, (422, "too_long_ago")),
    ],
)
def test_impossible_days_are_refused(client, job, clock, details, expected):
    worker, _, job_id = job
    clock(TUESDAY, 9)
    assert add(client, worker, job_id).status_code == 201
    assert error(add(client, worker, job_id, **details)) == expected


def test_a_correction_keeps_the_history(client, job, clock):
    worker, employer, job_id = job
    clock(TUESDAY, 9)
    record = add(client, worker, job_id).json()
    changed = correct(client, worker, record["id"], end="12:00", note="I stayed longer").json()
    assert (changed["minutes"], changed["worker_note"]) == (240, "I stayed longer")
    seen = month(client, employer, job_id)["days"][0]["entries"][0]["records"][0]
    assert [(c["action"], c["check_out_at"][11:16], c["by"]) for c in seen["changes"]] == [
        ("added", "11:00", "worker"),
        ("corrected", "12:00", "worker"),
    ]


def test_the_start_can_be_corrected_while_still_at_work(client, job, clock):
    worker, _, job_id = job
    clock(MONDAY, 9)
    record = check_in(client, worker, job_id).json()
    body = {"start_time": "08:00"}
    changed = client.post(f"{API}/worker/attendance/{record['id']}/correct", json=body, headers=worker.headers).json()
    assert changed["check_in_at"][11:16] == "08:00" and changed["check_out_at"] is None


def test_a_mistake_can_be_taken_back(client, job, clock):
    worker, _, job_id = job
    clock(MONDAY, 8)
    record = check_in(client, worker, job_id).json()
    path = f"{API}/worker/attendance/{record['id']}/cancel"
    assert client.post(path, headers=worker.headers).status_code == 204
    assert client.post(path, headers=worker.headers).status_code == 204
    assert error(correct(client, worker, record["id"])) == (404, "attendance_not_found")
    assert month(client, worker, job_id)["days"] == []
    assert check_in(client, worker, job_id).json()["id"] != record["id"]


# --------------------------------------------------------------------------- the household answers
def test_the_household_confirms_several_days_at_once(client, job, clock):
    worker, employer, job_id = job
    clock(WEDNESDAY, 9)
    records = [add(client, worker, job_id, day=day).json() for day in (MONDAY, TUESDAY)]
    groups = client.get(f"{API}/employer/attendance/waiting", headers=employer.headers).json()
    assert [(g["worker_name"], len(g["records"])) for g in groups] == [("Lakshmi Devi", 2)]
    assert "employer_attendance_waiting" in alert_codes(client, employer, "employer")
    assert confirm(client, employer, *groups[0]["records"]).json() == {"confirmed": 2}
    assert confirm(client, employer, *groups[0]["records"]).json() == {"confirmed": 0}
    assert client.get(f"{API}/employer/attendance/waiting", headers=employer.headers).json() == []
    assert error(correct(client, worker, records[0]["id"])) == (409, "attendance_confirmed")
    result = summary(client, worker, job_id)
    assert (result["worked_days"], result["waiting"], result["worked_minutes"]) == (2, 0, 360)


def test_nobody_confirms_times_they_have_not_seen(client, job, clock):
    worker, employer, job_id = job
    clock(TUESDAY, 9)
    on_screen = add(client, worker, job_id).json()
    correct(client, worker, on_screen["id"], end="15:00")
    assert error(confirm(client, employer, on_screen)) == (409, "attendance_changed")
    open_record = check_in(client, worker, job_id).json()
    assert error(confirm(client, employer, open_record)) == (409, "attendance_changed")
    assert error(dispute(client, employer, open_record["id"])) == (409, "work_not_finished")


def test_a_dispute_needs_a_reason_and_can_be_solved(client, job, clock):
    worker, employer, job_id = job
    clock(TUESDAY, 9)
    record = add(client, worker, job_id).json()
    assert dispute(client, employer, record["id"], reason=" ").status_code == 422
    disputed = dispute(client, employer, record["id"]).json()
    assert (disputed["status"], disputed["employer_note"]) == ("disputed", "You left at 10")
    assert "attendance_disputed" in notification_codes(client, worker)
    alerts = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()["alerts"]
    alert = next(a for a in alerts if a["code"] == "worker_attendance_disputed")
    assert alert["link"] == f"/worker/work/{job_id}/days/2026-12"  # opens the right month
    result = summary(client, worker, job_id)
    assert (result["worked_days"], result["disputed"]) == (0, 1)

    corrected = correct(client, worker, record["id"], end="10:00").json()
    assert (corrected["status"], corrected["employer_note"]) == ("pending", None)
    assert "attendance_corrected" in notification_codes(client, employer)
    assert confirm(client, employer, corrected).json() == {"confirmed": 1}


def test_a_confirmed_day_can_still_be_questioned(client, job, clock):
    worker, employer, job_id = job
    clock(TUESDAY, 9)
    record = add(client, worker, job_id).json()
    confirm(client, employer, record)
    assert dispute(client, employer, record["id"], "Wrong day").json()["status"] == "disputed"


def test_other_people_have_no_access(client, job, clock, onboard, society_admin, agency):
    worker, employer, job_id = job
    clock(TUESDAY, 9)
    record = add(client, worker, job_id).json()
    other_worker, other_employer = onboard("worker"), onboard("employer")
    assert error(correct(client, other_worker, record["id"])) == (404, "attendance_not_found")
    assert error(confirm(client, other_employer, record)) == (404, "attendance_not_found")
    assert error(dispute(client, other_employer, record["id"])) == (404, "attendance_not_found")
    assert error(check_in(client, other_worker, job_id)) == (404, "employment_not_found")
    # The two sides cannot swap roles, and organisations see nothing.
    assert confirm(client, worker, record).status_code == 403
    assert check_in(client, employer, job_id).status_code == 403
    for user in (society_admin, agency()):
        for path in [
            f"employments/{job_id}/calendar",
            "worker/calendar",
            "employer/calendar",
            "employer/attendance/waiting",
            "employer/leave",
            "worker/leave",
            "employer/holidays",
        ]:
            assert client.get(f"{API}/{path}", headers=user.headers).status_code == 403, path


# --------------------------------------------------------------------------- late arrivals
def arrive(client, clock, worker, job_id, day, hour, minute=0):
    clock(day, hour, minute)
    return check_in(client, worker, job_id).json()


@pytest.mark.parametrize(("minute", "late"), [(0, 0), (15, 0), (16, 16), (40, 40)])
def test_late_starts_after_the_grace_minutes(client, job, clock, minute, late):
    worker, employer, job_id = job
    agree(client, employer, job_id)
    record = arrive(client, clock, worker, job_id, MONDAY, 8, minute)
    assert record["late_minutes"] == late
    assert ("worker_arrived_late" in notification_codes(client, employer)) is (late > 0)


def test_coming_early_or_coming_back_is_not_late(client, job, clock):
    worker, employer, job_id = job
    agree(client, employer, job_id, MORNINGS, EVENINGS)
    early = arrive(client, clock, worker, job_id, MONDAY, 7, 30)
    clock(MONDAY, 9)
    check_out(client, worker, early["id"])
    back = arrive(client, clock, worker, job_id, MONDAY, 9, 40)
    clock(MONDAY, 11)
    check_out(client, worker, back["id"])
    evening = arrive(client, clock, worker, job_id, MONDAY, 18, 30)
    assert [r["late_minutes"] for r in (early, back, evening)] == [0, 0, 30]


def test_late_for_a_night_that_started_yesterday(client, job, clock):
    worker, employer, job_id = job
    agree(client, employer, job_id, {"weekdays": [1], "start_time": "22:00", "end_time": "06:00"})
    assert arrive(client, clock, worker, job_id, TUESDAY, 0, 30)["late_minutes"] == 150


def test_new_times_do_not_make_anyone_late_afterwards(client, job, clock):
    worker, employer, job_id = job
    agree(client, employer, job_id, {**MORNINGS, "start_time": "09:00", "end_time": "12:00"})
    assert arrive(client, clock, worker, job_id, MONDAY, 9)["late_minutes"] == 0
    clock(MONDAY, 10)
    change_times(client, employer, worker, job_id, MORNINGS, start=MONDAY)  # "from today", entered at 10:00
    monday = next(d for d in month(client, worker, job_id)["days"] if d["day"] == MONDAY.isoformat())["entries"][0]
    assert monday["visits"] == [{"start_time": "08:00", "end_time": "11:00", "overlaps": []}]
    assert monday["records"][0]["late_minutes"] == 0


def test_the_household_can_switch_the_messages_off(client, job, clock):
    worker, employer, job_id = job
    agree(client, employer, job_id)
    path = f"{API}/employer/employments/{job_id}/arrival-alerts"
    assert client.put(path, json={"on": False}, headers=employer.headers).json()["arrival_alerts"] is False
    detail = client.get(f"{API}/employments/{job_id}", headers=worker.headers).json()
    assert detail["arrival_alerts"] is None  # a setting of the household only
    assert arrive(client, clock, worker, job_id, MONDAY, 9)["late_minutes"] == 60
    assert "worker_arrived_late" not in notification_codes(client, employer)


# --------------------------------------------------------------------------- "has not checked in yet"
@pytest.fixture
def expected(client, db, job, clock):
    """Lakshmi uses the check-in (she did on Monday) and is expected on Tuesday at 8:00."""
    worker, employer, job_id = job
    agree(client, employer, job_id)
    record = arrive(client, clock, worker, job_id, MONDAY, 8)
    clock(MONDAY, 11)
    check_out(client, worker, record["id"])
    return worker, employer, job_id


def remind(db, clock, day, hour, minute=0):
    return reminders.run(db, clock(day, hour, minute))


def test_both_sides_hear_once_that_nobody_checked_in(client, db, expected, clock):
    worker, employer, _ = expected
    assert remind(db, clock, TUESDAY, 8, 15) == 0  # still inside the grace minutes
    assert remind(db, clock, TUESDAY, 8, 16) == 2
    assert remind(db, clock, TUESDAY, 8, 30) == 0
    assert "not_checked_in" in notification_codes(client, worker)
    assert "worker_not_checked_in" in notification_codes(client, employer)


def test_no_message_once_the_worker_is_there_or_the_visit_is_over(client, db, expected, clock):
    worker, _, job_id = expected
    assert remind(db, clock, WEDNESDAY, 11, 1) == 0  # nobody needs this message after the visit
    arrive(client, clock, worker, job_id, THURSDAY, 7, 50)
    assert remind(db, clock, THURSDAY, 9) == 0


@pytest.mark.parametrize("reason", ["leave asked for", "leave approved", "holiday", "new times", "check-in not used"])
def test_no_false_alarm(client, db, expected, clock, reason):
    worker, employer, job_id = expected
    clock(MONDAY, 12)
    days = {"start_date": TUESDAY.isoformat(), "end_date": TUESDAY.isoformat()}
    if reason.startswith("leave"):
        body = {"employment_ids": [job_id], **days}
        leave = client.post(f"{API}/worker/leave", json=body, headers=worker.headers).json()[0]
        if reason == "leave approved":
            client.post(f"{API}/employer/leave/{leave['id']}/approve", json={}, headers=employer.headers)
    elif reason == "holiday":
        client.post(f"{API}/employer/holidays", json={"title": "Family trip", **days}, headers=employer.headers)
    elif reason == "new times":
        clock(TUESDAY, 8, 10)
        change_times(client, employer, worker, job_id, {**MORNINGS, "start_time": "07:00"}, start=TUESDAY)
    else:
        db.execute(text("delete from attendance_changes"))
        db.execute(text("delete from attendance_records"))
        db.commit()
    assert remind(db, clock, TUESDAY, 9) == 0


def test_only_the_worker_is_reminded_when_the_household_switched_it_off(client, db, expected, clock):
    worker, employer, job_id = expected
    client.put(f"{API}/employer/employments/{job_id}/arrival-alerts", json={"on": False}, headers=employer.headers)
    assert remind(db, clock, TUESDAY, 9) == 1
    assert "not_checked_in" in notification_codes(client, worker)


# --------------------------------------------------------------------------- calendar and summary
def test_the_monthly_summary_with_known_numbers(client, job, clock):
    """Monday to Saturday from 7 December. Worked 7, 8 and 9 (late), nothing on 10,
    leave on 11, holiday on 12, dispute on 14, not over yet on 15."""
    worker, employer, job_id = job
    agree(client, employer, job_id, start=date(2026, 12, 7))
    clock(TUESDAY, 7)
    for day, start, end in [
        (7, "08:00", "11:00"),
        (8, "08:00", "11:00"),
        (9, "08:30", "11:00"),
        (14, "08:00", "09:00"),
    ]:
        record = add(client, worker, job_id, day=date(2026, 12, day), start=start, end=end).json()
    dispute(client, employer, record["id"])
    leave = {"employment_ids": [job_id], "start_date": "2026-12-11", "end_date": "2026-12-11"}
    asked = client.post(f"{API}/worker/leave", json=leave, headers=worker.headers).json()[0]
    client.post(f"{API}/employer/leave/{asked['id']}/approve", json={}, headers=employer.headers)
    holiday = {"title": "Wedding", "start_date": "2026-12-12", "end_date": "2026-12-13"}
    client.post(f"{API}/employer/holidays", json=holiday, headers=employer.headers)

    for user in (worker, employer):
        assert summary(client, user, job_id) == {
            # 7-12, 14-19, 21-26, 28-31 = 22 agreed days, minus leave and holiday
            "planned_days": 20,
            "worked_days": 3,
            "worked_minutes": 180 + 180 + 150,
            "leave_days": 1,
            "holiday_days": 1,  # the 13th is a Sunday: no work day anyway
            "late_days": 0,  # the times were entered after these days, so nobody was late
            "days_without_record": 1,
            "waiting": 3,
            "disputed": 1,
        }


def test_the_calendar_shows_every_household_but_only_to_the_worker(client, job, onboard, connect, clock):
    worker, employer, job_id = job
    agree(client, employer, job_id)
    other = onboard("employer", full_name="Meena Shah")
    other_job = connect(worker, other, start_date=TUESDAY)
    agree(client, other, other_job, EVENINGS, start=TUESDAY)
    mine = client.get(f"{API}/worker/calendar?month=2026-12", headers=worker.headers).json()
    assert {j["name"] for j in mine["jobs"]} == {"Kumar family", "Meena Shah"}
    by_day = {d["day"]: d["entries"] for d in mine["days"]}
    assert len(by_day["2026-12-14"]) == 1 and len(by_day["2026-12-15"]) == 2
    assert by_day["2026-12-15"][0]["visits"] == [{"start_time": "08:00", "end_time": "11:00", "overlaps": []}]
    assert "2026-12-13" not in by_day  # Sunday
    theirs = client.get(f"{API}/employer/calendar?month=2026-12", headers=employer.headers).json()
    assert [j["name"] for j in theirs["jobs"]] == ["Lakshmi Devi"]
    assert client.get(f"{API}/employer/calendar?month=2026-10", headers=employer.headers).json()["jobs"] == []


def test_attendance_and_leave_never_change_the_salary(client, job, clock):
    worker, employer, job_id = job
    before = client.get(f"{API}/worker/earnings?month=2026-12", headers=worker.headers).json()
    clock(TUESDAY, 9)
    dispute(client, employer, add(client, worker, job_id).json()["id"])
    leave = {"employment_ids": [job_id], "start_date": "2026-12-16", "end_date": "2026-12-18"}
    client.post(f"{API}/worker/leave", json=leave, headers=worker.headers)
    assert client.get(f"{API}/worker/earnings?month=2026-12", headers=worker.headers).json() == before


# --------------------------------------------------------------------------- database
@requires_postgres
def test_the_database_protects_confirmed_times(client, db, job, clock):
    worker, employer, job_id = job
    clock(TUESDAY, 9)
    record = add(client, worker, job_id).json()
    confirm(client, employer, record)
    stored = db.scalar(select(AttendanceRecord))
    for change in [
        {"check_out_at": stored.check_out_at + timedelta(hours=1)},
        {"source": "check_in"},
        {"status": "pending"},  # would contradict decided_at
        {"check_out_at": stored.check_in_at + timedelta(hours=25), "status": "disputed", "employer_note": "x"},
    ]:
        with pytest.raises(DBAPIError):
            db.execute(update(AttendanceRecord).values(**change))
        db.rollback()
    with pytest.raises(DBAPIError):
        db.execute(text("update attendance_changes set note = 'changed'"))


@requires_postgres
def test_only_the_two_sides_read_the_rows(client, engine, job, clock, onboard, society_admin):
    worker, employer, job_id = job
    clock(TUESDAY, 9)
    add(client, worker, job_id)
    days = {"start_date": WEDNESDAY.isoformat(), "end_date": WEDNESDAY.isoformat()}
    client.post(f"{API}/worker/leave", json={"employment_ids": [job_id], **days}, headers=worker.headers)
    client.post(f"{API}/employer/holidays", json={"title": "Puja", **days}, headers=employer.headers)
    tables = ("attendance_records", "attendance_changes", "leave_requests", "household_holidays")
    for user, expected in [
        (worker, 1),
        (employer, 1),
        (onboard("worker"), 0),
        (onboard("employer"), 0),
        (society_admin, 0),
    ]:
        for table in tables:
            rows = _query(engine, "authenticated", user.id, f"select count(*) from public.{table}")
            assert rows[0][0] == expected, table


@requires_postgres
def test_a_holiday_can_only_be_for_a_worker_of_the_household(client, db, job, onboard):
    _, _, job_id = job
    stranger = onboard("employer")
    db.add(
        HouseholdHoliday(
            employer_id=stranger.id, employment_id=job_id, start_date=MONDAY, end_date=MONDAY, title="Not mine"
        )
    )
    with pytest.raises(DBAPIError):
        db.flush()
