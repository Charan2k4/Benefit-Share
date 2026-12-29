"""M7 - government schemes: the data file, who may suit what, applications, papers, privacy."""

import copy
import json
from datetime import timedelta

import pytest
from pydantic import ValidationError
from sqlalchemy import func, select

from app.core.dates import business_today
from app.models import (
    EligibilityAnswers,
    WelfareApplication,
    WelfareScheme,
    WelfareSchemeText,
    WorkerDocument,
)
from app.services import eligibility, scheme_loader
from app.services.scheme_loader import DATA_FILE

API = "/api/v1"
# Public bodies that run a scheme but have no .gov.in address: LIC, the pension
# regulator and its trust, State Bank of India, and the site of PM-SYM itself.
PUBLIC_BODIES = {"maandhan.in", "licindia.in", "www.pfrda.org.in", "npstrust.org.in", "sbi.bank.in"}
# A typical domestic worker: 34, earns 11,000, no PF, no income tax, has a bank account and a ration card.
LAKSHMI = {
    "age": 34,
    "gender": "woman",
    "monthly_income": 11000,
    "family_income": "up_to_3_lakh",
    "high_earner": True,
    "pays_income_tax": False,
    "has_pf_esi": False,
    "has_bank_account": True,
    "has_eshram": False,
    "has_ayushman": False,
    "has_ration_card": True,
    "has_gas": True,
    "lives_in_city": True,
    "owns_house": False,
    "expecting": "no",
    "young_daughter": True,
    "elder_70": False,
}


@pytest.fixture
def schemes(db):
    scheme_loader.load(db)


@pytest.fixture
def worker(onboard, schemes):
    return onboard("worker", full_name="Lakshmi Devi")


def answer(client, user, **answers):
    return client.put(f"{API}/worker/eligibility", json=answers, headers=user.headers)


def all_schemes(client, user, language="en"):
    response = client.get(f"{API}/schemes?language={language}", headers=user.headers)
    assert response.status_code == 200, response.text
    return response.json()


def matches(client, user):
    return {s["slug"]: s["match"] for s in all_schemes(client, user)}


def detail(client, user, slug, language="en"):
    response = client.get(f"{API}/schemes/{slug}?language={language}", headers=user.headers)
    assert response.status_code == 200, response.text
    return response.json()


def write_file(tmp_path, change):
    """A copy of the real data file with one change."""
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    change(data["schemes"])
    path = tmp_path / "schemes.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


# --------------------------------------------------------------------------- the data file
def test_every_scheme_names_its_official_sources():
    schemes = scheme_loader.read()
    assert len(schemes) >= 10
    for scheme in schemes:
        for url in [scheme.official_url, scheme.apply_url, *scheme.sources]:
            host = url.split("/")[2] if url else "none.gov.in"
            assert host.endswith((".gov.in", ".nic.in")) or host in PUBLIC_BODIES, url
        assert scheme.last_verified_on <= business_today() + timedelta(days=1)


@pytest.mark.parametrize(
    "change",
    [
        lambda s: s[0].update(official_url="http://eshram.gov.in"),  # not secure
        lambda s: s[0].update(official_url="https://eshram.example.com"),
        lambda s: s[0].update(sources=[]),
        lambda s: s[0].pop("last_verified_on"),
        lambda s: s[0]["texts"].pop("hi"),
        lambda s: s[0]["conditions"][0].pop("hi"),
        lambda s: s[0]["conditions"][0].update(rule={"q": "shoe_size", "min": 3}),
        lambda s: s[0]["conditions"][0].update(rule={"q": "age", "minimum": 3}),
        lambda s: s[0]["conditions"][0].update(rule={"q": "gender", "in": ["lady"]}),
        lambda s: s[0]["documents"][0].update(kind="horoscope"),
        lambda s: s[0].update(needs_check=True),  # without a text that says what to check
        lambda s: s.append(copy.deepcopy(s[0])),
    ],
)
def test_mistakes_in_the_file_are_found_before_anything_is_saved(db, tmp_path, change):
    with pytest.raises(ValidationError):
        scheme_loader.load(db, write_file(tmp_path, change))
    assert db.scalar(select(func.count()).select_from(WelfareScheme)) == 0


