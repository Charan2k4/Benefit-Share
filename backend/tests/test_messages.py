"""WhatsApp messages and SMS, preferences, delivery reports and reminders.

No test talks to WhatsApp or Twilio: `Outbox` stands in for the provider."""

import hashlib
import hmac
import json
import re
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select, update
from sqlalchemy.exc import DBAPIError, IntegrityError

from app.core.config import get_settings
from app.core.constants import MessageChannel
from app.core.dates import add_months, at_business_time, month_end
from app.integrations.messages import SendResult, StatusUpdate
from app.integrations.sms import SmsClient
from app.integrations.whatsapp import WhatsAppClient
from app.models import Employment, MessageDelivery, Notification
from app.services import messaging, reminders
from app.services.message_templates import TEMPLATES, render, template_name
from app.services.notifications import notify
from tests.conftest import notification_codes, requires_postgres, this_month

API = "/api/v1"


class Outbox:
    """Answers like WhatsApp or Twilio: a message id, or an error."""

    def __init__(self, *errors: SendResult, prefix: str = "wamid") -> None:
        self.sent: list[messaging.Outgoing] = []
        self._errors = list(errors)
        self._prefix = prefix

    def __call__(self, message: messaging.Outgoing) -> SendResult:
        if self._errors:
            return self._errors.pop(0)
        self.sent.append(message)
        return SendResult(message_id=f"{self._prefix}.{len(self.sent)}")


def send(db, outbox: Outbox, channel: MessageChannel = MessageChannel.WHATSAPP) -> dict[str, int]:
    return messaging.send_queued(db, {channel: outbox})


def want(client, user, **overrides):
    body = {"whatsapp_on": True, **overrides}
    return client.put(f"{API}/notifications/preferences", json=body, headers=user.headers)


def deliveries(db) -> list[MessageDelivery]:
    db.expire_all()
    return list(db.scalars(select(MessageDelivery).order_by(MessageDelivery.created_at)))


def approved(db, user) -> None:
    notify(db, user.id, "connection_approved", {"employer_name": "Ravi Kumar"}, "/worker/work")
    db.commit()


# --------------------------------------------------------------------------- templates
def test_templates_follow_the_rules_of_whatsapp():
    for code, template in TEMPLATES.items():
        assert re.fullmatch(r"[a-z0-9_]{1,512}", template_name(code))
        assert template.topic in {"work", "money", "leave", "help"}
        for text in (template.en, template.hi):
            assert len(text) <= 1024
            assert [int(n) for n in re.findall(r"\{\{(\d+)\}\}", text)] == list(range(1, len(template.params) + 1))
            assert not text.startswith("{{") and not text.endswith("}}")


def test_values_are_written_for_people():
    params = {"employer_name": "Ravi\nKumar", "month": "2026-12", "from_date": "2026-12-05"}
    assert "from December 2026" in render("salary_set", params, "en")
    assert "दिसंबर 2026" in render("salary_set", params, "hi")
    assert "Ravi Kumar changed your working times from 5 December 2026" in render("schedule_changed", params, "en")


# --------------------------------------------------------------------------- preferences
def test_whatsapp_is_off_until_the_user_says_yes(client, db, onboard, whatsapp):
    whatsapp()
    worker = onboard("worker")
    before = client.get(f"{API}/notifications/preferences", headers=worker.headers).json()
    assert before["whatsapp_available"] is True and before["whatsapp_on"] is False
    approved(db, worker)
    assert deliveries(db) == []
    assert want(client, worker).json()["whatsapp_on"] is True
    approved(db, worker)
    assert [d.template for d in deliveries(db)] == ["benefitshare_connection_approved"]


def test_the_app_hides_the_option_when_whatsapp_is_not_set_up(client, onboard):
    answer = client.get(f"{API}/notifications/preferences", headers=onboard("worker").headers).json()
    assert answer["whatsapp_available"] is False


def test_only_a_verified_number_gets_messages(client, onboard, whatsapp):
    whatsapp()
    employer = onboard("employer", phone="9876543210")  # typed in, never confirmed
    refused = want(client, employer)
    assert refused.status_code == 422 and refused.json()["error"]["code"] == "phone_not_verified"


def test_each_topic_can_be_switched_off(client, db, onboard, whatsapp):
    whatsapp()
    worker = onboard("worker")
    want(client, worker, work=False)
    approved(db, worker)
    assert deliveries(db) == []


