"""Phone logins, number changes, lost numbers, and applications to join."""

import uuid

import httpx
import pytest
from pydantic import SecretStr

from app import cli
from app.core.config import get_settings
from app.core.errors import AppError, ConflictError, ServiceUnavailableError
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import AuditLog, OrganisationApplication, Profile, Society, SocietyMember
from app.services import applications, recovery
from tests.conftest import AGENCY_APPLICATION, PROFILE_DEFAULTS, new_phone, notification_codes

API = "/api/v1"
APPLY = f"{API}/onboarding/application"
RECOVER = f"{API}/onboarding/recovery"

SOCIETY_APPLICATION = {
    "kind": "society",
    "applicant_name": "Anita Shah",
    "contact_phone": "98765 43210",
    "organisation_name": "Palm Residency",
    "address": "Road 12, Banjara Hills",
    "city": "Hyderabad",
    "state": "Telangana",
}


def me(client, user):
    return client.get(f"{API}/me", headers=user.headers).json()


# --------------------------------------------------------------------------- login details stay in step
def test_new_number_replaces_the_old_one_only_after_the_code(client, onboard, change_login, db):
    worker = onboard("worker")
    refused = client.patch(f"{API}/me/profile", json={"phone": "+919811111111"}, headers=worker.headers)
    assert refused.status_code == 422
    assert refused.json()["error"]["code"] == "phone_needs_code"
    assert me(client, worker)["profile"]["phone"] == worker.phone

    change_login(worker, phone="+919811111111")  # the SMS code for the new number was entered
    profile = me(client, worker)["profile"]
    assert (profile["phone"], profile["phone_verified"]) == ("+919811111111", True)
    assert "phone_changed" in notification_codes(client, worker)
    assert db.query(AuditLog).filter_by(action="phone_changed", actor_id=worker.id).count() == 1


def test_email_account_from_before_can_add_a_number(client, make_user, change_login, db):
    """Workers who joined with an email keep their account and add a confirmed number."""
    user = make_user("lakshmi@example.com")
    db.add(Profile(id=user.id, full_name="Lakshmi", email=user.email, role="worker", phone="9876543210"))
    db.commit()
    before = me(client, user)["profile"]
    assert (before["phone"], before["phone_verified"]) == ("9876543210", False)
    change_login(user, phone="+919876543210")
    after = me(client, user)["profile"]
    assert (after["phone"], after["phone_verified"], after["email"]) == ("+919876543210", True, "lakshmi@example.com")


def test_backup_email_is_copied_after_it_is_confirmed(client, onboard, change_login):
    worker = onboard("worker")
    assert me(client, worker)["profile"]["email"] is None
    change_login(worker, email="backup@example.com")
    assert me(client, worker)["profile"]["email"] == "backup@example.com"


def test_number_that_moved_to_another_person(client, onboard, change_login):
    """The first owner took a new number; somebody else now signs in with the old one."""
    first, second = onboard("worker"), onboard("worker")
    old_number = first.phone
    change_login(first, phone="+919822222222")
    change_login(second, phone=old_number)
    assert me(client, second)["profile"]["phone"] == old_number
    assert me(client, first)["profile"]["phone"] == "+919822222222"


def test_employer_who_confirmed_a_number_cannot_just_type_a_new_one(client, onboard, change_login):
    employer = onboard("employer")
    change_login(employer, phone="+919833333333")
    assert me(client, employer)["profile"]["phone_verified"] is True
    refused = client.patch(f"{API}/me/profile", json={"phone": "+919844444444"}, headers=employer.headers)
    assert refused.json()["error"]["code"] == "phone_needs_code"
    # Saving the form with the same number is fine.
    same = client.patch(
        f"{API}/me/profile", json={"phone": "+919833333333", "full_name": "New Name"}, headers=employer.headers
    )
    assert same.status_code == 200


# --------------------------------------------------------------------------- societies and agencies apply
def test_application_gives_no_access_until_approved(client, make_user, db):
    user = make_user("asha@example.com")
    sent = client.post(APPLY, json=AGENCY_APPLICATION, headers=user.headers)
    assert sent.status_code == 201, sent.text
    assert sent.json()["status"] == "pending"
    state = me(client, user)
    assert state["has_profile"] is False
    assert state["application"]["organisation_name"] == "Helping Hands Staffing"
    assert client.get(f"{API}/agency/dashboard", headers=user.headers).status_code == 403
    assert client.post(APPLY, json=AGENCY_APPLICATION, headers=user.headers).json()["error"]["code"] == (
        "application_pending"
    )

    profile = applications.approve(db, uuid.UUID(sent.json()["id"]))
    assert (profile.role, profile.email) == ("staffing_agency", "asha@example.com")
    state = me(client, user)
    assert state["profile"]["role"] == "staffing_agency"
    agency = client.get(f"{API}/agency/profile", headers=user.headers).json()
    assert agency["company_name"] == "Helping Hands Staffing"
    assert agency["contact_person"] == "Asha Verma"
    assert agency["contact_phone"] == "+914012345678"
    assert agency["service_areas"] == ["Gachibowli", "Madhapur"]
    assert agency["gst_number"] == "36ABCDE1234F1Z5"
    assert notification_codes(client, user) == ["application_approved"]