def test_loading_twice_changes_nothing(db):
    first = scheme_loader.load(db)
    before = {s.slug: s.id for s in db.scalars(select(WelfareScheme))}
    texts = db.scalar(select(func.count()).select_from(WelfareSchemeText))
    assert scheme_loader.load(db) == first == {"shown": len(before), "hidden": 0}
    assert {s.slug: s.id for s in db.scalars(select(WelfareScheme))} == before
    assert db.scalar(select(func.count()).select_from(WelfareSchemeText)) == texts == 2 * len(before)


def test_a_removed_scheme_is_hidden_but_not_deleted(client, worker, onboard, db, tmp_path):
    client.put(f"{API}/worker/schemes/pm-sym/application", json={"status": "applied"}, headers=worker.headers)
    other = onboard("worker")
    path = write_file(tmp_path, lambda s: s.remove(next(x for x in s if x["slug"] == "pm-sym")))
    assert scheme_loader.load(db, path)["hidden"] == 1
    # Whoever wrote down an application still finds it, everybody else does not see the scheme.
    assert "pm-sym" in matches(client, worker)
    assert "pm-sym" not in matches(client, other)
    assert scheme_loader.load(db)["hidden"] == 0  # back in the file: shown again
    assert "pm-sym" in matches(client, other)


# --------------------------------------------------------------------------- rules
@pytest.mark.parametrize(
    ("rule", "answers", "expected"),
    [
        ({"q": "age", "min": 18, "max": 40}, {"age": 18}, True),
        ({"q": "age", "min": 18, "max": 40}, {"age": 40}, True),
        ({"q": "age", "min": 18, "max": 40}, {"age": 41}, False),
        ({"q": "age", "min": 18, "max": 40}, {"age": 17}, False),
        ({"q": "age", "min": 18}, {"age": 90}, True),
        ({"q": "age", "min": 18, "max": 40, "unsure": [40]}, {"age": 40}, None),
        ({"q": "monthly_income", "max": 15000}, {"monthly_income": 0}, True),
        ({"q": "monthly_income", "max": 15000}, {"monthly_income": 15001}, False),
        ({"q": "has_gas", "is": False}, {"has_gas": False}, True),
        ({"q": "has_gas", "is": False}, {"has_gas": True}, False),
        ({"q": "has_gas", "is": False}, {}, None),
        ({"q": "gender", "in": ["woman"]}, {"gender": "man"}, False),
        (None, {"age": 20}, None),
        ({"any": [{"q": "has_gas", "is": True}, None]}, {"has_gas": True}, True),
        ({"any": [{"q": "has_gas", "is": True}, None]}, {"has_gas": False}, None),
        ({"any": [{"q": "has_gas", "is": True}, {"q": "age", "min": 60}]}, {"has_gas": False, "age": 20}, False),
    ],
)
def test_one_rule(rule, answers, expected):
    assert eligibility.fits(rule, answers) is expected


def test_the_result_never_promises_more_than_the_answers_say():
    rules = [{"q": "age", "min": 18}, {"q": "has_gas", "is": False}]
    assert eligibility.match(rules, None, {"age": 30, "has_gas": False}) == "suits"
    assert eligibility.match(rules, None, {"age": 30}) == "maybe"
    assert eligibility.match(rules, None, {"has_gas": True}) == "not_now"
    assert eligibility.match([*rules, None], None, {"age": 30, "has_gas": False}) == "maybe"
    assert eligibility.match(rules, {"q": "has_gas", "is": True}, {"has_gas": True}) == "have"


# --------------------------------------------------------------------------- questions and results
def test_without_answers_nothing_is_recommended(client, worker):
    empty = client.get(f"{API}/worker/eligibility", headers=worker.headers).json()
    assert empty["answered_at"] is None and set(empty["answers"].values()) == {None}
    assert set(matches(client, worker).values()) == {None}


def test_a_typical_worker_sees_what_may_suit(client, worker):
    assert answer(client, worker, **LAKSHMI).status_code == 200
    found = matches(client, worker)
    assert found["pm-sym"] == found["e-shram"] == found["accident-insurance"] == found["life-insurance"] == "suits"
    assert found["atal-pension"] == found["ration-card"] == found["daughter-savings"] == found["own-home"] == "suits"
    # The government's list is from 2011: only the worker can look it up.
    assert found["ayushman-bharat"] == "maybe"
    assert found["jan-dhan"] == found["cooking-gas"] == "have"
    assert found["mother-and-baby"] == "not_now"
    order = [s["match"] for s in all_schemes(client, worker)]
    assert order == sorted(order, key=["suits", "maybe", "have", "not_now"].index)


