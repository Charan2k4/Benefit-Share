"""M8 - volunteers who help with papers: approval, matching, privacy, status."""

import json
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest

from app import cli
from app.services.places import same_area, same_city
from tests.conftest import new_phone, notification_codes, requires_postgres
from tests.test_attendance import alert_codes

API = "/api/v1"
VOLUNTEER, HELP = f"{API}/volunteer", f"{API}/worker/paper-help"
DETAILS = {
    "city": "Hyderabad",
    "areas": ["Madhapur"],
    "skills": ["bank", "letters"],
    "times": ["weekday_morning", "weekend_morning"],
    "about": "I worked in a bank",
}


@pytest.fixture
def helper(client, onboard):
    """A volunteer the BenefitShare team has approved."""

    def factory(role="employer", *, user=None, name="Anita Rao", **details):
        user = user or onboard(role, full_name=name)
        body = {**DETAILS, "contact_phone": new_phone(), **details}
        response = client.put(VOLUNTEER, json=body, headers=user.headers)
        assert response.status_code == 200, response.text
        assert cli.main(["approve-volunteer", "--id", str(user.id), "--identity-checked"]) == 0
        return user

    return factory


@pytest.fixture
def worker(onboard):
    return onboard("worker", full_name="Lakshmi Devi", general_location="Madhapur, Hyderabad")


def error(response):
    return response.status_code, response.json()["error"]["code"]


def ask(client, worker, kind="bank", **extra):
    body = {"kind": kind, "city": "Hyderabad", "area": "Madhapur", **extra}
    return client.post(HELP, json=body, headers=worker.headers)


def home(client, user):
    response = client.get(VOLUNTEER, headers=user.headers)
    assert response.status_code == 200, response.text
    return response.json()


def requests_of(client, worker):
    return client.get(HELP, headers=worker.headers).json()["requests"]


def offer(client, user, request=None, message=None):
    request = request or home(client, user)["open_requests"][0]["id"]
    return client.post(f"{VOLUNTEER}/requests/{request}/offer", json={"message": message}, headers=user.headers)


def answer(client, worker, offer_id, what, reason=None):
    body = {"reason": reason} if what == "end" else None
    return client.post(f"{HELP}/offers/{offer_id}/{what}", json=body, headers=worker.headers)


def matched(client, worker, volunteer):
    """A request with an accepted volunteer. Returns (request id, offer id)."""
    request = ask(client, worker).json()["requests"][0]["id"]
    offer(client, volunteer, request)
    offer_id = requests_of(client, worker)[0]["offers"][0]["id"]
    assert answer(client, worker, offer_id, "accept").status_code == 200
    return request, offer_id


# --------------------------------------------------------------------------- becoming a volunteer
def test_nobody_sees_requests_before_the_team_has_approved(client, onboard, worker, capsys):
    request = ask(client, worker).json()["requests"][0]["id"]
    person = onboard("employer", full_name="Anita Rao")
    assert home(client, person) == {"profile": None, "open_requests": [], "matches": []}
    assert error(offer(client, person, request)) == (409, "volunteer_not_active")
    body = {**DETAILS, "contact_phone": "98765 43210"}
    saved = client.put(VOLUNTEER, json=body, headers=person.headers).json()
    assert saved["profile"]["status"] == "pending" and saved["profile"]["contact_phone"] == "+919876543210"
    assert saved["open_requests"] == []
    assert error(offer(client, person, request)) == (409, "volunteer_not_active")
    pause = client.post(f"{VOLUNTEER}/pause", json={"paused": False}, headers=person.headers)
    assert error(pause) == (409, "volunteer_not_active")

    assert cli.main(["list-volunteers"]) == 0
    listing = capsys.readouterr().out
    assert "Anita Rao" in listing and "+919876543210" in listing and "pending" in listing
    assert cli.main(["approve-volunteer", "--id", str(person.id)]) == 2
    assert "check who they are" in capsys.readouterr().err
    assert cli.main(["approve-volunteer", "--id", str(person.id), "--identity-checked"]) == 0
    assert "volunteer_approved" in notification_codes(client, person)
    assert [r["id"] for r in home(client, person)["open_requests"]] == [request]
    assert cli.main(["approve-volunteer", "--id", str(person.id), "--identity-checked"]) == 2


