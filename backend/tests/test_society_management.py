"""M9 - society management: buildings, homes, workers, staff, checks, reports, privacy."""

import csv
import io
import json
import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import text

from app.core.dates import business_today
from app.models import EmployerProfile, SocietyHousehold, WorkerProfile
from app.services import invitations
from tests.conftest import household_code, new_phone, notification_codes, requires_postgres
from tests.test_attendance import alert_codes

API = "/api/v1"
SOCIETY = f"{API}/society"


def call(client, user, method, path, body=None, expect=200):
    response = client.request(method, f"{API}{path}", json=body, headers=user.headers)
    assert response.status_code == expect, response.text
    return response.json() if response.content else None


def refused(client, user, method, path, body=None):
    response = client.request(method, f"{API}{path}", json=body, headers=user.headers)
    return response.status_code, response.json()["error"]["code"]


@pytest.fixture
def new_home(client, onboard):
    def factory(household_name="Rao family", **overrides):
        user = onboard("employer", **{"full_name": "Asha Rao", **overrides})
        call(client, user, "PATCH", "/employer/profile", {"household_name": household_name})
        return user

    return factory


@pytest.fixture
def home(new_home):
    return new_home()


@pytest.fixture
def worker(onboard):
    return onboard("worker", full_name="Lakshmi Devi", login_phone="+919800000011")


@pytest.fixture
def other_admin(client, db, make_user):
    """The administrator of another society."""
    from app.models import Society

    blue = Society(society_name="Blue Ridge", address="Hitech City", city="Hyderabad", state="Telangana")
    db.add(blue)
    db.commit()
    user = make_user()
    created = invitations.create_invitation(
        db, society_id=blue.id, email=user.email, created_by=None, ttl_hours=24, frontend_url="http://x"
    )
    body = {"full_name": "Vikram Shah", "preferred_language": "en", "invitation_token": created.token}
    response = client.post(f"{API}/onboarding/society-admin", json=body, headers=user.headers)
    assert response.status_code == 201, response.text
    user.society_id = blue.id
    return user


def homes(client, admin):
    return call(client, admin, "GET", "/society/households")


def choose(client, home, society_id, **extra):
    body = {"society_id": str(society_id) if society_id else None, **extra}
    return call(client, home, "PATCH", "/employer/profile", body)


def join(client, admin, home, **place):
    """The society asks with the Household Code and the household says yes."""
    code = household_code(client, home)
    call(client, admin, "POST", "/society/households", {"code": code, **place}, 201)
    call(client, home, "POST", "/employer/society/answer", {"accept": True})
    return next(h["id"] for h in homes(client, admin) if h["status"] == "confirmed" and h["name"] == "Rao family")


def register(client, admin, worker, *, staff=None):
    """The society adds the worker's number and the worker says yes."""
    body = {"name": "Lakshmi", "phone": worker.phone, **(staff or {})}
    entry = call(client, admin, "POST", "/society/staff" if staff else "/society/workers", body, 201)
    call(client, worker, "POST", f"/worker/organisations/{entry['id']}/accept")
    return entry["id"]


def of_worker(client, admin, entry_id):
    return next(w for w in call(client, admin, "GET", "/society/workers") if w["id"] == entry_id)


def link(client, admin, worker, home):
    """A confirmed "works in this home"."""
    home_id, entry_id = join(client, admin, home), register(client, admin, worker)
    shown = call(client, admin, "POST", f"/society/workers/{entry_id}/homes", {"home_id": home_id}, 201)
    link_id = shown["homes"][0]["id"]
    call(client, worker, "POST", f"/worker/homes/{link_id}/answer", {"accept": True}, 204)
    call(client, home, "POST", f"/employer/society/workers/{link_id}/answer", {"accept": True})
    return entry_id, home_id, link_id