@pytest.mark.parametrize(
    ("changes", "slug", "expected"),
    [
        ({"age": 41}, "pm-sym", "not_now"),
        ({"age": 40}, "pm-sym", "suits"),
        ({"monthly_income": 15000}, "pm-sym", "suits"),
        ({"monthly_income": 15001}, "pm-sym", "not_now"),
        ({"has_pf_esi": True}, "pm-sym", "not_now"),
        ({"age": 40}, "atal-pension", "maybe"),
        ({"pays_income_tax": True}, "atal-pension", "not_now"),
        ({"age": 51}, "life-insurance", "not_now"),
        ({"age": 51}, "accident-insurance", "suits"),
        ({"age": 71}, "accident-insurance", "not_now"),
        ({"has_bank_account": False}, "accident-insurance", "not_now"),
        ({"has_bank_account": False}, "jan-dhan", "suits"),
        ({"elder_70": True}, "ayushman-bharat", "suits"),
        ({"has_ayushman": True}, "ayushman-bharat", "have"),
        ({"has_eshram": True}, "e-shram", "have"),
        ({"expecting": "first_child"}, "mother-and-baby", "suits"),
        ({"expecting": "first_child", "age": 18}, "mother-and-baby", "maybe"),
        ({"young_daughter": False}, "daughter-savings", "not_now"),
        ({"has_gas": False, "high_earner": False}, "cooking-gas", "maybe"),
        ({"has_gas": False, "high_earner": True}, "cooking-gas", "not_now"),
        ({"has_gas": False, "high_earner": False, "gender": "man"}, "cooking-gas", "not_now"),
        ({"owns_house": True}, "own-home", "not_now"),
        ({"family_income": "up_to_8_lakh"}, "own-home", "maybe"),
    ],
)
def test_answers_decide_the_result(client, worker, changes, slug, expected):
    answer(client, worker, **{**LAKSHMI, **changes})
    assert matches(client, worker)[slug] == expected


def test_not_now_says_why_in_the_language_of_the_worker(client, worker):
    answer(client, worker, **{**LAKSHMI, "age": 45})
    english = next(s for s in all_schemes(client, worker) if s["slug"] == "pm-sym")
    hindi = next(s for s in all_schemes(client, worker, "hi") if s["slug"] == "pm-sym")
    assert english["reason"] == "You are 18 to 40 years old when you join."
    assert hindi["reason"].startswith("जुड़ते समय")
    assert all(s["reason"] is None for s in all_schemes(client, worker) if s["match"] in ("suits", "have"))


def test_a_few_answers_are_enough_and_what_is_not_answered_stays_unknown(client, worker):
    """Somebody stops after the first questions. Nothing is guessed, and a missing answer is never a "no"."""
    answer(client, worker, age=34, monthly_income=9000, has_bank_account=True)
    schemes = {s["slug"]: s for s in all_schemes(client, worker)}
    saved = client.get("/api/v1/worker/eligibility", headers=worker.headers).json()["answers"]
    assert {key for key, value in saved.items() if value is not None} == {"age", "monthly_income", "has_bank_account"}
    pension = schemes["pm-sym"]
    assert pension["match"] == "maybe"
    detail = client.get("/api/v1/worker/schemes/pm-sym", headers=worker.headers)
    detail = detail if detail.status_code == 200 else client.get("/api/v1/schemes/pm-sym", headers=worker.headers)
    unknown = [c["text"] for c in detail.json()["conditions"] if c["fits"] is None]
    # The list names a condition the worker still has to look at.
    assert pension["reason"] == unknown[0]
    assert schemes["mother-and-baby"]["match"] == "maybe"