def test_a_rejected_person_can_ask_again_a_stopped_one_cannot(client, onboard, worker, helper):
    person = onboard("employer")
    body = {**DETAILS, "contact_phone": new_phone()}
    client.put(VOLUNTEER, json=body, headers=person.headers)
    assert cli.main(["reject-volunteer", "--id", str(person.id), "--reason", "We could not reach you"]) == 0
    profile = home(client, person)["profile"]
    assert (profile["status"], profile["decision_reason"]) == ("rejected", "We could not reach you")
    again = client.put(VOLUNTEER, json=body, headers=person.headers).json()["profile"]
    assert (again["status"], again["decision_reason"]) == ("pending", None)

    helper(user=person)
    matched(client, worker, person)
    assert cli.main(["stop-volunteer", "--id", str(person.id), "--reason", "Asked for money"]) == 0
    stopped = home(client, person)
    assert stopped["profile"]["status"] == "stopped" and stopped["open_requests"] == []
    assert stopped["matches"][0]["status"] == "withdrawn" and stopped["matches"][0]["worker"] is None
    # The worker learns it and is looking for somebody else.
    assert requests_of(client, worker)[0]["status"] == "open" and requests_of(client, worker)[0]["offers"] == []
    assert "volunteer_left" in notification_codes(client, worker)
    assert client.put(VOLUNTEER, json=body, headers=person.headers).json()["profile"]["status"] == "stopped"
    assert cli.main(["approve-volunteer", "--id", str(person.id), "--identity-checked"]) == 2


def test_people_of_every_role_can_volunteer(client, helper, onboard, agency, society_admin, worker):
    other_worker = onboard("worker", full_name="Sunita")
    people = [helper(), helper(user=other_worker), helper(user=society_admin), helper(user=agency())]
    ask(client, worker)
    for person in people:
        assert len(home(client, person)["open_requests"]) == 1
        note = client.get(f"{API}/notifications", headers=person.headers).json()["items"][0]
        assert note["code"] == "paper_help_wanted" and note["link"].endswith("/volunteer")
    links = {client.get(f"{API}/notifications", headers=p.headers).json()["items"][0]["link"] for p in people}
    assert links == {"/employer/volunteer", "/worker/volunteer", "/society/volunteer", "/agency/volunteer"}


@pytest.mark.parametrize(
    "wrong",
    [
        {"contact_phone": "12"},
        {"contact_phone": None},
        {"city": "x"},
        {"skills": []},
        {"skills": ["cooking"]},
        {"times": []},
        {"times": ["midnight"]},
        {"about": "x" * 301},
        {"status": "active"},
    ],
)
def test_wrong_volunteer_details_are_refused(client, onboard, wrong):
    person = onboard("employer")
    body = {**DETAILS, "contact_phone": new_phone(), **wrong}
    assert client.put(VOLUNTEER, json=body, headers=person.headers).status_code == 422


# --------------------------------------------------------------------------- matching
def test_matching_by_kind_city_and_time(client, helper, worker):
    fits = {
        "near": helper(),
        "far": helper(areas=["Kukatpally"]),
        "whole city": helper(areas=[]),
        "other spelling": helper(city="  hyderabad "),
    }
    no_fit = {
        "kind": helper(skills=["ration_card"]),
        "city": helper(city="Pune"),
        "time": helper(times=["weekend_evening"]),
    }
    ask(client, worker, times=["weekday_morning", "weekday_evening"])
    for name, person in fits.items():
        assert len(home(client, person)["open_requests"]) == 1, name
        assert "paper_help_wanted" in notification_codes(client, person), name
    for name, person in no_fit.items():
        assert home(client, person)["open_requests"] == [], name
        assert "paper_help_wanted" not in notification_codes(client, person), name
        request = requests_of(client, worker)[0]["id"]
        assert error(offer(client, person, request)) == (404, "help_request_not_found"), name
    # Without a wish for a time, everybody's time fits.
    ask(client, worker, "letters")
    late = helper(times=["weekend_evening"])
    assert [r["kind"] for r in home(client, late)["open_requests"]] == ["letters"]


