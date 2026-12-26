"""Staffing agencies: worker lists, placements, replacements, consent and privacy."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.dates import add_months, business_today
from app.models import AuditLog, OrganisationWorker, Placement
from tests.conftest import household_code, month_param, new_phone, notification_codes, requires_postgres, this_month

API = "/api/v1"


def invite(client, agency, phone, name="Lakshmi"):
    return client.post(f"{API}/agency/workers", json={"name": name, "phone": phone}, headers=agency.headers)


def on_list(client, agency, worker) -> str:
    """Invite a worker and let them accept. Returns the list entry id."""
    entry = invite(client, agency, worker.phone).json()["id"]
    accepted = client.post(f"{API}/worker/organisations/{entry}/accept", headers=worker.headers)
    assert accepted.status_code == 200, accepted.text
    return entry


def propose(client, agency, entry, employer, **extra):
    body = {
        "roster_id": entry,
        "household_code": household_code(client, employer),
        "work_description": "Cooking",
        "work_schedule": "Mornings",
        **extra,
    }
    return client.post(f"{API}/agency/placements", json=body, headers=agency.headers)


def accept(client, worker, placement_id):
    return client.post(f"{API}/worker/placements/{placement_id}/accept", headers=worker.headers)


def approve(client, employer, salary=None):
    request = client.get(f"{API}/employer/connection-requests?status=pending", headers=employer.headers).json()[0]
    body = {"work_description": "Cooking", "start_date": this_month().isoformat(), "confirm_details": True}
    if salary:
        body["monthly_salary"] = salary
    done = client.post(
        f"{API}/employer/connection-requests/{request['id']}/approve", json=body, headers=employer.headers
    )
    assert done.status_code == 200, done.text
    return done.json()["id"]


def agency_placement(client, agency, placement_id):
    items = client.get(f"{API}/agency/placements", headers=agency.headers).json()
    return next(p for p in items if p["id"] == placement_id)


@pytest.fixture
def placed(client, agency, onboard):
    """An agency whose worker is working in a household. (agency, worker, employer, placement, employment)"""
    office, worker = agency(), onboard("worker", full_name="Lakshmi Devi")
    employer = onboard("employer", full_name="Ravi Kumar")
    entry = on_list(client, office, worker)
    placement = propose(client, office, entry, employer).json()["id"]
    accept(client, worker, placement)
    employment = approve(client, employer, salary="6000")
    return office, worker, employer, placement, employment


# --------------------------------------------------------------------------- the worker list
def test_worker_joins_the_list_only_by_accepting(client, agency, onboard):
    office, worker = agency(), onboard("worker", full_name="Lakshmi Devi", general_location="Madhapur")
    entry = invite(client, office, worker.phone, name="Laxmi")
    assert entry.status_code == 201
    # The agency sees only what it typed, whether or not the number has an account.
    assert (entry.json()["name"], entry.json()["status"], entry.json()["general_location"]) == (
        "Laxmi",
        "invited",
        None,
    )
    assert "organisation_invited" in notification_codes(client, worker)
    alerts = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()["alerts"]
    assert alerts[0]["code"] == "worker_list_invitation"
    assert alerts[0]["params"] == {"organisation": "Helping Hands Staffing"}

    client.post(f"{API}/worker/organisations/{entry.json()['id']}/accept", headers=worker.headers)
    listed = client.get(f"{API}/agency/workers", headers=office.headers).json()[0]
    assert (listed["name"], listed["status"], listed["general_location"]) == ("Lakshmi Devi", "active", "Madhapur")
    assert "list_accepted" in notification_codes(client, office)


def test_answer_does_not_reveal_whether_a_number_has_an_account(client, agency, onboard):
    office, worker = agency(), onboard("worker")
    known, unknown = invite(client, office, worker.phone).json(), invite(client, office, new_phone()).json()
    for field in known:
        if field not in ("id", "phone", "invited_at"):
            assert known[field] == unknown[field], field


def test_invitation_waits_for_a_worker_who_is_not_registered_yet(client, agency, make_user, db):
    office, phone = agency(), new_phone()
    invite(client, office, phone)
    assert db.query(OrganisationWorker).one().worker_id is None
    worker = make_user(phone=phone)
    client.post(
        f"{API}/onboarding",
        json={"account_type": "worker", "full_name": "New Worker", "preferred_language": "en"},
        headers=worker.headers,
    )
    waiting = client.get(f"{API}/worker/organisations", headers=worker.headers).json()
    assert [(o["organisation_name"], o["status"]) for o in waiting] == [("Helping Hands Staffing", "invited")]
    # One person, one account: the agency's invitation did not create a second one.
    assert db.execute(text("select count(*) from worker_profiles")).scalar_one() == 1


def test_only_mobile_numbers_can_be_invited_and_only_once(client, agency):
    office, phone = agency(), new_phone()
    assert invite(client, office, "040 1234 5678").status_code == 422
    assert invite(client, office, phone).status_code == 201
    again = invite(client, office, phone)
    assert (again.status_code, again.json()["error"]["code"]) == (409, "already_on_list")


def test_declined_and_ended_entries_are_kept_and_can_be_invited_again(client, agency, onboard):
    office, worker = agency(), onboard("worker")
    first = invite(client, office, worker.phone).json()["id"]
    client.post(f"{API}/worker/organisations/{first}/decline", headers=worker.headers)
    again = client.post(f"{API}/worker/organisations/{first}/accept", headers=worker.headers)
    assert again.json()["error"]["code"] == "already_answered"
    second = on_list(client, office, worker)
    client.post(f"{API}/worker/organisations/{second}/leave", json={"reason": "Moving away"}, headers=worker.headers)
    entries = client.get(f"{API}/agency/workers", headers=office.headers).json()
    assert [(e["status"], e["ended_by"]) for e in entries] == [("ended", "worker"), ("declined", None)]


def test_agencies_cannot_touch_each_others_lists(client, agency, onboard):
    first, second, worker = agency(), agency(organisation_name="Other Agency"), onboard("worker")
    entry = on_list(client, first, worker)
    assert client.get(f"{API}/agency/workers", headers=second.headers).json() == []
    refused = client.post(f"{API}/agency/workers/{entry}/end", json={}, headers=second.headers)
    assert refused.status_code == 404
    employer = onboard("employer")
    assert propose(client, second, entry, employer).status_code == 404
    stranger = onboard("worker")
    assert (
        client.post(f"{API}/worker/organisations/{entry}/leave", json={}, headers=stranger.headers).status_code == 404
    )


# --------------------------------------------------------------------------- placements
def test_placement_needs_worker_and_household(client, agency, onboard):
    office, worker = agency(), onboard("worker", full_name="Lakshmi Devi")
    employer = onboard("employer", full_name="Ravi Kumar")
    entry = on_list(client, office, worker)
    proposed = propose(client, office, entry, employer, start_date=this_month().isoformat())
    assert proposed.status_code == 201, proposed.text
    placement = proposed.json()["id"]
    assert proposed.json()["household"]["employer_name"] == "Ravi Kumar"

    # The household hears nothing before the worker said yes.
    assert client.get(f"{API}/employer/connection-requests", headers=employer.headers).json() == []
    assert client.get(f"{API}/employer/placements", headers=employer.headers).json() == []
    alert = client.get(f"{API}/worker/dashboard", headers=worker.headers).json()["alerts"][0]
    assert (alert["code"], alert["params"]) == ("worker_placement_offer", {"household": "Ravi Kumar"})

    assert accept(client, worker, placement).json()["status"] == "accepted"
    request = client.get(f"{API}/employer/connection-requests", headers=employer.headers).json()[0]
    assert request["suggested"] == {
        "agency_name": "Helping Hands Staffing",
        "work_description": "Cooking",
        "work_schedule": "Mornings",
        "start_date": this_month().isoformat(),
    }
    employment = approve(client, employer)
    active = agency_placement(client, office, placement)
    assert (active["status"], active["employment_id"]) == ("active", None)
    mine = client.get(f"{API}/worker/placements", headers=worker.headers).json()[0]
    assert (mine["status"], mine["employment_id"]) == ("active", employment)


def test_worker_must_be_on_the_list_and_can_say_no(client, agency, onboard):
    office, worker, employer = agency(), onboard("worker"), onboard("employer")
    invited = invite(client, office, worker.phone).json()["id"]
    early = propose(client, office, invited, employer)
    assert (early.status_code, early.json()["error"]["code"]) == (409, "worker_not_on_list")
    client.post(f"{API}/worker/organisations/{invited}/accept", headers=worker.headers)
    placement = propose(client, office, invited, employer).json()["id"]
    assert propose(client, office, invited, employer).json()["error"]["code"] == "placement_exists"
    declined = client.post(
        f"{API}/worker/placements/{placement}/decline", json={"reason": "Too far"}, headers=worker.headers
    )
    assert (declined.json()["status"], declined.json()["close_reason"]) == ("declined", "Too far")
    assert accept(client, worker, placement).json()["error"]["code"] == "placement_changed"
    assert client.get(f"{API}/employer/connection-requests", headers=employer.headers).json() == []


def test_household_says_no(client, agency, onboard):
    office, worker, employer = agency(), onboard("worker"), onboard("employer")
    placement = propose(client, office, on_list(client, office, worker), employer).json()["id"]
    accept(client, worker, placement)
    request = client.get(f"{API}/employer/connection-requests", headers=employer.headers).json()[0]["id"]
    client.post(f"{API}/employer/connection-requests/{request}/reject", json={}, headers=employer.headers)
    assert agency_placement(client, office, placement)["status"] == "declined"
    assert "placement_household_declined" in notification_codes(client, office)


@requires_postgres
def test_database_refuses_a_placement_without_consent(client, agency, onboard, db):
    office, worker, employer = agency(), onboard("worker"), onboard("employer")
    placement = propose(client, office, on_list(client, office, worker), employer).json()["id"]
    row = db.get(Placement, uuid.UUID(placement))
    row.status = "active"
    with pytest.raises(IntegrityError):
        db.commit()


def test_leave_and_return(client, placed):
    office, _, _, placement, _ = placed
    leave = client.post(
        f"{API}/agency/placements/{placement}/leave",
        json={"leave_from": "2026-12-24", "leave_until": "2026-12-28"},
        headers=office.headers,
    )
    assert (leave.json()["status"], leave.json()["leave_until"]) == ("on_leave", "2026-12-28")
    stats = client.get(f"{API}/agency/dashboard", headers=office.headers).json()["stats"]
    assert (stats["placed"], stats["on_leave"], stats["workers_on_list"]) == (0, 1, 1)
    back = client.post(f"{API}/agency/placements/{placement}/back", headers=office.headers).json()
    assert (back["status"], back["leave_from"]) == ("active", None)


def test_agency_ending_a_placement_does_not_end_the_work(client, placed):
    office, worker, employer, placement, employment = placed
    ended = client.post(
        f"{API}/agency/placements/{placement}/end", json={"reason": "Contract over"}, headers=office.headers
    )
    assert ended.json()["status"] == "ended"
    assert client.get(f"{API}/employments/{employment}", headers=worker.headers).json()["status"] == "active"
    assert "placement_ended_by_agency" in notification_codes(client, worker)
    assert "placement_ended_by_agency" in notification_codes(client, employer)


def test_ending_the_work_ends_the_placement(client, placed):
    office, worker, _, placement, employment = placed
    client.post(
        f"{API}/employments/{employment}/end", json={"end_date": this_month().isoformat()}, headers=worker.headers
    )
    assert agency_placement(client, office, placement)["status"] == "ended"


def test_worker_leaving_the_agency_keeps_the_household(client, placed):
    office, worker, _, placement, employment = placed
    entry = client.get(f"{API}/worker/organisations", headers=worker.headers).json()[0]["id"]
    client.post(f"{API}/worker/organisations/{entry}/leave", json={}, headers=worker.headers)
    assert agency_placement(client, office, placement)["status"] == "ended"
    assert client.get(f"{API}/employments/{employment}", headers=worker.headers).json()["status"] == "active"


# --------------------------------------------------------------------------- replacements
def test_replacement_from_request_to_new_worker(client, placed, onboard):
    office, worker, employer, placement, _ = placed
    asked = client.post(
        f"{API}/employer/placements/{placement}/replacement",
        json={"reason": "She is away for a month"},
        headers=employer.headers,
    )
    assert asked.status_code == 201, asked.text
    twice = client.post(
        f"{API}/employer/placements/{placement}/replacement", json={"reason": "Again"}, headers=employer.headers
    )
    assert twice.json()["error"]["code"] == "replacement_open"
    home = client.get(f"{API}/agency/dashboard", headers=office.headers).json()
    assert home["alerts"][0]["code"] == "agency_replacements"
    assert home["households"][0]["placements"][0]["open_replacement"] is True

    request = client.get(f"{API}/agency/replacement-requests", headers=office.headers).json()[0]
    assert (request["worker_name"], request["reason"]) == ("Lakshmi Devi", "She is away for a month")
    second = onboard("worker", full_name="Sunita")
    other_home = onboard("employer")
    entry = on_list(client, office, second)
    wrong = propose(client, office, entry, other_home, replacement_request_id=request["id"])
    assert wrong.json()["error"]["code"] == "different_household"
    new = propose(client, office, entry, employer, replacement_request_id=request["id"]).json()["id"]
    accept(client, second, new)
    approve(client, employer)
    assert agency_placement(client, office, placement)["status"] == "replaced"
    assert agency_placement(client, office, new)["status"] == "active"
    assert client.get(f"{API}/agency/replacement-requests", headers=office.headers).json() == []
    assert "placement_replaced" in notification_codes(client, worker)


def test_replacement_can_be_cancelled_or_refused(client, placed):
    office, _, employer, placement, _ = placed
    path = f"{API}/employer/placements/{placement}/replacement"
    client.post(path, json={"reason": "Please send someone"}, headers=employer.headers)
    assert client.post(f"{path}/cancel", headers=employer.headers).status_code == 204
    client.post(path, json={"reason": "Please send someone"}, headers=employer.headers)
    request = client.get(f"{API}/agency/replacement-requests", headers=office.headers).json()[0]["id"]
    refused = client.post(
        f"{API}/agency/replacement-requests/{request}/refuse", json={"reason": "Nobody free"}, headers=office.headers
    )
    assert refused.json()["status"] == "closed"
    assert "replacement_refused" in notification_codes(client, employer)


# --------------------------------------------------------------------------- privacy and history
def test_agency_never_sees_salary_or_other_households(client, placed, onboard, connect):
    office, worker, employer, _, employment = placed
    connect(worker, onboard("employer", full_name="Secret Household"), salary="9999")
    client.patch(f"{API}/employer/profile", json={"household_address": "Flat 402"}, headers=employer.headers)
    for path in ("dashboard", "workers", "placements", "history", "replacement-requests", "profile"):
        body = client.get(f"{API}/agency/{path}", headers=office.headers).text
        for private in ("6000.00", "9999.00", "Secret Household", "Flat 402", "salary"):
            assert private not in body, f"{private} in {path}"
    month = month_param(this_month())
    for path in (
        f"employments/{employment}",
        f"employments/{employment}/salary",
        f"employments/{employment}/statement?month={month}",
        "worker/earnings",
        "employer/salary-overview",
    ):
        assert client.get(f"{API}/{path}", headers=office.headers).status_code == 403, path


def test_history_lists_what_happened(client, placed, db):
    office, *_ = placed
    history = client.get(f"{API}/agency/history", headers=office.headers).json()
    assert [entry["action"] for entry in reversed(history)] == [
        "application_approved",
        "worker_invited",
        "worker_accepted",
        "placement_proposed",
        "placement_accepted",
        "placement_active",
    ]
    assert history[0]["details"] == {"worker": "Lakshmi Devi", "household": "Ravi Kumar"}


@requires_postgres
@pytest.mark.parametrize("change", ["update audit_logs set action = 'nothing'", "delete from audit_logs"])
def test_history_cannot_be_rewritten(placed, db, change):
    assert db.query(AuditLog).count() > 0
    with pytest.raises(Exception, match="append-only"):
        db.execute(text(change))


def test_profile_update(client, agency):
    office = agency()
    changed = client.patch(
        f"{API}/agency/profile",
        json={"service_areas": ["Kondapur", "kondapur ", "Miyapur"], "gst_number": None, "city": "Secunderabad"},
        headers=office.headers,
    )
    assert changed.status_code == 200, changed.text
    body = changed.json()
    assert (body["service_areas"], body["gst_number"], body["city"]) == (["Kondapur", "Miyapur"], None, "Secunderabad")
    assert body["company_name"] == "Helping Hands Staffing"


# --------------------------------------------------------------------------- limits
def test_household_codes_cannot_be_guessed_by_trying_many(client, onboard):
    worker = onboard("worker")
    path = f"{API}/worker/households/preview"
    tries = [client.post(path, json={"code": f"AAAAAA{n:02d}"}, headers=worker.headers) for n in range(21)]
    assert [r.status_code for r in tries] == [404] * 20 + [429]
    assert tries[-1].json()["error"]["code"] == "rate_limited"
    # Another worker is not affected.
    assert client.post(path, json={"code": "AAAAAAAA"}, headers=onboard("worker").headers).status_code == 404


# --------------------------------------------------------------------------- leave and the stand-in, plan and monthly count
def go_on_leave(client, office, placement, first, last, **extra):
    body = {"leave_from": first.isoformat(), "leave_until": last.isoformat(), **extra}
    return client.post(f"{API}/agency/placements/{placement}/leave", json=body, headers=office.headers)


def test_leave_and_its_stand_in_are_one_workflow(client, placed, onboard):
    office, worker, employer, placement, _ = placed
    first, last = business_today() - timedelta(days=1), business_today() + timedelta(days=5)
    leave = go_on_leave(client, office, placement, first, last, find_stand_in=True, note="Family visit").json()
    assert (leave["status"], leave["open_replacement"]) == ("on_leave", True)
    assert "placement_on_leave" in notification_codes(client, employer)
    assert "placement_leave_noted" in notification_codes(client, worker)
    [request] = client.get(f"{API}/agency/replacement-requests", headers=office.headers).json()
    assert (request["stand_in"], request["requested_by"], request["needed_until"]) == (True, "agency", last.isoformat())

    entry = client.get(f"{API}/agency/workers", headers=office.headers).json()[0]["id"]
    same = {"roster_id": entry, "work_description": "Cooking", "replacement_request_id": request["id"]}
    refused = client.post(f"{API}/agency/placements", json=same, headers=office.headers)
    assert refused.json()["error"]["code"] == "same_worker"
    second = onboard("worker", full_name="Sunita Yadav")
    # The household is known from the request, so nobody types its code again.
    body = {**same, "roster_id": on_list(client, office, second), "work_days": [1, 2, 3, 4, 5, 6, 7]}
    new = client.post(f"{API}/agency/placements", json=body, headers=office.headers).json()
    assert (new["stand_in"], new["stand_in_until"], new["stands_in_for"]) == (True, last.isoformat(), "Lakshmi Devi")
    accept(client, second, new["id"])
    approve(client, employer)
    # The first worker keeps the place, and comes back to it.
    assert agency_placement(client, office, placement)["status"] == "on_leave"
    assert client.get(f"{API}/agency/dashboard", headers=office.headers).json()["stats"]["open_replacements"] == 0
    done = client.get(f"{API}/agency/replacement-requests?closed=true", headers=office.headers).json()
    assert done[0]["filled_by"] == "Sunita Yadav"
    back = client.post(f"{API}/agency/placements/{placement}/back", headers=office.headers).json()
    assert back["status"] == "active" and agency_placement(client, office, new["id"])["status"] == "ended"
    assert "placement_back" in notification_codes(client, employer)


def test_a_leave_that_is_over_is_shown_to_the_agency(client, placed):
    office, _, _, placement, _ = placed
    today = business_today()
    go_on_leave(client, office, placement, today - timedelta(days=5), today - timedelta(days=2))
    codes = {alert["code"]: alert for alert in dashboard_of(client, office)["alerts"]}
    assert codes["agency_leave_over"]["params"]["worker"] == "Lakshmi Devi"


def dashboard_of(client, office):
    return client.get(f"{API}/agency/dashboard", headers=office.headers).json()


def test_working_today_follows_the_plan_of_the_agency(client, placed):
    office, _, _, placement, _ = placed

    def today():
        return [p["state"] for p in client.get(f"{API}/agency/working-today", headers=office.headers).json()]

    assert today() == ["days_unknown"]
    assert "agency_days_missing" in [a["code"] for a in dashboard_of(client, office)["alerts"]]
    weekday = business_today().isoweekday()
    path = f"{API}/agency/placements/{placement}/days"
    assert client.put(path, json={"work_days": [weekday]}, headers=office.headers).json()["work_days"] == [weekday]
    assert today() == ["planned"] and dashboard_of(client, office)["stats"]["working_today"] == 1
    client.put(path, json={"work_days": [weekday % 7 + 1]}, headers=office.headers)
    assert today() == ["day_off"]
    go_on_leave(client, office, placement, business_today(), business_today())
    assert today() == ["on_leave"] and dashboard_of(client, office)["stats"]["working_today"] == 0


def test_the_monthly_count_for_the_bill(client, placed, onboard):
    office, worker, employer, placement, _ = placed
    month = month_param(this_month())
    # The same worker in a second home is one worker who was placed.
    entry = client.get(f"{API}/agency/workers", headers=office.headers).json()[0]["id"]
    second_home = onboard("employer", full_name="Meera Shah")
    accept(client, worker, propose(client, office, entry, second_home).json()["id"])
    approve(client, second_home)
    report = client.get(f"{API}/agency/reports/monthly?month={month}", headers=office.headers).json()
    assert (report["workers"], report["households"], len(report["placements"])) == (1, 2, 2)
    assert dashboard_of(client, office)["stats"]["placed_this_month"] == 1
    before = month_param(add_months(this_month(), -1))
    assert client.get(f"{API}/agency/reports/monthly?month={before}", headers=office.headers).json()["workers"] == 0
    file = client.get(f"{API}/agency/reports/monthly.csv?month={month}", headers=office.headers)
    assert file.status_code == 200 and "no wages" in file.text and "6000" not in file.text