# --------------------------------------------------------------------------- buildings
def test_buildings_are_added_renamed_and_removed(client, society_admin):
    first = call(client, society_admin, "POST", "/society/buildings", {"name": "Tower A"}, 201)
    building_id = first[0]["id"]
    taken = refused(client, society_admin, "POST", "/society/buildings", {"name": "tower a"})
    assert taken == (409, "building_exists")
    renamed = call(client, society_admin, "PATCH", f"/society/buildings/{building_id}", {"name": "Block A"})
    assert renamed == [{"id": building_id, "name": "Block A", "homes": 0}]
    assert call(client, society_admin, "DELETE", f"/society/buildings/{building_id}") == []


def test_a_building_with_homes_stays(client, society_admin, home):
    building = call(client, society_admin, "POST", "/society/buildings", {"name": "Tower A"}, 201)[0]["id"]
    home_id = join(client, society_admin, home, building_id=building, unit="402")
    shown = homes(client, society_admin)[0]
    assert (shown["building"], shown["unit"], shown["active_workers"]) == ("Tower A", "402", 0)
    call(client, society_admin, "POST", f"/society/households/{home_id}/end")
    # The home left, but its history still names the building.
    assert refused(client, society_admin, "DELETE", f"/society/buildings/{building}") == (409, "building_in_use")


def test_another_societys_building_cannot_be_used(client, society_admin, other_admin, home):
    building = call(client, other_admin, "POST", "/society/buildings", {"name": "Tower A"}, 201)[0]["id"]
    body = {"code": household_code(client, home), "building_id": building}
    assert refused(client, society_admin, "POST", "/society/households", body) == (404, "building_not_found")
    assert homes(client, society_admin) == []
    path = f"/society/buildings/{building}"
    assert refused(client, society_admin, "PATCH", path, {"name": "Mine"}) == (404, "building_not_found")


# --------------------------------------------------------------------------- homes
def test_a_household_chooses_and_the_society_confirms(client, db, society, society_admin, home):
    choose(client, home, society.id, society_unit="B-204")
    assert call(client, home, "GET", "/employer/society")["status"] == "waiting_society"
    dashboard = call(client, society_admin, "GET", "/society/dashboard")
    assert dashboard["stats"]["homes"] == 0  # choosing a society is not yet belonging to it
    assert "society_homes_waiting" in alert_codes(client, society_admin, "society")
    assert notification_codes(client, society_admin) == ["society_home_asked"]

    waiting = homes(client, society_admin)[0]
    assert (waiting["name"], waiting["unit"], waiting["active_workers"]) == ("Rao family", "B-204", None)
    answer = {"accept": True, "unit": "204"}
    call(client, society_admin, "POST", f"/society/households/{waiting['id']}/answer", answer)
    assert call(client, home, "GET", "/employer/society") | {"workers": []} == {
        "society": "Green Meadows",
        "status": "confirmed",
        "place": "204",
        "unit": "204",
        "workers": [],
    }
    assert "society_home_approved" in notification_codes(client, home)
    again = refused(client, society_admin, "POST", f"/society/households/{waiting['id']}/answer", answer)
    assert again == (409, "already_answered")


def test_a_society_can_say_no(client, db, society, society_admin, home):
    choose(client, home, society.id)
    home_id = homes(client, society_admin)[0]["id"]
    call(client, society_admin, "POST", f"/society/households/{home_id}/answer", {"accept": False})
    assert call(client, home, "GET", "/employer/society")["status"] is None
    assert call(client, home, "GET", "/employer/profile")["employer"]["society"] is None
    assert "society_home_refused" in notification_codes(client, home)