def test_requests_in_the_volunteers_area_come_first(client, helper, onboard, worker):
    ask(client, worker, area="Madhapur, near the metro")
    ask(client, onboard("worker"), area="Uppal")
    seen = home(client, helper())["open_requests"]
    assert [(r["area"], r["near"]) for r in seen] == [("Madhapur, near the metro", True), ("Uppal", False)]


def test_nobody_helps_themselves(client, helper, worker):
    helper(user=worker)
    request = ask(client, worker).json()["requests"][0]["id"]
    assert home(client, worker)["open_requests"] == []
    assert error(offer(client, worker, request)) == (404, "help_request_not_found")


def test_a_pause(client, helper, worker):
    person = helper()
    paused = client.post(f"{VOLUNTEER}/pause", json={"paused": True}, headers=person.headers).json()
    request = ask(client, worker).json()["requests"][0]["id"]
    assert paused["profile"]["status"] == "paused" and home(client, person)["open_requests"] == []
    assert "paper_help_wanted" not in notification_codes(client, person)
    assert error(offer(client, person, request)) == (409, "volunteer_not_active")
    back = client.post(f"{VOLUNTEER}/pause", json={"paused": False}, headers=person.headers).json()
    assert back["profile"]["status"] == "active" and len(back["open_requests"]) == 1


@pytest.mark.parametrize(
    ("one", "other", "same"),
    [
        ("Hyderabad", " hyderabad.", True),
        ("Bangalore", "Bengaluru", True),
        ("New Delhi", "दिल्ली", True),
        # The third letter can be typed as one sign or as two.
        ("Gurgaon", "\u0917\u0941\u095c\u0917\u093e\u0901\u0935", True),
        ("Gurgaon", "\u0917\u0941\u0921\u093c\u0917\u093e\u0901\u0935", True),
        ("Pune", "Mumbai", False),
        ("", "", False),
        (None, "Pune", False),
    ],
)
def test_names_of_cities(one, other, same):
    assert same_city(one, other) is same and same_city(other, one) is same


@pytest.mark.parametrize(
    ("one", "other", "same"),
    [
        ("Madhapur", "near madhapur", True),
        ("Banjara Hills, Road No. 3", "Banjara Hills", True),
        ("Sector 1", "Sector 12", False),
        ("Uppal", None, False),
    ],
)
def test_names_of_areas(one, other, same):
    assert same_area(one, other) is same and same_area(other, one) is same


# --------------------------------------------------------------------------- who sees whom
def test_no_name_and_no_number_before_the_worker_says_yes(client, helper, worker):
    person, second = helper(), helper(name="Second Helper")
    ask(client, worker, details="I need to open an account")
    for user in (person, second):
        seen = home(client, user)["open_requests"][0]
        # What the worker wrote is only for the volunteer the worker says yes to.
        assert not {"details", "name", "worker", "phone"} & set(seen)
        after = offer(client, user, message="I can come on Sunday")
        text = json.dumps(after.json())
        assert after.status_code == 200 and "Lakshmi" not in text and worker.phone not in text
        assert after.json()["open_requests"] == [] and after.json()["matches"][0]["worker"] is None
    assert "worker_volunteer_offers" in alert_codes(client, worker, "worker")
    offers = requests_of(client, worker)[0]["offers"]
    assert [(o["name"], o["message"], o["phone"], o["status"]) for o in offers] == [
        ("Anita Rao", "I can come on Sunday", None, "offered"),
        ("Second Helper", "I can come on Sunday", None, "offered"),
    ]

    number = home(client, person)["profile"]["contact_phone"]
    after = answer(client, worker, offers[0]["id"], "accept").json()["requests"][0]
    assert after["status"] == "matched"
    assert [(o["name"], o["phone"], o["status"]) for o in after["offers"]] == [("Anita Rao", number, "accepted")]
    assert home(client, person)["matches"][0]["worker"] == {"name": "Lakshmi Devi", "phone": worker.phone}
    assert "volunteer_accepted" in notification_codes(client, person)
    # The other volunteer was not needed and never learns who asked.
    assert "volunteer_not_needed" in notification_codes(client, second)
    assert home(client, second)["matches"][0]["status"] == "declined"
    assert "Lakshmi" not in json.dumps(home(client, second))
    assert "worker_volunteer_offers" not in alert_codes(client, worker, "worker")