# --------------------------------------------------------------------------- sending
def test_a_message_counts_as_sent_only_with_an_id_from_whatsapp(client, db, onboard, whatsapp):
    whatsapp()
    worker = onboard("worker", preferred_language="hi")
    want(client, worker)
    approved(db, worker)
    assert deliveries(db)[0].status == "queued"
    outbox = Outbox()
    assert send(db, outbox) == {"sent": 1}
    assert outbox.sent == [
        messaging.Outgoing(
            to=worker.phone, code="connection_approved", params={"employer_name": "Ravi Kumar"}, language="hi"
        )
    ]
    delivery = deliveries(db)[0]
    assert (delivery.status, delivery.provider_message_id) == ("sent", "wamid.1")
    assert send(db, outbox) == {}  # never twice


def test_test_mode_never_claims_that_something_was_sent(client, db, onboard, whatsapp):
    whatsapp("dry-run")
    worker = onboard("worker")
    want(client, worker)
    approved(db, worker)
    assert messaging.send_queued(db) == {"simulated": 1}
    delivery = deliveries(db)[0]
    assert (delivery.status, delivery.sent_at, delivery.provider_message_id) == ("simulated", None, None)


def test_temporary_problems_are_tried_again_and_final_ones_are_not(client, db, onboard, whatsapp):
    whatsapp()
    worker = onboard("worker")
    want(client, worker)
    approved(db, worker)
    assert send(db, Outbox(SendResult(error_code="http_503", retry=True))) == {"queued": 1}
    assert send(db, Outbox()) == {}  # waits before the next try
    db.execute(update(MessageDelivery).values(next_attempt_at=datetime.now(UTC) - timedelta(minutes=1)))
    db.commit()
    assert send(db, Outbox(SendResult(error_code="132001"))) == {"failed": 1}
    delivery = deliveries(db)[0]
    assert (delivery.status, delivery.error_code, delivery.attempts) == ("failed", "132001", 2)


def test_saying_no_also_stops_messages_that_are_waiting(client, db, onboard, whatsapp):
    whatsapp()
    worker = onboard("worker")
    want(client, worker)
    approved(db, worker)
    want(client, worker, whatsapp_on=False)
    outbox = Outbox()
    assert send(db, outbox) == {"skipped": 1}
    assert outbox.sent == []


def test_live_mode_without_settings_sends_nothing(client, db, onboard, whatsapp, monkeypatch):
    whatsapp()
    worker = onboard("worker")
    want(client, worker)
    approved(db, worker)
    monkeypatch.setattr(get_settings(), "whatsapp_access_token", SecretStr(""))
    assert messaging.send_queued(db) == {}
    assert deliveries(db)[0].status == "queued"


def test_the_client_speaks_the_format_of_the_cloud_api(whatsapp):
    whatsapp()
    seen = {}

    def answer(request: httpx.Request) -> httpx.Response:
        seen.update(url=str(request.url), auth=request.headers["Authorization"], body=json.loads(request.content))
        return httpx.Response(200, json={"messages": [{"id": "wamid.X", "message_status": "accepted"}]})

    client = WhatsAppClient(get_settings(), httpx.Client(transport=httpx.MockTransport(answer)))
    result = client.send_template(to="+919876543210", template="t", language="en", values=["Ravi"])
    assert result.message_id == "wamid.X"
    assert seen["url"] == "https://graph.facebook.com/v27.0/12345/messages"
    assert seen["auth"] == "Bearer test-whatsapp_access_token"
    assert seen["body"]["template"] == {
        "name": "t",
        "language": {"code": "en"},
        "components": [{"type": "body", "parameters": [{"type": "text", "text": "Ravi"}]}],
    }
    client.send_template(to="+919876543210", template="t", language="en", values=[])
    assert seen["body"]["template"] == {"name": "t", "language": {"code": "en"}}


@pytest.mark.parametrize(
    ("response", "expected"),
    [
        (httpx.Response(400, json={"error": {"code": 131026}}), SendResult(error_code="131026")),
        (httpx.Response(429, json={"error": {"code": 130429}}), SendResult(error_code="130429", retry=True)),
        (httpx.Response(502, text="Bad gateway"), SendResult(error_code="http_502", retry=True)),
        (httpx.Response(200, json={}), SendResult(error_code="no_message_id")),
    ],
)
def test_answers_that_are_not_a_success(whatsapp, response, expected):
    whatsapp()
    client = WhatsAppClient(get_settings(), httpx.Client(transport=httpx.MockTransport(lambda _: response)))
    assert client.send_template(to="+919876543210", template="t", language="en", values=[]) == expected


def test_no_network_is_a_temporary_problem(whatsapp):
    whatsapp()

    def fail(request):
        raise httpx.ConnectError("offline", request=request)

    client = WhatsAppClient(get_settings(), httpx.Client(transport=httpx.MockTransport(fail)))
    assert client.send_template(to="+919876543210", template="t", language="en", values=[]).retry is True