def test_answers_can_be_changed_and_deleted(client, worker, db):
    answer(client, worker, age=34, gender="woman")
    assert answer(client, worker, age=35).json()["answers"]["gender"] is None  # the form is saved as a whole
    assert db.scalar(select(EligibilityAnswers.answers)) == {"age": 35}
    assert client.delete(f"{API}/worker/eligibility", headers=worker.headers).status_code == 204
    assert client.delete(f"{API}/worker/eligibility", headers=worker.headers).status_code == 204
    assert db.scalar(select(func.count()).select_from(EligibilityAnswers)) == 0
    assert set(matches(client, worker).values()) == {None}


@pytest.mark.parametrize(
    "wrong", [{"age": 5}, {"age": "old"}, {"gender": "x"}, {"monthly_income": -1}, {"aadhaar_number": "1234"}]
)
def test_wrong_answers_are_refused(client, worker, wrong):
    assert answer(client, worker, **wrong).status_code == 422


def test_income_is_suggested_from_the_agreed_salaries(client, worker, onboard, connect):
    assert client.get(f"{API}/worker/eligibility", headers=worker.headers).json()["income_in_app"] is None
    connect(worker, onboard("employer"), salary=6000)
    connect(worker, onboard("employer"), salary=4500)
    connect(worker, onboard("employer"))  # no salary agreed yet
    assert client.get(f"{API}/worker/eligibility", headers=worker.headers).json()["income_in_app"] == 10500


# --------------------------------------------------------------------------- one scheme
def test_scheme_page_shows_everything_the_specification_asks_for(client, worker):
    answer(client, worker, **LAKSHMI)
    page = detail(client, worker, "pm-sym")
    for field in ("name", "official_name", "purpose", "benefits", "conditions", "documents", "steps", "phones"):
        assert page[field], field
    assert page["official_url"] == "https://maandhan.in"
    assert page["last_verified_on"] == "2026-12-24"
    assert [c["fits"] for c in page["conditions"]] == [True, True, True, True]
    assert page["needs_check"] is False and page["check_note"] is None


def test_scheme_page_in_hindi(client, worker):
    page = detail(client, worker, "pm-sym", "hi")
    assert page["language"] == "hi"
    assert page["name"] != detail(client, worker, "pm-sym")["name"]


def test_a_language_without_translation_yet_falls_back_to_english(client, worker):
    page = detail(client, worker, "pm-sym", "te")
    assert page["language"] == "en"
    assert page["name"] == detail(client, worker, "pm-sym")["name"]


def test_facts_that_could_not_be_confirmed_are_marked(client, worker):
    page = detail(client, worker, "cooking-gas")
    assert page["needs_check"] is True and page["check_note"]


def test_old_facts_ask_for_a_new_check(client, worker, clock):
    assert detail(client, worker, "pm-sym")["needs_check"] is False
    clock(business_today() + timedelta(days=200))
    assert detail(client, worker, "pm-sym")["needs_check"] is True


@pytest.mark.parametrize("slug", ["no-such-scheme", "x" * 60])
def test_unknown_scheme(client, worker, slug):
    response = client.get(f"{API}/schemes/{slug}", headers=worker.headers)
    assert (response.status_code, response.json()["error"]["code"]) == (404, "scheme_not_found")


# --------------------------------------------------------------------------- applications
def save_application(client, user, slug="pm-sym", **body):
    return client.put(f"{API}/worker/schemes/{slug}/application", json=body, headers=user.headers)


def test_the_worker_keeps_track_of_an_application(client, worker, db):
    today = business_today().isoformat()
    assert save_application(client, worker, status="planned").json()["status"] == "planned"
    saved = save_application(client, worker, status="applied", applied_on=today, note="CSC centre, form 12").json()
    assert (saved["applied_on"], saved["note"]) == (today, "CSC centre, form 12")
    save_application(client, worker, status="approved", applied_on=today)
    assert detail(client, worker, "pm-sym")["application"]["status"] == "approved"
    assert db.scalar(select(func.count()).select_from(WelfareApplication)) == 1  # one note per scheme
    assert client.delete(f"{API}/worker/schemes/pm-sym/application", headers=worker.headers).status_code == 204
    assert detail(client, worker, "pm-sym")["application"] is None


def test_application_dates(client, worker):
    late = (business_today() + timedelta(days=3)).isoformat()
    response = save_application(client, worker, status="applied", applied_on=late)
    assert (response.status_code, response.json()["error"]["code"]) == (422, "future_date")
    # "I want to apply" has no date.
    planned = save_application(client, worker, status="planned", applied_on=business_today().isoformat())
    assert planned.json()["applied_on"] is None
    assert save_application(client, worker, status="granted").status_code == 422
    assert save_application(client, worker, slug="nothing-here", status="planned").status_code == 404


