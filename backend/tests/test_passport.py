"""M7 - Employment Passport: what a link shows, for how long, and to whom."""

import re
from datetime import date, timedelta

import pytest
from sqlalchemy import select, text, update
from sqlalchemy.exc import DBAPIError

from app.models import PassportShare, Profile
from app.models.base import utcnow
from app.services.passport import whole_months
from tests.conftest import requires_postgres
from tests.test_attendance import MONDAY, TUESDAY, WEDNESDAY, add, agree, confirm, dispute

API = "/api/v1"
URL = f"{API}/worker/passport"


@pytest.fixture
def job(client, onboard, connect, clock):
    clock(date(2026, 12, 19))
    worker = onboard(
        "worker",
        full_name="Lakshmi Devi",
        general_location="Madhapur",
        profile_information="Cooks South Indian food",
    )
    employer = onboard("employer", full_name="Ravi Kumar")
    home = {"household_name": "Kumar family", "household_address": "Flat 402, Lake View"}
    assert client.patch(f"{API}/employer/profile", json=home, headers=employer.headers).status_code == 200
    return worker, employer, connect(worker, employer, salary=6000, start_date=date(2026, 10, 1))


def everything(client, worker) -> dict:
    """The choice of a worker who shows every job and all sections."""
    jobs = client.get(URL, headers=worker.headers).json()["jobs"]
    return {"job_ids": [job["id"] for job in jobs], "sections": ["location", "about", "attendance"]}


def share(client, worker, **body):
    choice = {**everything(client, worker), **body}
    response = client.post(f"{URL}/shares", json=choice, headers=worker.headers)
    assert response.status_code == 201, response.text
    return response.json()


def shares(client, worker):
    return client.get(f"{URL}/shares", headers=worker.headers).json()


def opened(client, token):
    """Somebody with the link, without any login."""
    return client.get(f"{API}/passport/{token}")


def error(response):
    return response.status_code, response.json()["error"]["code"]


# --------------------------------------------------------------------------- what it shows
def test_the_passport_lists_work_confirmed_by_households(client, job, onboard, connect):
    worker, employer, employment_id = job
    other = onboard("employer", full_name="Meera Shah")
    ended = connect(worker, other, start_date=date(2026, 8, 10), work="Child care")
    body = {"end_date": "2026-09-20", "reason": "Family moved"}
    response = client.post(f"{API}/employments/{ended}/end", json=body, headers=other.headers)
    assert response.status_code == 200, response.text
    result = client.get(URL, headers=worker.headers).json()
    assert result["worker_name"] == "Lakshmi Devi" and result["phone_verified"] is True
    assert result["location"] == "Madhapur" and result["about"] == "Cooks South Indian food"
    now, before = sorted(result["jobs"], key=lambda j: j["start_date"], reverse=True)
    assert (now["household"], now["end_date"], now["work_description"]) == (
        "Kumar family",
        None,
        "Cooking and cleaning",
    )
    assert now["confirmed_on"] and now["worker_agreed"] is False
    assert (before["work_description"], before["end_date"]) == ("Child care", "2026-09-20")
    # 10 August to 20 September and 1 October to 19 December: 122 days, so four whole months.
    assert result["months_of_work"] == 4
    letter = client.get(f"{API}/employments/{employment_id}/letter", headers=worker.headers).json()
    assert now["reference"] == letter["reference"]


@pytest.mark.parametrize(
    ("periods", "months"),
    [
        ([], 0),
        ([(date(2026, 12, 15), date(2026, 12, 15))], 0),
        ([(date(2026, 2, 1), date(2026, 2, 28))], 1),
        ([(date(2026, 11, 1), date(2026, 11, 29))], 0),
        ([(date(2026, 1, 31), date(2026, 3, 29))], 1),
        ([(date(2026, 1, 31), date(2026, 3, 30))], 2),
        ([(date(2021, 1, 1), date(2026, 12, 31))], 72),
        # Two homes at the same time, one after the other without a gap, and with a gap.
        ([(date(2026, 3, 1), date(2026, 5, 31)), (date(2026, 4, 1), date(2026, 4, 30))], 3),
        ([(date(2026, 11, 1), date(2026, 11, 15)), (date(2026, 11, 16), date(2026, 11, 30))], 1),
        ([(date(2026, 1, 1), date(2026, 1, 16)), (date(2026, 6, 1), date(2026, 6, 16))], 1),
    ],
)
def test_months_of_work_are_never_exaggerated(periods, months):
    assert whole_months(periods) == months