def test_a_society_asks_and_the_household_decides(client, society, society_admin, home):
    body = {"code": household_code(client, home), "unit": "402"}
    call(client, society_admin, "POST", "/society/households", body, 201)
    assert refused(client, society_admin, "POST", "/society/households", body) == (409, "home_already_here")
    assert "employer_society_invitation" in alert_codes(client, home, "employer")
    # Before the answer the household does not count as a member anywhere.
    assert call(client, home, "GET", "/employer/profile")["employer"]["society"] is None
    # Saving the profile is not an answer.
    choose(client, home, None, household_name="Rao family")
    assert call(client, home, "GET", "/employer/society")["status"] == "waiting_household"

    call(client, home, "POST", "/employer/society/answer", {"accept": False})
    assert "society_home_declined" in notification_codes(client, society_admin)
    assert homes(client, society_admin)[0]["status"] == "declined"
    assert refused(client, home, "POST", "/employer/society/answer", {"accept": True}) == (409, "already_answered")


def test_both_sides_asking_is_a_yes(client, society, society_admin, home):
    choose(client, home, society.id)
    call(client, society_admin, "POST", "/society/households", {"code": household_code(client, home)}, 201)
    assert [h["status"] for h in homes(client, society_admin)] == ["confirmed"]


def test_choosing_the_society_that_asked_is_a_yes(client, society, society_admin, home):
    call(client, society_admin, "POST", "/society/households", {"code": household_code(client, home)}, 201)
    choose(client, home, society.id, society_unit="12")
    assert [(h["status"], h["unit"]) for h in homes(client, society_admin)] == [("confirmed", "12")]


def test_a_household_moves_to_another_society(client, db, society, society_admin, other_admin, home):
    join(client, society_admin, home)
    choose(client, home, other_admin.society_id)
    old, new = homes(client, society_admin), homes(client, other_admin)
    assert (old[0]["status"], old[0]["closed_by"]) == ("ended", "household")  # kept, not deleted
    assert new[0]["status"] == "waiting_society"
    assert "society_home_left" in notification_codes(client, society_admin)


def test_a_home_with_a_society_is_not_free(client, society_admin, other_admin, home):
    join(client, society_admin, home)
    body = {"code": household_code(client, home)}
    code = refused(client, other_admin, "POST", "/society/households", body)
    assert code == (409, "home_not_free")
    assert homes(client, other_admin) == []


def test_a_society_removes_a_home(client, db, society_admin, home):
    home_id = join(client, society_admin, home)
    call(client, society_admin, "POST", f"/society/households/{home_id}/end")
    assert "society_home_removed" in notification_codes(client, home)
    assert db.get(EmployerProfile, home.id).society_id is None
    assert refused(client, society_admin, "POST", f"/society/households/{home_id}/end") == (409, "home_closed")
    assert refused(client, society_admin, "PATCH", f"/society/households/{home_id}", {"unit": "1"})[1] == "home_closed"


def test_the_unit_can_change_alone(client, society, society_admin, home):
    home_id = join(client, society_admin, home)
    call(client, home, "PATCH", "/employer/profile", {"society_unit": "77"})
    assert homes(client, society_admin)[0]["unit"] == "77"
    call(client, society_admin, "PATCH", f"/society/households/{home_id}", {"unit": "78"})
    assert call(client, home, "GET", "/employer/society")["unit"] == "78"


# --------------------------------------------------------------------------- workers and staff
def test_a_worker_must_agree_to_be_registered(client, society_admin, worker):
    body = {"name": "Lakshmi", "phone": worker.phone}
    entry = call(client, society_admin, "POST", "/society/workers", body, 201)
    assert (entry["status"], entry["relationship"], entry["verification_status"]) == ("invited", "worker", None)
    for path, data in [("homes", {"home_id": str(uuid.uuid4())}), ("checks", check())]:
        code = refused(client, society_admin, "POST", f"/society/workers/{entry['id']}/{path}", data)
        assert code == (409, "worker_not_on_list")
    call(client, worker, "POST", f"/worker/organisations/{entry['id']}/accept")
    assert of_worker(client, society_admin, entry["id"])["name"] == "Lakshmi Devi"
    assert "list_accepted" in notification_codes(client, society_admin)


