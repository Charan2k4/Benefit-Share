"""M7 - the money plan: money in, money out, savings, suggestions, privacy.

The clock says 15 December 2026, so that every month in a test is known."""

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest
from sqlalchemy import func, select

from app.models import MoneyEntry, SavingsEntry, SavingsGoal
from tests.conftest import requires_postgres
from tests.test_salary import deduct, give_advance, pay, ref

API = "/api/v1"
PLAN = f"{API}/worker/money-plan"
TODAY = date(2026, 12, 15)
OCTOBER, NOVEMBER, DECEMBER = date(2026, 10, 1), date(2026, 11, 1), date(2026, 12, 1)


@pytest.fixture
def job(client, onboard, connect, clock):
    clock(TODAY)
    worker = onboard("worker", full_name="Lakshmi Devi")
    employer = onboard("employer", full_name="Ravi Kumar")
    client.patch(f"{API}/employer/profile", json={"household_name": "Kumar family"}, headers=employer.headers)
    return worker, employer, connect(worker, employer, salary=5000, start_date=date(2026, 9, 1))


def plan(client, user, month="2026-12"):
    response = client.get(f"{PLAN}?month={month}", headers=user.headers)
    assert response.status_code == 200, response.text
    return response.json()


def confirm_all(client, worker, employment_id):
    """The worker says yes to every record of money that still waits."""
    overview = client.get(f"{API}/employments/{employment_id}/salary", headers=worker.headers).json()
    for kind in ("transactions", "advances"):
        for record in overview[kind]:
            if record["worker_status"] == "pending" and not record["voided_at"]:
                url = f"{API}/worker/salary-records/{kind}/{record['id']}/respond"
                answer = client.post(url, json={"response": "acknowledged"}, headers=worker.headers)
                assert answer.status_code == 200, answer.text


def write(client, user, amount, category="food", kind="expense", day=TODAY, **extra):
    body = {
        "kind": kind,
        "category": category,
        "amount": amount,
        "entry_date": day.isoformat(),
        "client_reference": ref(),
        **extra,
    }
    return client.post(f"{PLAN}/entries", json=body, headers=user.headers)


def save(client, user, amount, direction="put_in", day=TODAY, goal_id=None, **extra):
    body = {
        "direction": direction,
        "amount": amount,
        "entry_date": day.isoformat(),
        "goal_id": goal_id,
        "client_reference": ref(),
        **extra,
    }
    return client.post(f"{PLAN}/savings", json=body, headers=user.headers)


def add_goal(client, user, name="Sewing machine", amount=6000, day=None):
    body = {"name": name, "target_amount": amount, "target_date": day}
    return client.post(f"{PLAN}/goals", json=body, headers=user.headers)


def error(response):
    return response.status_code, response.json()["error"]["code"]


def suggested(client, user):
    return {s["code"]: s["params"] for s in plan(client, user)["suggestions"]}


# --------------------------------------------------------------------------- money in
def test_money_from_households_counts_on_the_day_it_was_paid(client, job, onboard, connect):
    worker, employer, employment_id = job
    second_employer = onboard("employer", full_name="Meera Shah")
    second = connect(worker, second_employer, salary=3000, start_date=date(2026, 9, 1))
    # November's salary, paid in December.
    pay(client, employer, employment_id, 5000, month=NOVEMBER, payment_date="2026-12-05")
    pay(client, second_employer, second, 1200)
    bonus = {"amount": 500, "bonus_date": "2026-12-10", "reason": "Festival", "client_reference": ref()}
    url = f"{API}/employer/employments/{employment_id}/bonuses"
    assert client.post(url, json=bonus, headers=employer.headers).status_code == 201

    # What a household wrote down is not money in the hand: the worker has to say so first.
    income = plan(client, worker)["income"]
    assert (income["total"], income["waiting"], income["households"]) == ("0.00", "6700.00", [])
    for one in (employment_id, second):
        confirm_all(client, worker, one)

    income = plan(client, worker)["income"]
    assert income["waiting"] == "0.00"
    by_name = {h["name"]: h["amount"] for h in income["households"]}
    assert by_name["Kumar family"] == "5500.00" and "1200.00" in by_name.values()
    assert income["total"] == "6700.00" and income["other"] == "0.00"
    assert plan(client, worker, "2026-11")["income"]["total"] == "0.00"