def test_a_request_that_nobody_approved_is_not_work(client, onboard):
    from tests.conftest import household_code

    worker, employer = onboard("worker"), onboard("employer")
    client.post(
        f"{API}/worker/connection-requests", json={"code": household_code(client, employer)}, headers=worker.headers
    )
    result = client.get(URL, headers=worker.headers).json()
    assert result["jobs"] == [] and result["months_of_work"] == 0


def test_only_days_the_household_confirmed_are_counted(client, job):
    worker, employer, employment_id = job
    agree(client, employer, employment_id, start=date(2026, 10, 1))
    first, second, third = (add(client, worker, employment_id, day=d).json() for d in (MONDAY, TUESDAY, WEDNESDAY))
    assert confirm(client, employer, first, second).status_code == 200
    assert dispute(client, employer, third["id"]).status_code == 200
    assert client.get(URL, headers=worker.headers).json()["jobs"][0]["days_confirmed"] == 2


def test_salary_is_left_out_unless_the_worker_adds_it(client, job):
    worker, _, _ = job
    plain = opened(client, share(client, worker)["token"]).json()
    assert plain["includes_salary"] is False and plain["jobs"][0]["monthly_salary"] is None
    chosen = opened(client, share(client, worker, include_salary=True)["token"]).json()
    assert chosen["includes_salary"] is True and chosen["jobs"][0]["monthly_salary"] == "6000.00"
    # The preview shows exactly the same.
    choice = {**everything(client, worker), "include_salary": True}
    preview = client.post(f"{URL}/preview", json=choice, headers=worker.headers).json()
    assert {**chosen, "expires_at": None} == preview


def test_a_link_shows_only_what_the_worker_chose(client, job, onboard, connect):
    worker, _, employment_id = job
    other = onboard("employer", full_name="Meera Shah")
    second = connect(worker, other, start_date=date(2026, 11, 1))
    bare = opened(client, share(client, worker, job_ids=[second], sections=[])["token"]).json()
    assert [j["household"] for j in bare["jobs"]] == ["Meera Shah"] and bare["months_of_work"] == 1
    assert (bare["location"], bare["about"], bare["jobs"][0]["days_confirmed"]) == (None, None, None)
    assert shares(client, worker)[0]["jobs"] == 1
    # Without any job there is nothing to show, and nobody can choose somebody else's job.
    nothing = {"job_ids": [], "sections": []}
    assert client.post(f"{URL}/shares", json=nothing, headers=worker.headers).status_code == 422
    stranger = onboard("worker")
    foreign = {"job_ids": [employment_id]}
    refused = client.post(f"{URL}/shares", json=foreign, headers=stranger.headers)
    assert error(refused) == (404, "past_job_not_found")


def test_private_details_never_leave_the_app(client, job):
    worker, employer, _ = job
    client.post(
        f"{API}/worker/money-plan/entries",
        json={
            "kind": "expense",
            "category": "health",
            "amount": "98765.43",
            "entry_date": "2026-12-18",
            "client_reference": "7b0e9f6e-5a53-4b7e-9a51-0a6f7d1b2c3d",
        },
        headers=worker.headers,
    )
    body = opened(client, share(client, worker, include_salary=True, shared_with="New house")["token"]).text
    for secret in [worker.phone, worker.phone[3:], str(worker.id), employer.email, "Flat 402", "98765.43", "New house"]:
        assert secret not in body, secret
    assert not re.search(r"@|\+91", body)


# --------------------------------------------------------------------------- how long it works
@pytest.mark.parametrize("days", [1, 7, 30])
def test_a_link_ends_by_itself(client, job, monkeypatch, days):
    worker, _, _ = job
    link = share(client, worker, days=days)
    assert opened(client, link["token"]).status_code == 200
    later = utcnow() + timedelta(days=days, seconds=5)
    monkeypatch.setattr("app.services.passport.utcnow", lambda: later)
    assert error(opened(client, link["token"])) == (404, "passport_link_invalid")
    assert shares(client, worker)[0]["works"] is False