def test_housekeeping_staff_have_a_job(client, society_admin, worker):
    staff = {"job_title": "Gardener", "work_schedule": "Mon to Sat, 7 to 11", "start_date": "2026-01-05"}
    entry_id = register(client, society_admin, worker, staff=staff)
    mine = call(client, worker, "GET", "/worker/organisations")[0]
    assert (mine["relationship"], mine["job_title"], mine["start_date"]) == (
        "housekeeping_staff",
        "Gardener",
        "2026-01-05",
    )
    change = {**staff, "job_title": "Head gardener"}
    call(client, society_admin, "PATCH", f"/society/staff/{entry_id}", change)
    assert call(client, worker, "GET", "/worker/organisations")[0]["job_title"] == "Head gardener"
    call(client, society_admin, "PATCH", f"/society/staff/{entry_id}", change)  # nothing new: no second message
    assert notification_codes(client, worker).count("staff_changed") == 1

    dashboard = call(client, society_admin, "GET", "/society/dashboard")
    assert (dashboard["stats"]["staff"], dashboard["stats"]["workers"]) == (1, 0)
    # Working for the society gives no way into its pages.
    assert client.get(f"{SOCIETY}/workers", headers=worker.headers).status_code == 403


def test_wages_of_staff_cannot_be_written_down(client, society_admin):
    body = {"name": "Ravi", "phone": new_phone(), "job_title": "Guard", "salary": "9000"}
    assert client.post(f"{SOCIETY}/staff", json=body, headers=society_admin.headers).status_code == 422


def test_a_worker_is_not_staff(client, society_admin, worker):
    entry_id = register(client, society_admin, worker)
    code = refused(client, society_admin, "PATCH", f"/society/staff/{entry_id}", {"job_title": "Cook"})
    assert code == (404, "staff_not_found")


# --------------------------------------------------------------------------- who works in which home
def test_worker_and_household_both_confirm(client, society_admin, worker, home):
    home_id, entry_id = join(client, society_admin, home), register(client, society_admin, worker)
    shown = call(client, society_admin, "POST", f"/society/workers/{entry_id}/homes", {"home_id": home_id}, 201)
    link_id = shown["homes"][0]["id"]
    assert "worker_society_work" in alert_codes(client, worker, "worker")
    # The household hears nothing, and cannot answer, before the worker said yes.
    assert call(client, home, "GET", "/employer/society")["workers"] == []
    early = refused(client, home, "POST", f"/employer/society/workers/{link_id}/answer", {"accept": True})
    assert early == (404, "home_link_not_found")

    call(client, worker, "POST", f"/worker/homes/{link_id}/answer", {"accept": True}, 204)
    assert "employer_society_worker" in alert_codes(client, home, "employer")
    assert of_worker(client, society_admin, entry_id)["homes"][0]["status"] == "waiting_household"
    call(client, home, "POST", f"/employer/society/workers/{link_id}/answer", {"accept": True})
    assert of_worker(client, society_admin, entry_id)["homes"][0]["status"] == "confirmed"
    assert "society_work_confirmed" in notification_codes(client, society_admin)
    twice = refused(client, society_admin, "POST", f"/society/workers/{entry_id}/homes", {"home_id": home_id})
    assert twice == (409, "home_link_exists")


@pytest.mark.parametrize("who", ["worker", "household"])
def test_either_side_can_say_no(client, society_admin, worker, home, who):
    home_id, entry_id = join(client, society_admin, home), register(client, society_admin, worker)
    shown = call(client, society_admin, "POST", f"/society/workers/{entry_id}/homes", {"home_id": home_id}, 201)
    link_id = shown["homes"][0]["id"]
    call(client, worker, "POST", f"/worker/homes/{link_id}/answer", {"accept": who != "worker"}, 204)
    if who == "household":
        call(client, home, "POST", f"/employer/society/workers/{link_id}/answer", {"accept": False})
    assert of_worker(client, society_admin, entry_id)["homes"] == []
    assert "society_work_declined" in notification_codes(client, society_admin)


