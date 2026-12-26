"""M8 - help with money: requests, promises, money given, and who sees what.

The clock says 15 December 2026, so that every date in a test is known."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError

from app.models import AssistanceContribution, AssistanceRequest, Notification
from app.services.message_templates import render, template_name
from tests.conftest import new_phone, notification_codes, requires_postgres
from tests.test_attendance import alert_codes
from tests.test_messages import deliveries, want
from tests.test_planning import confirm_all
from tests.test_salary import pay, ref

API = "/api/v1"
WORKER, EMPLOYER = f"{API}/worker/assistance", f"{API}/employer/assistance"
TODAY = date(2026, 12, 15)


@pytest.fixture
def homes(client, onboard, connect, clock):
    """One worker, two households."""
    clock(TODAY)
    worker = onboard("worker", full_name="Lakshmi Devi")
    ravi, meera = onboard("employer", full_name="Ravi Kumar"), onboard("employer", full_name="Meera Shah")
    start = date(2026, 9, 1)
    jobs = [connect(worker, ravi, salary=5000, start_date=start), connect(worker, meera, salary=3000, start_date=start)]
    return worker, ravi, meera, jobs


def error(response):
    return response.status_code, response.json()["error"]["code"]


def ask(client, worker, *jobs, amount=4000, **extra):
    body = {"purpose": "health", "amount": amount, "employment_ids": jobs, "client_reference": ref(), **extra}
    return client.post(WORKER, json=body, headers=worker.headers)


def mine(client, worker):
    response = client.get(WORKER, headers=worker.headers)
    assert response.status_code == 200, response.text
    return response.json()


def shared(client, employer):
    response = client.get(EMPLOYER, headers=employer.headers)
    assert response.status_code == 200, response.text
    return response.json()


def promise(client, employer, amount, part=None, **extra):
    part = part or shared(client, employer)[0]["id"]
    return client.post(f"{EMPLOYER}/{part}/pledge", json={"amount": amount, **extra}, headers=employer.headers)


def give(client, employer, amount, part=None, **extra):
    part = part or shared(client, employer)[0]["id"]
    body = {
        "amount": amount,
        "given_on": TODAY.isoformat(),
        "payment_method": "upi",
        "client_reference": ref(),
        **extra,
    }
    return client.post(f"{EMPLOYER}/{part}/contributions", json=body, headers=employer.headers)


def decline(client, employer):
    part = shared(client, employer)[0]["id"]
    return client.post(f"{EMPLOYER}/{part}/decline", headers=employer.headers)


def respond(client, worker, contribution, response="acknowledged", note=None):
    url = f"{WORKER}/contributions/{contribution['id']}/respond"
    return client.post(url, json={"response": response, "note": note}, headers=worker.headers)


def void(client, employer, contribution, reason="Entered twice"):
    url = f"{EMPLOYER}/contributions/{contribution['id']}/void"
    return client.post(url, json={"reason": reason}, headers=employer.headers)


def money_of(request):
    return tuple(request[key] for key in ("given", "promised", "still_needed"))


# --------------------------------------------------------------------------- who sees a request
def test_only_the_chosen_household_sees_the_request(client, homes):
    worker, ravi, meera, jobs = homes
    response = ask(client, worker, jobs[0], message="Hospital bill for my mother", needed_by="2026-12-28")
    assert response.status_code == 201, response.text
    seen = shared(client, ravi)
    assert [(r["worker_name"], r["purpose"], r["amount"]) for r in seen] == [("Lakshmi Devi", "health", "4000.00")]
    assert (seen[0]["message"], seen[0]["needed_by"]) == ("Hospital bill for my mother", "2026-12-28")
    assert "assistance_asked" in notification_codes(client, ravi)
    assert "employer_assistance_waiting" in alert_codes(client, ravi, "employer")
    assert shared(client, meera) == []
    assert "assistance_asked" not in notification_codes(client, meera)
    assert "employer_assistance_waiting" not in alert_codes(client, meera, "employer")


def test_a_household_does_not_learn_who_else_was_asked(client, homes):
    worker, ravi, meera, jobs = homes
    ask(client, worker, *jobs)
    promise(client, meera, 1000, note="Get well soon")
    give(client, meera, 700)
    seen = shared(client, ravi)
    assert (seen[0]["still_needed"], seen[0]["promised"], seen[0]["given"]) == ("3000.00", "0.00", "0.00")
    assert seen[0]["contributions"] == [] and "Meera" not in json.dumps(seen)
    assert set(seen[0]) == {  # nothing here says that others were asked
        *("id", "worker_name", "purpose", "amount", "message", "needed_by", "open", "created_at", "still_needed"),
        *("declined", "promised", "promise_note", "given", "contributions"),
        *("kind", "repay_plan", "offered", "received", "files"),
    }
    # The worker sees both.
    assert [(h["name"], h["promised"], h["given"]) for h in mine(client, worker)[0]["households"]] == [
        ("Meera Shah", "300.00", "700.00"),
        ("Ravi Kumar", "0.00", "0.00"),
    ]


def test_nobody_else_has_a_way_in(client, homes, onboard, society_admin, agency):
    worker, ravi, meera, jobs = homes
    request = ask(client, worker, jobs[0]).json()
    part = request["households"][0]["id"]
    gift = give(client, ravi, 500).json()["contributions"][0]
    for user in (ravi, society_admin, agency()):
        assert client.get(WORKER, headers=user.headers).status_code == 403
        assert ask(client, user, jobs[0]).status_code == 403
        assert respond(client, user, gift).status_code == 403
    for user in (worker, society_admin, agency()):
        assert client.get(EMPLOYER, headers=user.headers).status_code == 403
        assert promise(client, user, 100, part).status_code == 403
        assert give(client, user, 100, part).status_code == 403
        assert void(client, user, gift).status_code == 403
    # Another household and another worker with the right numbers in their hands.
    assert error(promise(client, meera, 100, part)) == (404, "help_request_not_found")
    assert error(give(client, meera, 100, part)) == (404, "help_request_not_found")
    assert client.post(f"{EMPLOYER}/{part}/decline", headers=meera.headers).status_code == 404
    assert error(void(client, meera, gift)) == (404, "record_not_found")
    stranger = onboard("worker")
    assert mine(client, stranger) == []
    assert client.post(f"{WORKER}/{request['id']}/close", headers=stranger.headers).status_code == 404
    assert client.delete(f"{WORKER}/{request['id']}/households/{part}", headers=stranger.headers).status_code == 404
    assert error(respond(client, stranger, gift)) == (404, "record_not_found")
    assert error(ask(client, stranger, jobs[0])) == (404, "employment_not_found")
    assert client.get(WORKER).status_code == 401


# --------------------------------------------------------------------------- promises and money
def test_a_promise_and_then_the_money(client, homes):
    worker, ravi, _, jobs = homes
    ask(client, worker, *jobs)
    assert promise(client, ravi, 1500, note="From all of us").json()["promised"] == "1500.00"
    assert money_of(mine(client, worker)[0]) == ("0.00", "1500.00", "2500.00")
    assert "employer_promise_open" in alert_codes(client, ravi, "employer")
    assert "employer_assistance_waiting" not in alert_codes(client, ravi, "employer")
    assert give(client, ravi, 1000).status_code == 201
    assert money_of(mine(client, worker)[0]) == ("1000.00", "500.00", "2500.00")
    give(client, ravi, 500)
    assert money_of(mine(client, worker)[0]) == ("1500.00", "0.00", "2500.00")
    assert "employer_promise_open" not in alert_codes(client, ravi, "employer")
    codes = notification_codes(client, worker)
    assert codes.count("assistance_pledged") == 1 and codes.count("assistance_received") == 2
    assert "worker_help_to_check" in alert_codes(client, worker, "worker")
    [_, from_ravi] = mine(client, worker)[0]["households"]
    for gift in from_ravi["contributions"]:
        assert respond(client, worker, gift).json()["worker_status"] == "acknowledged"
    assert "worker_help_to_check" not in alert_codes(client, worker, "worker")


def test_money_can_be_given_without_a_promise_and_beyond_what_was_asked(client, homes):
    worker, ravi, _, jobs = homes
    ask(client, worker, jobs[0], amount=1000)
    decline(client, ravi)
    after = give(client, ravi, 1500).json()
    assert (after["given"], after["still_needed"], after["declined"]) == ("1500.00", "0.00", False)


def test_a_new_promise_takes_the_place_of_the_old_one(client, homes):
    worker, ravi, _, jobs = homes
    ask(client, worker, *jobs)
    promise(client, ravi, 1000)
    give(client, ravi, 400)
    # From now on another 2,000, whatever was promised before.
    assert promise(client, ravi, 2000).json()["promised"] == "2000.00"
    assert money_of(mine(client, worker)[0]) == ("400.00", "2000.00", "1600.00")
    give(client, ravi, 500)
    assert money_of(mine(client, worker)[0]) == ("900.00", "1500.00", "1600.00")


def test_no_household_can_promise_more_than_is_needed(client, homes):
    worker, ravi, meera, jobs = homes
    ask(client, worker, *jobs)
    promise(client, ravi, 3000)
    assert error(promise(client, meera, 1001)) == (422, "more_than_needed")
    assert promise(client, meera, 1000).status_code == 200
    # One's own promise can be made larger or smaller within the rest.
    assert error(promise(client, ravi, 3001)) == (422, "more_than_needed")
    assert promise(client, ravi, 2500).status_code == 200
    assert money_of(mine(client, worker)[0]) == ("0.00", "3500.00", "500.00")


def test_saying_no_and_taking_a_promise_back(client, homes):
    worker, ravi, _, jobs = homes
    ask(client, worker, jobs[0])
    for _ in range(2):  # a double tap tells the worker once
        assert decline(client, ravi).json()["declined"] is True
    assert notification_codes(client, worker).count("assistance_declined") == 1
    assert "employer_assistance_waiting" not in alert_codes(client, ravi, "employer")
    assert promise(client, ravi, 800).json()["declined"] is False
    assert decline(client, ravi).json()["promised"] == "0.00"
    assert "assistance_promise_withdrawn" in notification_codes(client, worker)
    assert money_of(mine(client, worker)[0]) == ("0.00", "0.00", "4000.00")


def test_money_that_did_not_arrive_does_not_count(client, homes):
    worker, ravi, _, jobs = homes
    ask(client, worker, jobs[0])
    promise(client, ravi, 1000)
    gift = give(client, ravi, 1000).json()["contributions"][0]
    disputed = respond(client, worker, gift, "disputed", "I got only 100")
    assert (disputed.status_code, disputed.json()["worker_note"]) == (200, "I got only 100")
    # The promise is open again as well.
    assert money_of(mine(client, worker)[0]) == ("0.00", "1000.00", "3000.00")
    assert "record_disputed" in notification_codes(client, ravi)
    cancelled = void(client, ravi, gift, "It was 100").json()["contributions"][0]
    assert cancelled["void_reason"] == "It was 100"
    assert "record_voided" in notification_codes(client, worker)
    assert error(void(client, ravi, gift)) == (409, "already_voided")
    assert error(respond(client, worker, gift)) == (409, "already_voided")
    give(client, ravi, 100)
    assert money_of(mine(client, worker)[0]) == ("100.00", "900.00", "3000.00")


def test_help_never_touches_the_salary(client, homes):
    worker, ravi, _, jobs = homes
    pay(client, ravi, jobs[0], 2000, month=date(2026, 12, 1))
    pages = [f"/employments/{jobs[0]}/salary", f"/employments/{jobs[0]}"]

    def seen():
        return [client.get(f"{API}{page}", headers=u.headers).json() for page in pages for u in (worker, ravi)]

    before = seen()
    ask(client, worker, jobs[0])
    promise(client, ravi, 3000)
    give(client, ravi, 3000)
    assert seen() == before


def test_the_worker_finds_the_help_in_the_money_plan(client, homes):
    worker, ravi, meera, jobs = homes
    ask(client, worker, *jobs)
    pay(client, ravi, jobs[0], 5000, month=date(2026, 12, 1), payment_date="2026-12-05")
    give(client, ravi, 700, given_on="2026-11-30")
    give(client, ravi, 300)
    lost = give(client, meera, 200).json()["contributions"][0]
    respond(client, worker, lost, "disputed", "Not received")
    twice = give(client, meera, 50).json()["contributions"][1]
    void(client, meera, twice)
    before = client.get(f"{API}/worker/money-plan?month=2026-12", headers=worker.headers).json()["income"]
    assert (before["total"], before["waiting"]) == ("0.00", "5300.00")  # nobody but the household said so
    confirm_all(client, worker, jobs[0])
    for request in mine(client, worker):
        for household in request["households"]:
            for gift in household["contributions"]:
                if gift["worker_status"] == "pending" and not gift["voided_at"]:
                    assert respond(client, worker, gift, "acknowledged").status_code == 200
    income = client.get(f"{API}/worker/money-plan?month=2026-12", headers=worker.headers).json()["income"]
    assert (income["help"], income["disputed"], income["total"]) == ("300.00", "200.00", "5300.00")
    november = client.get(f"{API}/worker/money-plan?month=2026-11", headers=worker.headers).json()["income"]
    assert (november["help"], november["total"]) == ("700.00", "700.00")


# --------------------------------------------------------------------------- closing and changing who is asked
def test_after_closing_a_household_sees_only_its_own_part(client, homes):
    worker, ravi, meera, jobs = homes
    request = ask(client, worker, *jobs, message="Hospital bill").json()
    promise(client, ravi, 1000)
    part = shared(client, ravi)[0]["id"]
    unused = shared(client, meera)[0]["id"]
    closed = client.post(f"{WORKER}/{request['id']}/close", headers=worker.headers).json()
    assert closed["open"] is False and closed["closed_at"]
    # Meera did nothing: the request is gone. Ravi keeps a record, without the worker's private message.
    assert shared(client, meera) == [] and promise(client, meera, 10, unused).status_code == 404
    [kept] = shared(client, ravi)
    assert (kept["open"], kept["message"], kept["promised"]) == (False, None, "0.00")
    assert "assistance_closed" in notification_codes(client, ravi)
    assert "assistance_closed" not in notification_codes(client, meera)
    assert error(promise(client, ravi, 10)) == (409, "help_request_closed")
    assert error(client.post(f"{EMPLOYER}/{part}/decline", headers=ravi.headers)) == (409, "help_request_closed")
    # The money was handed over just before: it can still be written down.
    assert give(client, ravi, 1000).json()["given"] == "1000.00"
    assert error(client.post(f"{WORKER}/{request['id']}/close", headers=worker.headers)) == (409, "help_request_closed")


def test_the_worker_chooses_who_is_asked_at_any_time(client, homes):
    worker, ravi, meera, jobs = homes
    request = ask(client, worker, jobs[0]).json()
    url = f"{WORKER}/{request['id']}/households"
    for _ in range(2):  # a double tap asks once
        both = client.post(url, json={"employment_id": jobs[1]}, headers=worker.headers).json()
    assert len(both["households"]) == 2
    assert notification_codes(client, meera).count("assistance_asked") == 1
    promise(client, ravi, 500)
    part = shared(client, ravi)[0]["id"]
    removed = client.delete(f"{url}/{part}", headers=worker.headers).json()
    assert {h["name"]: h["removed"] for h in removed["households"]} == {"Meera Shah": False, "Ravi Kumar": True}
    assert removed["promised"] == "0.00"
    assert "assistance_closed" in notification_codes(client, ravi)
    assert shared(client, ravi)[0]["open"] is False
    # Asked again: the same household, not a second entry.
    again = client.post(url, json={"employment_id": jobs[0]}, headers=worker.headers).json()
    assert [h["removed"] for h in again["households"]] == [False, False]
    assert shared(client, ravi)[0]["open"] is True


def test_a_former_household_sees_open_requests_no_more(client, homes):
    worker, ravi, meera, jobs = homes
    request = ask(client, worker, *jobs).json()
    promise(client, ravi, 900)
    end = {"end_date": TODAY.isoformat()}
    for job in jobs:
        assert client.post(f"{API}/employments/{job}/end", json=end, headers=worker.headers).status_code == 200
    assert shared(client, meera) == []
    assert (shared(client, ravi)[0]["open"], shared(client, ravi)[0]["message"]) == (False, None)
    assert [h["removed"] for h in mine(client, worker)[0]["households"]] == [True, True]
    assert money_of(mine(client, worker)[0]) == ("0.00", "0.00", "4000.00")
    url = f"{WORKER}/{request['id']}/households"
    refused = client.post(url, json={"employment_id": jobs[0]}, headers=worker.headers)
    assert error(refused) == (404, "employment_not_found")
    assert error(ask(client, worker, jobs[0])) == (404, "employment_not_found")


# --------------------------------------------------------------------------- forms
def test_a_double_tap_sends_one_request_and_writes_money_once(client, homes, db):
    worker, ravi, _, jobs = homes
    reference = ref()
    first, second = (ask(client, worker, jobs[0], client_reference=reference).json() for _ in range(2))
    assert first["id"] == second["id"]
    reference = ref()
    for _ in range(2):
        assert give(client, ravi, 500, client_reference=reference).json()["given"] == "500.00"
    assert db.scalar(select(func.count()).select_from(AssistanceRequest)) == 1
    assert db.scalar(select(func.count()).select_from(AssistanceContribution)) == 1
    assert notification_codes(client, ravi).count("assistance_asked") == 1
    assert notification_codes(client, worker).count("assistance_received") == 1


@pytest.mark.parametrize(
    "wrong",
    [
        {"amount": 0},
        {"amount": "10.555"},
        {"purpose": "party"},
        {"employment_ids": []},
        {"message": "x" * 501},
        {"client_reference": None},
        {"worker_id": ref()},
    ],
)
def test_wrong_requests_are_refused(client, homes, wrong):
    worker, _, _, jobs = homes
    assert ask(client, worker, jobs[0], **wrong).status_code == 422


def test_dates_and_the_number_of_open_requests(client, homes):
    worker, ravi, _, jobs = homes
    assert error(ask(client, worker, jobs[0], needed_by="2026-12-14")) == (422, "day_is_over")
    first = ask(client, worker, jobs[0], needed_by="2026-12-15").json()
    assert error(give(client, ravi, 10, given_on="2026-12-17")) == (422, "future_date")
    assert error(give(client, ravi, 10, given_on="2023-12-17")) == (422, "older_than_two_years")
    ask(client, worker, jobs[0])
    ask(client, worker, jobs[0])
    assert error(ask(client, worker, jobs[0])) == (409, "too_many_help_requests")
    client.post(f"{WORKER}/{first['id']}/close", headers=worker.headers)
    assert ask(client, worker, jobs[0]).status_code == 201


def test_whatsapp_message_follows_the_switch_for_help(client, homes, db, change_login, whatsapp):
    worker, ravi, meera, jobs = homes
    whatsapp()
    for employer, on in [(ravi, True), (meera, False)]:
        change_login(employer, phone=new_phone())
        client.get(f"{API}/me", headers=employer.headers)
        assert want(client, employer, help=on).status_code == 200
    ask(client, worker, *jobs)
    [message] = deliveries(db)
    assert (message.user_id, message.template) == (ravi.id, template_name("assistance_asked"))
    text = render("assistance_asked", db.get(Notification, message.notification_id).params, "en")
    # Neither the amount nor what it is about: somebody else may see the phone.
    assert text == "BenefitShare: Lakshmi Devi sent you a request. Open the app to read it."


# --------------------------------------------------------------------------- PostgreSQL
@requires_postgres
def test_two_households_promise_the_same_money_at_once(client, homes):
    worker, ravi, meera, jobs = homes
    ask(client, worker, *jobs)
    both = [(user, shared(client, user)[0]["id"]) for user in (ravi, meera)]
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda pair: promise(client, pair[0], 4000, pair[1]).status_code, both))
    assert sorted(codes) == [200, 422]
    assert money_of(mine(client, worker)[0]) == ("0.00", "4000.00", "0.00")


@requires_postgres
@pytest.mark.parametrize(
    "statement",
    [
        "update assistance_contributions set amount = 1",
        "update assistance_contributions set given_on = given_on - 1",
        "update assistance_contributions set pledge_id = null",
        "update assistance_pledges set amount = 1",
    ],
)
def test_the_database_refuses_to_rewrite_money(client, homes, db, statement):
    worker, ravi, _, jobs = homes
    ask(client, worker, jobs[0])
    promise(client, ravi, 1000)
    give(client, ravi, 500)
    with pytest.raises(DBAPIError):
        db.execute(text(statement))
    db.rollback()