@pytest.mark.parametrize("body", [{"days": 365}, {"days": 0}, {"shared_with": "x" * 101}, {"forever": True}])
def test_wrong_links_are_refused(client, job, body):
    worker, _, _ = job
    body = {**everything(client, worker), **body}
    assert client.post(f"{URL}/shares", json=body, headers=worker.headers).status_code == 422


def test_the_worker_can_stop_a_link(client, job):
    worker, _, _ = job
    link, still_working = share(client, worker, shared_with="Mrs. Rao"), share(client, worker)
    for _ in range(2):  # stopping twice is no mistake
        assert client.post(f"{URL}/shares/{link['id']}/stop", headers=worker.headers).status_code == 204
    assert error(opened(client, link["token"])) == (404, "passport_link_invalid")
    assert opened(client, still_working["token"]).status_code == 200
    listed = {s["id"]: s for s in shares(client, worker)}
    assert listed[link["id"]]["works"] is False and listed[link["id"]]["shared_with"] == "Mrs. Rao"


def test_all_wrong_links_look_the_same(client, job):
    worker, _, _ = job
    link = share(client, worker)
    client.post(f"{URL}/shares/{link['id']}/stop", headers=worker.headers)
    assert opened(client, link["token"]).json() == opened(client, "A" * 43).json()
    assert opened(client, "short").status_code == 422


def test_a_suspended_account_shows_nothing(client, job, db):
    worker, _, _ = job
    link = share(client, worker)
    db.execute(update(Profile).where(Profile.id == worker.id).values(account_status="suspended"))
    db.commit()
    assert error(opened(client, link["token"])) == (404, "passport_link_invalid")


# --------------------------------------------------------------------------- the worker keeps an overview
def test_the_worker_sees_how_often_a_link_was_opened(client, job):
    worker, _, _ = job
    link = share(client, worker)
    assert (link["views"], link["last_viewed_at"]) == (0, None)
    client.get(URL, headers=worker.headers)  # the own preview does not count
    for _ in range(3):
        opened(client, link["token"])
    listed = shares(client, worker)[0]
    assert listed["views"] == 3 and listed["last_viewed_at"] is not None
    assert "token" not in listed  # shown once, when the link is made


def test_the_database_keeps_only_a_fingerprint(client, job, db):
    worker, _, _ = job
    link = share(client, worker)
    stored = db.scalar(select(PassportShare))
    assert link["token"] not in {str(value) for value in vars(stored).values()}
    assert len(link["token"]) >= 43


def test_too_many_links_a_day(client, job):
    worker, _, _ = job
    for _ in range(30):
        share(client, worker)
    response = client.post(f"{URL}/shares", json=everything(client, worker), headers=worker.headers)
    assert response.status_code == 429


# --------------------------------------------------------------------------- who may do what
def test_other_people_cannot_make_or_stop_links(client, job, onboard, society_admin, agency):
    worker, employer, _ = job
    link = share(client, worker)
    for user in (employer, society_admin, agency()):
        assert client.get(URL, headers=user.headers).status_code == 403
        assert client.get(f"{URL}/shares", headers=user.headers).status_code == 403
        assert client.post(f"{URL}/shares", json={}, headers=user.headers).status_code == 403
        assert client.post(f"{URL}/shares/{link['id']}/stop", headers=user.headers).status_code == 403
    other = onboard("worker")
    assert client.post(f"{URL}/shares/{link['id']}/stop", headers=other.headers).status_code == 404
    assert shares(client, other) == []
    assert client.get(URL).status_code == 401
    assert opened(client, link["token"]).status_code == 200


@requires_postgres
@pytest.mark.parametrize("change", ["includes_salary = true", "expires_at = now() + interval '1 year'"])
def test_the_database_does_not_let_a_link_show_more_or_longer(client, job, db, change):
    worker, _, _ = job
    share(client, worker)
    with pytest.raises(DBAPIError):
        db.execute(text(f"update public.passport_shares set {change}"))
    db.rollback()