def test_an_advance_counts_once_when_it_is_given(client, job):
    worker, employer, employment_id = job
    advance = give_advance(client, employer, employment_id, 2000, given_on=date(2026, 12, 3)).json()
    confirm_all(client, worker, employment_id)
    assert plan(client, worker)["income"]["total"] == "2000.00"
    # Taking it back from the salary is not new money, and paying it back moves no money.
    assert deduct(client, employer, employment_id, advance["id"], 800).status_code == 201
    pay(client, employer, employment_id, 4200)
    confirm_all(client, worker, employment_id)
    assert plan(client, worker)["income"]["total"] == "6200.00"


def test_voided_and_disputed_records_do_not_count(client, job):
    worker, employer, employment_id = job
    wrong = pay(client, employer, employment_id, 1000).json()
    pay(client, employer, employment_id, 700)
    confirm_all(client, worker, employment_id)
    url = f"{API}/employer/employments/{employment_id}/transactions/{wrong['id']}/void"
    assert client.post(url, json={"reason": "Entered twice"}, headers=employer.headers).status_code == 200
    never_arrived = pay(client, employer, employment_id, 300).json()
    answer = {"response": "disputed", "note": "I did not get this"}
    url = f"{API}/worker/salary-records/transactions/{never_arrived['id']}/respond"
    assert client.post(url, json=answer, headers=worker.headers).status_code == 200
    income = plan(client, worker)["income"]
    assert (income["total"], income["disputed"]) == ("700.00", "300.00")


# --------------------------------------------------------------------------- what the worker writes down
def test_expenses_and_other_income(client, job):
    worker, employer, employment_id = job
    pay(client, employer, employment_id, 5000)
    confirm_all(client, worker, employment_id)
    for amount, category in [(1500, "rent"), ("820.50", "food"), (300, "food")]:
        assert write(client, worker, amount, category).status_code == 201
    write(client, worker, 600, "other_work", kind="income", note="Helped at a wedding")
    result = plan(client, worker)
    assert result["income"]["other"] == "600.00" and result["income"]["total"] == "5600.00"
    assert result["expenses"]["total"] == "2620.50"
    assert result["expenses"]["categories"] == [
        {"category": "rent", "amount": "1500.00"},
        {"category": "food", "amount": "1120.50"},
    ]
    assert result["left"] == "2979.50"
    assert len(result["entries"]) == 4


def test_spending_more_than_came_in_is_shown_as_it_is(client, job):
    worker, _, _ = job
    write(client, worker, 400)
    assert plan(client, worker)["left"] == "-400.00"


def test_six_months_side_by_side(client, job):
    worker, employer, employment_id = job
    pay(client, employer, employment_id, 5000, month=OCTOBER)
    confirm_all(client, worker, employment_id)
    write(client, worker, 3000, day=date(2026, 10, 20))
    write(client, worker, 900, day=date(2026, 7, 31))
    write(client, worker, 111, day=date(2026, 6, 30))  # before the six months
    trend = plan(client, worker)["trend"]
    assert [m["month"] for m in trend] == ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]
    assert trend[3] == {"month": "2026-10", "income": "5000.00", "expenses": "3000.00"}
    assert trend[0]["expenses"] == "900.00"
    # Going back in time moves the six months as well.
    assert [m["month"] for m in plan(client, worker, "2026-08")["trend"]][0] == "2026-03"
    assert plan(client, worker, "2026-06")["entries"][0]["amount"] == "111.00"


def test_entries_can_be_corrected_and_removed(client, job, db):
    worker, _, _ = job
    entry = write(client, worker, 500, "food", note="Vegetables").json()
    change = {"kind": "expense", "category": "health", "amount": 450, "entry_date": "2026-12-14"}
    changed = client.put(f"{PLAN}/entries/{entry['id']}", json=change, headers=worker.headers)
    assert changed.json() == {**entry, **change, "amount": "450.00", "note": None}
    assert client.delete(f"{PLAN}/entries/{entry['id']}", headers=worker.headers).status_code == 204
    assert error(client.delete(f"{PLAN}/entries/{entry['id']}", headers=worker.headers)) == (
        404,
        "money_entry_not_found",
    )
    assert db.scalar(select(func.count()).select_from(MoneyEntry)) == 0