# --------------------------------------------------------------------------- reports from WhatsApp
def report(client, value: dict, *, secret: str = "test-whatsapp_app_secret"):  # noqa: S107
    body = json.dumps({"object": "whatsapp_business_account", "entry": [{"changes": [{"value": value}]}]}).encode()
    signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return client.post(
        f"{API}/webhooks/whatsapp",
        content=body,
        headers={"X-Hub-Signature-256": f"sha256={signature}", "Content-Type": "application/json"},
    )


@pytest.fixture
def sent_message(client, db, onboard, whatsapp):
    whatsapp()
    worker = onboard("worker")
    want(client, worker)
    approved(db, worker)
    send(db, Outbox())
    return worker


def status(name: str, **extra) -> dict:
    return {"statuses": [{"id": "wamid.1", "status": name, "recipient_id": "919876543210", **extra}]}


def test_delivery_reports_only_move_forward(client, db, sent_message):
    assert report(client, status("read")).status_code == 200
    assert deliveries(db)[0].status == "read"
    report(client, status("delivered"))  # arrives late
    assert deliveries(db)[0].status == "read"


def test_a_failed_delivery_is_shown_as_failed(client, db, sent_message):
    report(client, status("failed", errors=[{"code": 131026, "title": "Message undeliverable"}]))
    delivery = deliveries(db)[0]
    assert (delivery.status, delivery.error_code) == ("failed", "131026")


def test_reports_need_a_valid_signature(client, db, sent_message):
    assert report(client, status("read"), secret="wrong").status_code == 403  # noqa: S106
    assert client.post(f"{API}/webhooks/whatsapp", json=status("read")).status_code == 403
    assert deliveries(db)[0].status == "sent"


def test_unknown_reports_are_ignored(client, sent_message):
    assert report(client, {"statuses": [{"id": "wamid.other", "status": "read"}]}).status_code == 200
    assert report(client, {"something": "else"}).status_code == 200


def test_replying_stop_ends_whatsapp_messages(client, sent_message):
    sender = sent_message.phone.lstrip("+")
    report(client, {"messages": [{"from": sender, "type": "text", "text": {"body": " STOP "}}]})
    answer = client.get(f"{API}/notifications/preferences", headers=sent_message.headers).json()
    assert answer["whatsapp_on"] is False


def test_the_address_check_of_meta(client, whatsapp):
    query = {"hub.mode": "subscribe", "hub.verify_token": "test-whatsapp_verify_token", "hub.challenge": "1158201444"}
    assert client.get(f"{API}/webhooks/whatsapp", params=query).status_code == 404  # not set up
    whatsapp()
    accepted = client.get(f"{API}/webhooks/whatsapp", params=query)
    assert accepted.status_code == 200 and accepted.text == "1158201444"
    assert client.get(f"{API}/webhooks/whatsapp", params={**query, "hub.verify_token": "no"}).status_code == 403


@requires_postgres
def test_the_database_refuses_sent_without_proof(client, db, onboard, whatsapp):
    whatsapp()
    worker = onboard("worker")
    want(client, worker)
    approved(db, worker)
    with pytest.raises(DBAPIError):
        db.execute(update(MessageDelivery).values(status="sent"))


# --------------------------------------------------------------------------- SMS
@pytest.fixture
def sms(monkeypatch):
    """Switch SMS on for one test."""

    def switch(mode: str = "live") -> None:
        settings = get_settings()
        monkeypatch.setattr(settings, "sms_mode", mode)
        monkeypatch.setattr(settings, "twilio_account_sid", "AC123")
        monkeypatch.setattr(settings, "twilio_auth_token", SecretStr("test-twilio"))
        monkeypatch.setattr(settings, "twilio_sender", "+15005550006")

    return switch


def test_sms_and_whatsapp_are_separate_choices(client, db, onboard, whatsapp, sms):
    whatsapp()
    sms()
    worker = onboard("worker")
    answer = want(client, worker, whatsapp_on=False, sms_on=True).json()
    assert answer["sms_available"] is True and (answer["sms_on"], answer["whatsapp_on"]) == (True, False)
    approved(db, worker)
    assert [d.channel for d in deliveries(db)] == ["sms"]
    # An older version of the app does not know the switch: saving there does not change it.
    assert want(client, worker).json()["sms_on"] is True
    approved(db, worker)
    assert sorted(d.channel for d in deliveries(db)) == ["sms", "sms", "whatsapp"]