def test_numbers_disappear_when_the_help_is_over(client, helper, worker):
    person = helper()
    request, _ = matched(client, worker, person)
    done = client.post(f"{HELP}/{request}/done", headers=worker.headers).json()["requests"][0]
    assert done["status"] == "done" and done["closed_at"]
    assert [(o["name"], o["phone"], o["status"]) for o in done["offers"]] == [("Anita Rao", None, "done")]
    match = home(client, person)["matches"][0]
    assert (match["status"], match["worker"]) == ("done", None)
    assert "paper_help_done" in notification_codes(client, person)
    # A second tap changes nothing.
    again = client.post(f"{HELP}/{request}/done", headers=worker.headers).json()["requests"][0]
    assert (again["status"], again["offers"]) == ("done", done["offers"])
    assert notification_codes(client, person).count("paper_help_done") == 1


def test_a_volunteer_who_was_not_wanted_is_not_offered_again(client, helper, worker, capsys):
    person = helper()
    request = ask(client, worker).json()["requests"][0]["id"]
    offer(client, person)
    offer_id = requests_of(client, worker)[0]["offers"][0]["id"]
    assert answer(client, worker, offer_id, "decline").json()["requests"][0]["offers"] == []
    assert home(client, person)["open_requests"] == []
    assert error(offer(client, person, request)) == (404, "help_request_not_found")

    second = helper(name="Second Helper")
    offer(client, second, request)
    offer_id = requests_of(client, worker)[0]["offers"][0]["id"]
    answer(client, worker, offer_id, "accept")
    ended = answer(client, worker, offer_id, "end", reason="Asked me for money").json()["requests"][0]
    assert ended["status"] == "open" and ended["offers"] == []
    assert home(client, second)["matches"][0]["worker"] is None and home(client, second)["open_requests"] == []
    assert "paper_help_ended" in notification_codes(client, second)
    # The team reads why; the volunteer does not.
    assert "Asked me for money" not in json.dumps(home(client, second))
    capsys.readouterr()
    cli.main(["list-volunteers"])
    assert "Asked me for money" in capsys.readouterr().out


def test_a_volunteer_can_step_back_and_offer_again(client, helper, worker):
    person = helper()
    request, offer_id = matched(client, worker, person)
    after = client.post(f"{VOLUNTEER}/offers/{offer_id}/withdraw", headers=person.headers).json()
    assert after["matches"][0]["status"] == "withdrawn" and after["matches"][0]["worker"] is None
    assert requests_of(client, worker)[0]["status"] == "open"
    assert "volunteer_left" in notification_codes(client, worker)
    assert offer(client, person, request).status_code == 200
    assert offer(client, person, request).status_code == 200  # a double tap makes one offer
    assert len(requests_of(client, worker)[0]["offers"]) == 1