def test_a_double_tap_writes_the_money_once(client, job, db):
    worker, _, _ = job
    reference = ref()
    first = write(client, worker, 500, client_reference=reference)
    second = write(client, worker, 500, client_reference=reference)
    assert first.json()["id"] == second.json()["id"]
    for _ in range(2):
        save(client, worker, 100, client_reference=reference)
    assert plan(client, worker)["savings"]["total"] == "100.00"
    assert db.scalar(select(func.count()).select_from(MoneyEntry)) == 1


@pytest.mark.parametrize(
    "wrong",
    [
        {"amount": 0},
        {"amount": -5},
        {"amount": "1.234"},
        {"category": "gold"},
        {"category": "government"},  # an income, not an expense
        {"kind": "gift"},
        {"note": "x" * 201},
        {"client_reference": "again"},
        {"worker_id": str(uuid.uuid4())},
    ],
)
def test_wrong_entries_are_refused(client, job, wrong):
    worker, _, _ = job
    assert write(client, worker, **{"amount": 100, **wrong}).status_code == 422


@pytest.mark.parametrize(
    ("day", "code"), [(date(2026, 12, 17), "future_date"), (date(2024, 12, 1), "older_than_two_years")]
)
def test_days_too_far_away_are_refused(client, job, day, code):
    worker, _, _ = job
    assert error(write(client, worker, 100, day=day)) == (422, code)
    assert error(save(client, worker, 100, day=day)) == (422, code)


@pytest.mark.parametrize("month", ["0000-05", "1999-12", "2101-01", "9999-12"])
def test_impossible_months_are_refused(client, job, month):
    """Found while testing M7: such a year crashed every page that has a month."""
    worker, employer, employment_id = job
    for url in [PLAN, f"{API}/worker/earnings", f"{API}/employments/{employment_id}/calendar"]:
        assert error(client.get(f"{url}?month={month}", headers=worker.headers)) == (422, "invalid_month"), url
    url = f"{API}/employer/salary-overview?month={month}"
    assert error(client.get(url, headers=employer.headers)) == (422, "invalid_month")


# --------------------------------------------------------------------------- savings
def test_savings_with_and_without_a_goal(client, job):
    worker, _, _ = job
    assert add_goal(client, worker, day="2027-06-01").status_code == 204
    goal = plan(client, worker)["savings"]["goals"][0]
    assert goal["saved"] == "0.00" and goal["reached"] is False
    assert save(client, worker, 2000, goal_id=goal["id"]).status_code == 204
    assert save(client, worker, 300, day=NOVEMBER).status_code == 204
    assert save(client, worker, 500, "take_out", goal_id=goal["id"]).status_code == 204
    result = plan(client, worker)
    assert result["savings"]["total"] == "1800.00" and result["savings"]["without_goal"] == "300.00"
    assert result["savings"]["goals"][0]["saved"] == "1500.00"
    assert result["put_aside"] == "1500.00"
    assert plan(client, worker, "2026-11")["put_aside"] == "300.00"
    # Money put aside is still the worker's money: it is not an expense.
    assert result["expenses"]["total"] == "0.00" and result["left"] == "0.00"
    save(client, worker, 4500, goal_id=goal["id"])
    assert plan(client, worker)["savings"]["goals"][0]["reached"] is True