def test_an_sms_is_sent_as_plain_words_and_its_report_is_asked_for(client, db, onboard, sms):
    sms()
    worker = onboard("worker")
    want(client, worker, whatsapp_on=False, sms_on=True)
    approved(db, worker)
    outbox = Outbox(prefix="SM")
    assert send(db, outbox, MessageChannel.SMS) == {"sent": 1}
    assert messaging.check_sms(db, lambda _: None) == 0  # too early to ask
    db.execute(update(MessageDelivery).values(next_attempt_at=datetime.now(UTC) - timedelta(minutes=1)))
    db.commit()
    assert messaging.check_sms(db, lambda sid: StatusUpdate(sid, "delivered", None)) == 1
    assert deliveries(db)[0].status == "delivered"
    shown = client.get(f"{API}/notifications/deliveries", headers=worker.headers).json()
    assert [(d["channel"], d["status"], d["code"]) for d in shown] == [("sms", "delivered", "connection_approved")]


def test_sms_test_mode_sends_nothing(client, db, onboard, sms):
    sms("dry-run")
    worker = onboard("worker")
    assert want(client, worker, whatsapp_on=False, sms_on=True).json()["sms_test_mode"] is True
    approved(db, worker)
    assert messaging.send_queued(db) == {"simulated": 1}
    assert messaging.check_sms(db) == 0


def test_the_sms_client_speaks_the_format_of_twilio(sms):
    sms()
    seen = {}

    def answer(request: httpx.Request) -> httpx.Response:
        seen.update(url=str(request.url), body=request.content.decode(), auth=request.headers["Authorization"])
        if request.method == "GET":
            return httpx.Response(200, json={"status": "undelivered", "error_code": 30003})
        return httpx.Response(201, json={"sid": "SM1", "status": "queued"})

    client = SmsClient(get_settings(), httpx.Client(transport=httpx.MockTransport(answer)))
    assert client.send_text(to="+919876543210", text="Hello") == SendResult(message_id="SM1")
    assert seen["url"] == "https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json"
    assert "To=%2B919876543210" in seen["body"] and "From=%2B15005550006" in seen["body"]
    assert seen["auth"].startswith("Basic ")
    assert client.report("SM1") == StatusUpdate("SM1", "failed", "30003")


def test_no_message_outside_the_app_holds_money_or_papers():
    """It can be read on a locked phone by somebody else."""
    secret = {"amount", "saved_amount", "hours", "check", "scheme", "purpose"}
    for code, template in TEMPLATES.items():
        assert not secret & set(template.params), code
        assert "₹" not in template.en + template.hi, code


# --------------------------------------------------------------------------- reminders
@pytest.fixture
def salary_day(db, onboard, connect):
    """Work since two months ago, 5000 a month, salary day set by the test."""

    def factory(day: int):
        worker, employer = onboard("worker", full_name="Lakshmi Devi"), onboard("employer", full_name="Ravi Kumar")
        employment_id = connect(worker, employer, salary=5000, start_date=add_months(this_month(), -2))
        db.execute(update(Employment).values(payment_day=day))
        db.commit()
        return worker, employer, employment_id

    return factory


def at(day: date, hour: int = 9) -> datetime:
    return at_business_time(day, datetime.min.time().replace(hour=hour))


def test_salary_day_reminds_both_sides_once(client, db, salary_day):
    worker, employer, _ = salary_day(5)
    fifth = this_month().replace(day=5)
    assert reminders.run(db, at(fifth.replace(day=4))) == 0
    assert reminders.run(db, at(fifth, hour=6)) == 0  # not at night
    assert reminders.run(db, at(fifth)) == 2
    assert reminders.run(db, at(fifth, hour=15)) == 0
    assert "salary_due" in notification_codes(client, worker)
    assert "salary_due_employer" in notification_codes(client, employer)


def test_no_reminder_when_everything_is_paid(client, db, salary_day):
    from tests.test_salary import pay

    _, employer, employment_id = salary_day(5)
    # The 5th pays the month before.
    assert pay(client, employer, employment_id, 5000, add_months(this_month(), -1)).status_code == 201
    assert reminders.run(db, at(this_month().replace(day=5))) == 0


def test_salary_day_31_is_the_last_day_of_shorter_months():
    assert reminders.salary_month(31, date(2026, 11, 30)) == date(2026, 11, 1)
    assert reminders.salary_month(5, date(2026, 11, 5)) == date(2026, 10, 1)


def test_salary_day_31_reminds_on_the_last_day(db, salary_day):
    salary_day(31)
    last = month_end(add_months(this_month(), -1))
    assert reminders.run(db, at(last)) == 2


def test_a_reminder_key_is_accepted_once_per_user(db, onboard):
    worker = onboard("worker")
    for _ in range(2):
        db.add(Notification(user_id=worker.id, code="salary_due", params={}, dedupe_key="same"))
    with pytest.raises(IntegrityError):
        db.commit()