def test_the_link_gives_the_household_no_employment(client, society_admin, worker, home):
    link(client, society_admin, worker, home)
    assert call(client, home, "GET", "/employer/employments") == []
    assert call(client, worker, "GET", "/worker/employments") == []


@pytest.mark.parametrize("how", ["worker", "household", "society", "leaves_list", "leaves_society", "work_ends"])
def test_the_link_ends(client, society_admin, connect, worker, home, how):
    if how == "work_ends":
        job = connect(worker, home)
    entry_id, home_id, link_id = link(client, society_admin, worker, home)
    if how == "worker":
        call(client, worker, "POST", f"/worker/homes/{link_id}/end", None, 204)
    elif how == "household":
        call(client, home, "POST", f"/employer/society/workers/{link_id}/end")
    elif how == "society":
        call(client, society_admin, "POST", f"/society/home-links/{link_id}/end")
    elif how == "leaves_list":
        call(client, worker, "POST", f"/worker/organisations/{entry_id}/leave", {})
    elif how == "leaves_society":
        choose(client, home, None)
    else:
        body = {"end_date": business_today().isoformat()}
        call(client, home, "POST", f"/employments/{job}/end", body)
    assert of_worker(client, society_admin, entry_id)["homes"] == []
    assert call(client, home, "GET", "/employer/society")["workers"] == []
    if how in ("worker", "household", "work_ends"):
        assert "society_work_ended" in notification_codes(client, society_admin)
    assert refused(client, society_admin, "POST", f"/society/home-links/{link_id}/end")[1] == "home_link_closed"


def test_only_homes_of_the_society(client, society, society_admin, other_admin, worker, home):
    entry_id = register(client, society_admin, worker)
    choose(client, home, society.id)
    waiting = homes(client, society_admin)[0]["id"]
    path = f"/society/workers/{entry_id}/homes"
    assert refused(client, society_admin, "POST", path, {"home_id": waiting}) == (409, "home_not_confirmed")
    assert refused(client, other_admin, "POST", path, {"home_id": waiting}) == (404, "roster_entry_not_found")


# --------------------------------------------------------------------------- checks
def check(kind="identity", day=None, **extra):
    return {"kind": kind, "checked_on": (day or business_today()).isoformat(), **extra}


def test_an_identity_check_is_shown_to_the_worker(client, db, society_admin, worker):
    entry_id = register(client, society_admin, worker)
    assert "society_identity_missing" in alert_codes(client, society_admin, "society")
    path = f"/society/workers/{entry_id}/checks"
    shown = call(client, society_admin, "POST", path, check(note="Saw the voter card"), 201)
    assert shown["verification_status"] == "verified"
    assert call(client, worker, "GET", "/worker/profile")["worker"]["verification_status"] == "verified"
    mine = call(client, worker, "GET", "/worker/organisations")[0]["checks"]
    assert (mine[0]["kind"], mine[0]["note"]) == ("identity", "Saw the voter card")
    assert "check_recorded" in notification_codes(client, worker)
    assert "society_identity_missing" not in alert_codes(client, society_admin, "society")

    # A mistake is cancelled with a reason. It stays visible, and does not count any more.
    check_id = shown["checks"][0]["id"]
    after = call(client, society_admin, "POST", f"/society/checks/{check_id}/void", {"reason": "Wrong person"})
    assert (after["verification_status"], after["checks"][0]["void_reason"]) == ("unverified", "Wrong person")
    again = refused(client, society_admin, "POST", f"/society/checks/{check_id}/void", {"reason": "Again"})
    assert again == (409, "check_cancelled")