def test_savings_never_fall_below_zero(client, job):
    worker, _, _ = job
    add_goal(client, worker)
    goal = plan(client, worker)["savings"]["goals"][0]["id"]
    save(client, worker, 1000)
    # What is saved without a goal does not pay for the goal.
    assert error(save(client, worker, 1, "take_out", goal_id=goal)) == (422, "more_than_saved")
    assert error(save(client, worker, "1000.01", "take_out")) == (422, "more_than_saved")
    assert save(client, worker, 1000, "take_out").status_code == 204
    entries = plan(client, worker)["savings"]["entries"]
    put_in = next(e for e in entries if e["amount"] == "1000.00")
    taken_out = next(e for e in entries if e["amount"] == "-1000.00")
    url = f"{PLAN}/savings"
    assert error(client.delete(f"{url}/{put_in['id']}", headers=worker.headers)) == (409, "savings_already_used")
    assert client.delete(f"{url}/{taken_out['id']}", headers=worker.headers).status_code == 204
    assert client.delete(f"{url}/{put_in['id']}", headers=worker.headers).status_code == 204
    assert plan(client, worker)["savings"]["total"] == "0.00"


@requires_postgres
def test_two_withdrawals_at_the_same_moment(client, job):
    worker, _, _ = job
    save(client, worker, 1000)
    with ThreadPoolExecutor(6) as pool:
        codes = list(pool.map(lambda _: save(client, worker, 700, "take_out").status_code, range(6)))
    assert sorted(codes) == [204, 422, 422, 422, 422, 422]
    assert plan(client, worker)["savings"]["total"] == "300.00"


def test_closing_a_goal_keeps_the_money(client, job, db):
    worker, _, _ = job
    add_goal(client, worker)
    goal = plan(client, worker)["savings"]["goals"][0]["id"]
    save(client, worker, 900, goal_id=goal)
    assert client.post(f"{PLAN}/goals/{goal}/close", headers=worker.headers).status_code == 204
    savings = plan(client, worker)["savings"]
    assert savings["goals"] == [] and savings["without_goal"] == savings["total"] == "900.00"
    assert db.scalar(select(SavingsGoal.closed_at)) is not None  # kept in the history
    # A closed goal takes no more money.
    assert error(save(client, worker, 10, goal_id=goal)) == (404, "savings_goal_not_found")
    assert error(client.post(f"{PLAN}/goals/{goal}/close", headers=worker.headers)) == (404, "savings_goal_not_found")


def test_goals_can_be_changed(client, job):
    worker, _, _ = job
    add_goal(client, worker, day="2027-01-10")
    goal = plan(client, worker)["savings"]["goals"][0]["id"]
    change = {"name": "School fees", "target_amount": 9000, "target_date": None}
    assert client.put(f"{PLAN}/goals/{goal}", json=change, headers=worker.headers).status_code == 204
    changed = plan(client, worker)["savings"]["goals"][0]
    assert (changed["name"], changed["target_amount"], changed["target_date"]) == ("School fees", "9000.00", None)
    past = {**change, "target_date": "2026-12-15"}
    assert error(client.put(f"{PLAN}/goals/{goal}", json=past, headers=worker.headers)) == (422, "target_in_past")


def test_a_goal_whose_day_has_passed_can_still_be_renamed(client, job, clock):
    worker, _, _ = job
    add_goal(client, worker, day="2026-12-20")
    goal = plan(client, worker)["savings"]["goals"][0]["id"]
    clock(date(2026, 12, 28))
    change = {"name": "New name", "target_amount": 6000, "target_date": "2026-12-20"}
    assert client.put(f"{PLAN}/goals/{goal}", json=change, headers=worker.headers).status_code == 204
    assert "goal_each_month" not in suggested(client, worker)


def test_limits_for_goals(client, job):
    worker, _, _ = job
    assert error(add_goal(client, worker, day="2026-12-01")) == (422, "target_in_past")
    for number in range(10):
        assert add_goal(client, worker, name=f"Goal {number}").status_code == 204
    assert error(add_goal(client, worker)) == (409, "too_many_goals")


# --------------------------------------------------------------------------- suggestions
def test_first_suggestion_is_to_write_down_expenses(client, job):
    worker, _, _ = job
    assert suggested(client, worker) == {"write_expenses": {}}
    write(client, worker, 100)  # this month is not over yet
    assert suggested(client, worker) == {"write_expenses": {}}