def earlier_society_application(db, user, **changes) -> uuid.UUID:
    """From the time when societies could still ask to join."""
    fields = {**SOCIETY_APPLICATION, "contact_phone": "+919876543210", **changes}
    item = OrganisationApplication(user_id=user.id, applicant_email=user.email, **fields)
    db.add(item)
    db.commit()
    return item.id


def test_a_society_joins_by_invitation_only(client, make_user, db):
    user = make_user("anita@example.com")
    refused = client.post(APPLY, json=SOCIETY_APPLICATION, headers=user.headers)
    assert (refused.status_code, refused.json()["error"]["code"]) == (403, "society_by_invitation")
    assert db.query(OrganisationApplication).count() == 0


def test_an_earlier_society_application_can_still_be_approved(client, make_user, db):
    user = make_user("anita@example.com")
    application_id = earlier_society_application(db, user)
    assert me(client, user)["application"]["status"] == "pending"
    applications.approve(db, application_id)
    society = client.get(f"{API}/society/profile", headers=user.headers).json()
    assert society["society_name"] == "Palm Residency"
    member = db.query(SocietyMember).filter_by(user_id=user.id).one()
    assert (member.membership_role, member.status) == ("admin", "active")


def test_rejected_applicant_reads_the_reason_and_can_apply_again(client, make_user, db):
    user = make_user()
    sent = client.post(APPLY, json=AGENCY_APPLICATION, headers=user.headers).json()
    applications.reject(db, uuid.UUID(sent["id"]), "Please send your GST number.")
    state = me(client, user)["application"]
    assert (state["status"], state["decision_note"]) == ("rejected", "Please send your GST number.")
    with pytest.raises(ConflictError):
        applications.approve(db, uuid.UUID(sent["id"]))
    assert client.post(APPLY, json=AGENCY_APPLICATION, headers=user.headers).status_code == 201


def test_applicant_can_take_the_application_back(client, make_user):
    user = make_user()
    client.post(APPLY, json=AGENCY_APPLICATION, headers=user.headers)
    assert client.post(f"{APPLY}/withdraw", headers=user.headers).status_code == 204
    assert me(client, user)["application"] is None
    assert client.post(f"{APPLY}/withdraw", headers=user.headers).status_code == 404


def test_second_society_with_the_same_name_is_not_created(client, make_user, db, society):
    user = make_user()
    application_id = earlier_society_application(db, user, organisation_name=society.society_name, city=society.city)
    with pytest.raises(ConflictError):
        applications.approve(db, application_id)
    db.expire_all()
    assert db.query(Society).count() == 1
    assert me(client, user)["application"]["status"] == "pending"


@pytest.mark.parametrize(
    ("change", "status"),
    [
        ({"kind": "admin"}, 422),
        ({"role": "staffing_agency"}, 422),
        ({"status": "approved"}, 422),
        ({"gst_number": "12345"}, 422),
        ({"gst_number": ""}, 201),
        ({"kind": "society"}, 403),  # societies are invited
        ({"organisation_name": "x"}, 422),
    ],
)
def test_application_form_rules(client, make_user, change, status):
    response = client.post(APPLY, json={**AGENCY_APPLICATION, **change}, headers=make_user().headers)
    assert response.status_code == status, response.text


def test_application_needs_a_confirmed_email_and_no_account(client, make_user, onboard):
    for user in (make_user(confirmed=False), make_user(phone=new_phone())):
        refused = client.post(APPLY, json=AGENCY_APPLICATION, headers=user.headers)
        assert refused.json()["error"]["code"] == "email_not_verified"
    employer = onboard("employer")
    assert client.post(APPLY, json=AGENCY_APPLICATION, headers=employer.headers).json()["error"]["code"] == (
        "profile_exists"
    )


def test_operator_commands(client, make_user, engine, capsys):
    first, second = make_user("one@example.com"), make_user("two@example.com")
    sent = client.post(APPLY, json=AGENCY_APPLICATION, headers=first.headers).json()
    other = client.post(APPLY, json={**AGENCY_APPLICATION, "organisation_name": "Other"}, headers=second.headers).json()
    assert cli.main(["list-applications"]) == 0
    listing = capsys.readouterr().out
    assert "Helping Hands Staffing" in listing and "one@example.com" in listing and "36ABCDE1234F1Z5" in listing
    assert cli.main(["approve-application", "--id", sent["id"]]) == 0
    assert "staffing agency" in capsys.readouterr().out
    assert cli.main(["reject-application", "--id", other["id"], "--reason", "Not enough details"]) == 0
    assert cli.main(["approve-application", "--id", other["id"]]) == 2
    assert "already rejected" in capsys.readouterr().err
    assert me(client, first)["profile"]["role"] == "staffing_agency"