# --------------------------------------------------------------------------- papers
def test_papers_the_worker_has(client, worker, db):
    url = f"{API}/worker/documents"
    assert client.get(url, headers=worker.headers).json() == []
    assert client.put(f"{url}/aadhaar", json={}, headers=worker.headers).status_code == 200
    client.put(f"{url}/aadhaar", json={}, headers=worker.headers)
    assert client.get(url, headers=worker.headers).json() == [{"kind": "aadhaar", "valid_until": None}]
    papers = {d["kind"]: d["have"] for d in detail(client, worker, "pm-sym")["documents"]}
    assert papers == {"aadhaar": True, "bank_passbook": False}
    assert client.delete(f"{url}/aadhaar", headers=worker.headers).status_code == 204
    assert client.delete(f"{url}/aadhaar", headers=worker.headers).status_code == 204
    assert db.scalar(select(func.count()).select_from(WorkerDocument)) == 0


def test_an_expired_paper_does_not_count(client, worker):
    url = f"{API}/worker/documents/income_certificate"
    today = business_today()

    def has_it():
        papers = detail(client, worker, "own-home")["documents"]
        return next(d["have"] for d in papers if d["kind"] == "income_certificate")

    client.put(url, json={"valid_until": today.isoformat()}, headers=worker.headers)
    assert has_it() is True
    client.put(url, json={"valid_until": (today - timedelta(days=1)).isoformat()}, headers=worker.headers)
    assert has_it() is False


@pytest.mark.parametrize("body", [{"number": "1234 5678 9012"}, {"file": "data:image/png;base64,AAAA"}])
def test_numbers_and_copies_of_papers_are_not_accepted(client, worker, body):
    response = client.put(f"{API}/worker/documents/aadhaar", json=body, headers=worker.headers)
    assert response.status_code == 422
    assert client.put(f"{API}/worker/documents/passport_scan", json={}, headers=worker.headers).status_code == 422


# --------------------------------------------------------------------------- privacy
def test_other_workers_answers_and_applications_stay_apart(client, worker, onboard):
    other = onboard("worker")
    answer(client, worker, **LAKSHMI)
    save_application(client, worker, status="applied")
    client.put(f"{API}/worker/documents/aadhaar", json={}, headers=worker.headers)
    page = detail(client, other, "pm-sym")
    assert page["match"] is None and page["application"] is None
    assert not any(d["have"] for d in page["documents"])
    assert client.get(f"{API}/worker/eligibility", headers=other.headers).json()["answered_at"] is None
    assert client.get(f"{API}/worker/documents", headers=other.headers).json() == []


@pytest.mark.parametrize("role", ["employer", "society_admin", "agency"])
def test_other_roles_read_schemes_but_nothing_about_workers(client, worker, role, request):
    answer(client, worker, **LAKSHMI)
    save_application(client, worker, status="applied")
    if role == "employer":
        user = request.getfixturevalue("onboard")("employer")
    elif role == "agency":
        user = request.getfixturevalue("agency")()
    else:
        user = request.getfixturevalue("society_admin")
    page = detail(client, user, "pm-sym")
    assert page["match"] is None and page["application"] is None and page["reason"] is None
    for method, path in [
        ("get", "/worker/eligibility"),
        ("put", "/worker/eligibility"),
        ("delete", "/worker/eligibility"),
        ("put", "/worker/schemes/pm-sym/application"),
        ("delete", "/worker/schemes/pm-sym/application"),
        ("get", "/worker/documents"),
        ("put", "/worker/documents/aadhaar"),
        ("delete", "/worker/documents/aadhaar"),
    ]:
        body = {"json": {"status": "planned"} if "schemes" in path else {}} if method == "put" else {}
        response = getattr(client, method)(f"{API}{path}", headers=user.headers, **body)
        assert response.status_code == 403, (method, path)


def test_schemes_need_a_login(client, schemes):
    assert client.get(f"{API}/schemes").status_code == 401
    assert client.get(f"{API}/schemes/pm-sym").status_code == 401