def test_suggestions_use_the_last_complete_months(client, job):
    worker, employer, employment_id = job
    for month, spent in [(OCTOBER, 3000), (NOVEMBER, 4000)]:
        pay(client, employer, employment_id, 5000, month=month)
        write(client, worker, spent, day=month)
    confirm_all(client, worker, employment_id)
    save(client, worker, 200)
    # Average: 5,000 came in, 3,500 went out.
    assert suggested(client, worker) == {
        "left_each_month": {"amount": "1500.00"},
        "reserve": {"amount": "10500.00", "saved_amount": "200.00"},
    }
    # The same advice, whichever month is on the screen.
    assert plan(client, worker, "2026-05")["suggestions"] == plan(client, worker)["suggestions"]
    save(client, worker, 10300)
    assert "reserve_ready" in suggested(client, worker) and "reserve" not in suggested(client, worker)


def test_suggestion_when_more_goes_out_than_comes_in(client, job):
    worker, employer, employment_id = job
    pay(client, employer, employment_id, 5000, month=NOVEMBER)
    confirm_all(client, worker, employment_id)
    write(client, worker, "5614.20", day=NOVEMBER)
    assert suggested(client, worker)["spent_more"] == {"amount": "610.00"}


def test_monthly_amount_for_a_goal(client, job):
    worker, _, _ = job
    add_goal(client, worker, amount=6000, day="2027-04-15")
    goal = plan(client, worker)["savings"]["goals"][0]["id"]
    save(client, worker, 1000, goal_id=goal)
    assert suggested(client, worker)["goal_each_month"] == {
        "goal": "Sewing machine",
        "amount": "1250.00",
        "target_date": "2027-04-15",
    }
    save(client, worker, 5000, goal_id=goal)
    assert "goal_each_month" not in suggested(client, worker)


# --------------------------------------------------------------------------- privacy
def test_another_worker_finds_nothing(client, job, onboard, db):
    worker, _, _ = job
    entry = write(client, worker, 500).json()["id"]
    add_goal(client, worker)
    save(client, worker, 500)
    mine = plan(client, worker)["savings"]
    goal, saved = mine["goals"][0]["id"], mine["entries"][0]["id"]
    other = onboard("worker")
    theirs = plan(client, other)
    assert theirs["entries"] == [] and theirs["savings"]["total"] == "0.00" and theirs["income"]["households"] == []
    change = {"kind": "expense", "category": "food", "amount": 1, "entry_date": TODAY.isoformat()}
    goal_change = {"name": "Mine now", "target_amount": 1}
    assert client.put(f"{PLAN}/entries/{entry}", json=change, headers=other.headers).status_code == 404
    assert client.delete(f"{PLAN}/entries/{entry}", headers=other.headers).status_code == 404
    assert client.put(f"{PLAN}/goals/{goal}", json=goal_change, headers=other.headers).status_code == 404
    assert client.post(f"{PLAN}/goals/{goal}/close", headers=other.headers).status_code == 404
    assert client.delete(f"{PLAN}/savings/{saved}", headers=other.headers).status_code == 404
    assert save(client, other, 10, goal_id=goal).status_code == 404
    assert db.scalar(select(func.count()).select_from(SavingsEntry)) == 1


def test_employers_societies_and_agencies_have_no_way_in(client, job, society_admin, agency):
    worker, employer, _ = job
    entry = write(client, worker, 500).json()["id"]
    for user in (employer, society_admin, agency()):
        assert client.get(PLAN, headers=user.headers).status_code == 403
        assert write(client, user, 100).status_code == 403
        assert save(client, user, 100).status_code == 403
        assert add_goal(client, user).status_code == 403
        assert client.delete(f"{PLAN}/entries/{entry}", headers=user.headers).status_code == 403
    assert client.get(PLAN).status_code == 401


def test_the_employer_never_sees_a_trace_of_it(client, job):
    """What an employer can read about a worker does not change when the worker plans money."""
    worker, employer, employment_id = job
    pages = [f"/employments/{employment_id}", f"/employments/{employment_id}/salary", "/employer/dashboard"]

    def seen():
        return [client.get(f"{API}{page}", headers=employer.headers).json() for page in pages]

    before = seen()
    write(client, worker, 1234)
    write(client, worker, 4321, "government", kind="income")
    add_goal(client, worker, name="Leave this job")
    save(client, worker, 777)
    assert seen() == before