# --------------------------------------------------------------------------- lost number
class FakeSupabase:
    """Records the admin calls instead of sending them."""

    def __init__(self, status: int = 200) -> None:
        self.calls: list[tuple[str, str, str]] = []
        self.status = status

    def admin(self) -> SupabaseAdmin:
        def handler(request: httpx.Request) -> httpx.Response:
            assert request.headers["apikey"] == "test-secret"
            self.calls.append((request.method, request.url.path, request.content.decode()))
            return httpx.Response(self.status, json={})

        settings = get_settings().model_copy(update={"supabase_secret_key": SecretStr("test-secret")})
        return SupabaseAdmin(settings, httpx.Client(transport=httpx.MockTransport(handler)))


@pytest.fixture
def lost_number(client, onboard, make_user):
    """A worker with an account, and the same person signed in with a new number."""
    old = onboard("worker", full_name="Lakshmi Devi")
    new = make_user(phone=new_phone())
    body = {"full_name": "Lakshmi Devi", "old_phone": old.phone, "details": "I work for Ravi in Flat 402"}
    sent = client.post(RECOVER, json=body, headers=new.headers)
    assert sent.status_code == 201, sent.text
    return old, new, uuid.UUID(sent.json()["id"])


def test_operator_moves_the_account_to_the_new_number(client, lost_number, db):
    old, new, request_id = lost_number
    assert me(client, new)["recovery"]["status"] == "pending"
    supabase = FakeSupabase()
    recovery.approve(db, request_id, supabase.admin())
    assert [(method, path.rsplit("/", 1)[-1]) for method, path, _ in supabase.calls] == [
        ("DELETE", str(new.id)),
        ("PUT", str(old.id)),
    ]
    assert new.phone.lstrip("+") in supabase.calls[1][2]
    db.expire_all()
    profile = db.get(Profile, old.id)
    assert (profile.phone, profile.phone_verified) == (new.phone, True)
    assert db.query(AuditLog).filter_by(action="account_recovered", entity_id=old.id).count() == 1


def test_nothing_changes_when_supabase_refuses(lost_number, db):
    old, _, request_id = lost_number
    with pytest.raises(ServiceUnavailableError):
        recovery.approve(db, request_id, FakeSupabase(status=500).admin())
    db.rollback()
    db.expire_all()
    assert db.get(Profile, old.id).phone == old.phone


def test_knowing_a_number_gives_nothing(client, lost_number):
    """Asking for an account neither opens it nor shows whether it exists."""
    _, new, _ = lost_number
    assert me(client, new)["has_profile"] is False
    assert client.get(f"{API}/worker/dashboard", headers=new.headers).status_code == 403


def test_answer_is_the_same_for_a_number_without_an_account(client, make_user):
    body = {"full_name": "Somebody", "old_phone": "+919700000000"}
    response = client.post(RECOVER, json=body, headers=make_user(phone=new_phone()).headers)
    assert response.status_code == 201
    assert set(response.json()) == {"id", "status", "old_phone", "decision_note", "created_at"}


def test_recovery_needs_a_confirmed_new_number(client, make_user):
    body = {"full_name": "Somebody", "old_phone": "+919700000000"}
    response = client.post(RECOVER, json=body, headers=make_user("mail@example.com").headers)
    assert response.json()["error"]["code"] == "phone_not_verified"


def test_starting_a_new_account_takes_the_request_back(client, lost_number, db):
    _, new, request_id = lost_number
    joined = client.post(f"{API}/onboarding", json={**PROFILE_DEFAULTS, "account_type": "worker"}, headers=new.headers)
    assert joined.status_code == 201
    with pytest.raises(ConflictError):
        recovery.approve(db, request_id, FakeSupabase().admin())


def test_operator_must_confirm_the_identity_check(client, lost_number, capsys):
    old, _, request_id = lost_number
    assert cli.main(["list-recoveries"]) == 0
    assert old.phone in capsys.readouterr().out
    assert cli.main(["approve-recovery", "--id", str(request_id)]) == 2
    assert "make sure this really is the account owner" in capsys.readouterr().err
    # Without the secret key the command explains what is missing and changes nothing.
    assert cli.main(["approve-recovery", "--id", str(request_id), "--identity-checked"]) == 2
    assert "SUPABASE_SECRET_KEY" in capsys.readouterr().err
    assert cli.main(["reject-recovery", "--id", str(request_id), "--reason", "Could not reach you"]) == 0


def test_admin_client_refuses_to_start_without_a_key():
    with pytest.raises(AppError):
        SupabaseAdmin(get_settings())