@pytest.mark.parametrize(
    "note", ["Aadhaar 1234 5678 9012", "aadhaar 123456789012", "PAN abcde1234f", "DL-0420110012345", "9876-5432-10"]
)
def test_numbers_of_documents_are_refused(client, db, society_admin, worker, note):
    entry_id = register(client, society_admin, worker)
    body = check(note=note)
    code = refused(client, society_admin, "POST", f"/society/workers/{entry_id}/checks", body)
    assert code == (422, "check_note_number")
    assert of_worker(client, society_admin, entry_id)["checks"] == []


@pytest.mark.parametrize(
    "body",
    [
        check(day=date.today() + timedelta(days=3)),
        check(valid_until="2030-01-01"),
        check("police", valid_until="2020-01-01"),
        check("medical"),
    ],
)
def test_checks_that_make_no_sense(client, society_admin, worker, body):
    entry_id = register(client, society_admin, worker)
    path = f"{SOCIETY}/workers/{entry_id}/checks"
    assert client.post(path, json=body, headers=society_admin.headers).status_code == 422


def test_police_checks_that_end(client, society_admin, worker):
    entry_id = register(client, society_admin, worker)
    today = business_today()
    path = f"/society/workers/{entry_id}/checks"

    def police():
        numbers = call(client, society_admin, "GET", "/society/report")["workers"]
        return {name for name in ("valid", "ends_soon", "expired", "missing") if numbers[f"police_{name}"]}

    assert police() == {"missing"}
    for back, left, expected in [(400, -5, "expired"), (300, 10, "ends_soon"), (0, 200, "valid")]:
        body = check("police", today - timedelta(days=back), valid_until=(today + timedelta(days=left)).isoformat())
        call(client, society_admin, "POST", path, body, 201)
        assert police() == {expected}
        alerts = alert_codes(client, society_admin, "society")
        warned = {"expired": "society_checks_expired", "ends_soon": "society_checks_ending"}.get(expected)
        assert {code for code in alerts if code.startswith("society_checks_")} == ({warned} if warned else set())
        listed = call(client, society_admin, "GET", "/society/dashboard")["ending_checks"]
        assert [c["expired"] for c in listed] == ([expected == "expired"] if warned else [])
    # A police check does not say who somebody is.
    assert of_worker(client, society_admin, entry_id)["verification_status"] == "unverified"


def test_a_check_by_another_society_still_counts(client, db, society_admin, other_admin, worker):
    entries = {admin.id: register(client, admin, worker) for admin in (society_admin, other_admin)}
    ids = {}
    for admin in (society_admin, other_admin):
        shown = call(client, admin, "POST", f"/society/workers/{entries[admin.id]}/checks", check(), 201)
        assert len(shown["checks"]) == 1  # each society sees only what it wrote itself
        ids[admin.id] = shown["checks"][0]["id"]
    path = f"/society/checks/{ids[society_admin.id]}/void"
    assert refused(client, other_admin, "POST", path, {"reason": "Not mine"}) == (404, "check_not_found")
    call(client, society_admin, "POST", path, {"reason": "Mistake"})
    db.expire_all()
    assert db.get(WorkerProfile, worker.id).verification_status == "verified"