def test_an_offer_that_is_too_late(client, helper, worker):
    first, late = helper(), helper(name="Late Helper")
    request, offer_id = matched(client, worker, first)
    assert home(client, late)["open_requests"] == []
    assert error(offer(client, late, request)) == (409, "help_already_found")
    answer(client, worker, offer_id, "end")
    offer(client, late, request)
    [waiting] = requests_of(client, worker)[0]["offers"]
    client.post(f"{VOLUNTEER}/offers/{waiting['id']}/withdraw", headers=late.headers)
    assert error(answer(client, worker, waiting["id"], "accept")) == (409, "offer_not_open")


# --------------------------------------------------------------------------- the worker's requests
def test_cancelling_and_the_number_of_open_requests(client, helper, worker):
    person = helper()
    first = ask(client, worker).json()["requests"][0]["id"]
    offer(client, person)
    assert error(client.post(f"{HELP}/{first}/done", headers=worker.headers)) == (409, "nobody_helped_yet")
    ask(client, worker, "letters")
    ask(client, worker, "other")
    assert error(ask(client, worker)) == (409, "too_many_help_requests")
    cancelled = client.post(f"{HELP}/{first}/cancel", headers=worker.headers).json()["requests"]
    assert [r["status"] for r in cancelled] == ["open", "open", "cancelled"]
    assert "volunteer_not_needed" in notification_codes(client, person)
    assert ask(client, worker).status_code == 201


def test_place_for_the_form(client, worker, onboard):
    first = client.get(HELP, headers=worker.headers).json()
    assert (first["suggested_city"], first["suggested_area"]) == ("Hyderabad", "Madhapur")
    ask(client, worker, city="Pune", area=None)
    after = client.get(HELP, headers=worker.headers).json()
    assert (after["suggested_city"], after["suggested_area"]) == ("Pune", None)
    new = client.get(HELP, headers=onboard("worker").headers).json()
    assert (new["suggested_city"], new["suggested_area"]) == (None, None)


@pytest.mark.parametrize(
    "wrong", [{"kind": "cooking"}, {"city": None}, {"details": "x" * 501}, {"times": ["noon"]}, {"status": "done"}]
)
def test_wrong_requests_are_refused(client, worker, wrong):
    assert ask(client, worker, **{"kind": "bank", **wrong}).status_code == 422


def test_nobody_else_has_a_way_in(client, helper, worker, onboard, society_admin, agency):
    person = helper()
    request, offer_id = matched(client, worker, person)
    for user in (person, society_admin, agency()):
        assert client.get(HELP, headers=user.headers).status_code == 403
        assert ask(client, user).status_code == 403
        assert client.post(f"{HELP}/{request}/done", headers=user.headers).status_code == 403
        assert answer(client, user, offer_id, "accept").status_code == 403
    stranger = onboard("worker")
    assert requests_of(client, stranger) == []
    for path in (f"{request}/done", f"{request}/cancel", f"offers/{offer_id}/accept", f"offers/{offer_id}/decline"):
        assert client.post(f"{HELP}/{path}", headers=stranger.headers).status_code == 404
    assert answer(client, stranger, offer_id, "end", reason="No").status_code == 404
    # One volunteer cannot touch another one's offer.
    withdraw = client.post(f"{VOLUNTEER}/offers/{offer_id}/withdraw", headers=helper(name="Other").headers)
    assert error(withdraw) == (404, "help_request_not_found")
    assert offer(client, person, str(uuid.uuid4())).status_code == 404
    assert client.get(VOLUNTEER).status_code == 401
    # The household the worker works for learns nothing about it.
    assert requests_of(client, worker)[0]["status"] == "matched"


@requires_postgres
def test_a_worker_accepts_two_volunteers_at_once(client, helper, worker):
    people = [helper(name="One"), helper(name="Two")]
    ask(client, worker)
    for person in people:
        offer(client, person)
    offers = [o["id"] for o in requests_of(client, worker)[0]["offers"]]
    assert len(offers) == 2
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda offer_id: answer(client, worker, offer_id, "accept").status_code, offers))
    assert sorted(codes) == [200, 409]
    [chosen] = requests_of(client, worker)[0]["offers"]
    assert chosen["status"] == "accepted"