# --------------------------------------------------------------------------- report
def test_the_report_counts_what_is_there(client, society_admin, onboard, connect, worker, home):
    building = call(client, society_admin, "POST", "/society/buildings", {"name": "Tower A"}, 201)[0]["id"]
    home_id = join(client, society_admin, home, building_id=building)
    connect(worker, home, salary=7000)
    connect(onboard("worker"), home)
    register(client, society_admin, worker)
    guard = onboard("worker", full_name="Ravi Kumar")
    guard_entry = register(client, society_admin, guard, staff={"job_title": "Guard"})
    call(client, society_admin, "POST", f"/society/workers/{guard_entry}/checks", check(), 201)
    call(client, society_admin, "POST", "/society/workers", {"name": "New", "phone": new_phone()}, 201)

    report = call(client, society_admin, "GET", "/society/report")
    assert report["homes"] == {"confirmed": 1, "waiting": 0, "joined": 1, "left": 0}
    assert report["buildings"] == [{"name": "Tower A", "homes": 1, "workers": 2}]
    assert report["staff"] == [{"job_title": "Guard", "people": 1}]
    numbers = report["workers"]
    assert (numbers["on_list"], numbers["staff"], numbers["waiting"], numbers["joined"]) == (2, 1, 1, 2)
    assert (numbers["identity_checked"], numbers["identity_missing"]) == (1, 1)
    assert call(client, society_admin, "GET", "/society/dashboard")["stats"] == {
        "homes": 1,
        "workers": 1,
        "staff": 1,
        "waiting_for_worker": 1,
        "workers_in_homes": 2,
        "administrators": 1,
        "helpers": 0,
        "helpers_waiting": 0,
    }

    call(client, society_admin, "POST", f"/society/households/{home_id}/end")
    call(client, society_admin, "POST", f"/society/workers/{guard_entry}/end", {})
    after = call(client, society_admin, "GET", "/society/report")
    assert (after["homes"]["left"], after["workers"]["left"], after["workers"]["on_list"]) == (1, 1, 1)
    long_ago = call(client, society_admin, "GET", "/society/report?month=2020-01")
    assert (long_ago["homes"]["joined"], long_ago["workers"]["left"]) == (0, 0)


def rows(client, admin, name):
    response = client.get(f"{SOCIETY}/report/{name}.csv", headers=admin.headers)
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    assert response.content.startswith(b"\xef\xbb\xbf")
    *table, empty, notice = csv.reader(io.StringIO(response.content.decode("utf-8-sig")))
    assert empty == [] and notice[0].startswith("This file holds no wages.")
    return table


def test_files_for_a_spreadsheet(client, society_admin, onboard, worker, home):
    link(client, society_admin, worker, home)
    trick = onboard("worker", full_name="=HYPERLINK(1)")
    register(client, society_admin, trick)
    people = {row[0]: row for row in rows(client, society_admin, "workers")[1:]}
    assert people["Lakshmi Devi"][5] == "Rao family"
    assert "'=HYPERLINK(1)" in people  # Excel shows it as text and does not calculate it
    assert rows(client, society_admin, "households")[1][2:4] == ["Rao family", "Asha Rao"]


# --------------------------------------------------------------------------- privacy
PRIVATE = [
    "8765.00",  # salary
    "Flat 9, Secret Lane",
    "+919811111111",
    "private.home@example.com",
    "Loan for my mother",
]


def test_a_society_never_sees_private_records(client, society_admin, new_home, connect, worker):
    home = new_home(email="private.home@example.com", phone="+919811111111")
    call(client, home, "PATCH", "/employer/profile", {"household_address": "Flat 9, Secret Lane"})
    job = connect(worker, home, salary="8765.00")
    link(client, society_admin, worker, home)
    call(
        client,
        worker,
        "POST",
        "/worker/assistance",
        {
            "purpose": "health",
            "amount": "8765.00",
            "message": "Loan for my mother",
            "employment_ids": [job],
            "client_reference": str(uuid.uuid4()),
        },
        201,
    )
    for path in ["dashboard", "households", "workers", "report", "history", "buildings", "report/workers.csv",
                 "report/households.csv", "profile"]:  # fmt: skip
        response = client.get(f"{SOCIETY}/{path}", headers=society_admin.headers)
        assert response.status_code == 200
        for secret in PRIVATE:
            assert secret not in response.text, path
        for word in ("salary", "payment", "advance", "saving", "expense", "welfare", "assistance", "amount"):
            assert word not in response.text.lower(), path
    messages = json.dumps(call(client, society_admin, "GET", "/notifications"))
    assert not any(secret in messages for secret in PRIVATE)


def test_a_society_cannot_open_the_records_of_a_job(client, society_admin, connect, worker, home):
    """Every page of another role is covered by test_authorization.py."""
    job = connect(worker, home, salary=7000)
    link(client, society_admin, worker, home)
    for part in ("", "/salary", "/letter", "/statement", "/statement.csv"):
        response = client.get(f"{API}/employments/{job}{part}", headers=society_admin.headers)
        assert response.status_code == 403, part


def test_societies_cannot_touch_each_other(client, society_admin, other_admin, worker, home):
    entry_id, home_id, link_id = link(client, society_admin, worker, home)
    checked = call(client, society_admin, "POST", f"/society/workers/{entry_id}/checks", check(), 201)
    attempts = [
        ("PATCH", f"/society/households/{home_id}", {"unit": "1"}),
        ("POST", f"/society/households/{home_id}/end", None),
        ("POST", f"/society/households/{home_id}/answer", {"accept": True}),
        ("POST", f"/society/workers/{entry_id}/end", {}),
        ("PATCH", f"/society/staff/{entry_id}", {"job_title": "Cook"}),
        ("POST", f"/society/workers/{entry_id}/checks", check()),
        ("POST", f"/society/home-links/{link_id}/end", None),
        ("POST", f"/society/checks/{checked['checks'][0]['id']}/void", {"reason": "No reason"}),
    ]
    for method, path, body in attempts:
        assert refused(client, other_admin, method, path, body)[0] == 404, path
    for path in ("households", "workers", "helpers"):
        assert call(client, other_admin, "GET", f"/society/{path}") == []
    history = call(client, other_admin, "GET", "/society/history")
    assert {entry["action"] for entry in history} == {"administrator_invited", "administrator_joined"}
    # Nothing changed for the first society.
    assert of_worker(client, society_admin, entry_id)["homes"][0]["status"] == "confirmed"


def test_strangers_cannot_answer(client, society_admin, onboard, worker, home):
    _, _, link_id = link(client, society_admin, worker, home)
    for role, path in [("worker", f"/worker/homes/{link_id}"), ("employer", f"/employer/society/workers/{link_id}")]:
        stranger = onboard(role)
        assert refused(client, stranger, "POST", f"{path}/answer", {"accept": True}) == (404, "home_link_not_found")
        assert refused(client, stranger, "POST", f"{path}/end") == (404, "home_link_not_found")


def test_the_history_names_who_and_what(client, society_admin, worker, home):
    entry_id, _, _ = link(client, society_admin, worker, home)
    call(client, society_admin, "POST", f"/society/workers/{entry_id}/checks", check(note="Saw a card"), 201)
    call(client, society_admin, "PATCH", "/society/profile", {"city": "Pune"})
    entries = call(client, society_admin, "GET", "/society/history")
    actions = {entry["action"] for entry in entries}
    assert actions == {
        "home_invited", "home_confirmed", "worker_invited", "worker_accepted", "work_proposed", "work_confirmed",
        "check_recorded", "society_changed", "administrator_invited", "administrator_joined",
    }  # fmt: skip
    assert "Saw a card" not in json.dumps(entries)


# --------------------------------------------------------------------------- database
@requires_postgres
def test_the_database_keeps_the_rules(client, db, engine, society, society_admin, other_admin, worker, home):
    entry_id, home_id, _ = link(client, society_admin, worker, home)
    call(client, society_admin, "POST", f"/society/workers/{entry_id}/checks", check(), 201)
    row = db.get(SocietyHousehold, uuid.UUID(home_id))
    second = f"""insert into society_households (society_id, employer_id, status)
                 values ('{other_admin.society_id}', '{row.employer_id}', 'waiting_society')"""
    attempts = {
        "one open society": second,
        "a check cannot be edited": "update worker_checks set checked_on = checked_on - 1",
    }
    for rule, statement in attempts.items():
        with pytest.raises(Exception), engine.begin() as connection:  # noqa: B017, PT011
            connection.execute(text(statement))
            pytest.fail(rule)
