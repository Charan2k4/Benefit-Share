"""Operator command line: the team's accounts, applications, invitations, lost phone numbers, schemes and regular jobs.

Whoever can run this already holds the server's DATABASE_URL, i.e. is the
platform administrator. Most of it can also be done on the operator pages of
the website. Operator accounts themselves are made only here: nobody can make
themselves an operator over the internet.

Usage (from backend/, with the virtualenv active and backend/.env filled in):

    python -m app.cli create-operator --email team@example.com --name "Asha Verma"
    python -m app.cli list-operators
    python -m app.cli stop-operator --email team@example.com

    python -m app.cli list-applications
    python -m app.cli approve-application --id <uuid>
    python -m app.cli reject-application --id <uuid> --reason "Please add your GST number"

    python -m app.cli create-society --name "Green Meadows" --address "Plot 12, MG Road" \
        --city Hyderabad --state Telangana
    python -m app.cli list-societies
    python -m app.cli invite-admin --society-id <uuid> --email admin@example.com

    python -m app.cli list-recoveries
    python -m app.cli approve-recovery --id <uuid> --identity-checked
    python -m app.cli reject-recovery --id <uuid> --reason "We could not reach you"

    python -m app.cli list-deletions        (accounts that wait to be closed)

    python -m app.cli list-volunteers
    python -m app.cli approve-volunteer --id <uuid> --identity-checked
    python -m app.cli reject-volunteer --id <uuid> --reason "We could not reach you"
    python -m app.cli stop-volunteer --id <uuid> --reason "Asked a worker for money"

    python -m app.cli load-schemes          (government schemes from app/data/welfare_schemes.json)
    python -m app.cli run-jobs              (reminders, messages and closing accounts, for a scheduler)
    python -m app.cli whatsapp-templates    (texts to register in WhatsApp Manager)
    python -m app.cli seed-demo --confirm   (sample accounts, never in production)

Invitation links are printed ONCE. Send them to the invitee privately.
"""

import argparse
import sys
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.constants import VolunteerStatus
from app.core.database import get_session_factory
from app.core.errors import AppError
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import Society
from app.schemas.operator import SocietyCreate
from app.services import account_deletion, applications, demo, jobs, operators, recovery, scheme_loader, volunteers
from app.services.invitations import create_invitation
from app.services.message_templates import TEMPLATES, template_name


# --------------------------------------------------------------------------- the team
def _create_operator(db: Session, args: argparse.Namespace) -> None:
    profile = operators.create(db, email=args.email, full_name=args.name.strip())
    print(f"{profile.full_name} ({profile.email}) is an operator now.")
    print(f"Log in at {get_settings().frontend_url}/login?for=operator with this email and its password.")


def _list_operators(db: Session, _: argparse.Namespace) -> None:
    team = operators.team(db)
    if not team:
        print("There is no operator yet. Create the first one with create-operator.")
    for profile in team:
        print(f"{profile.email or 'closed'}  {profile.full_name}  {profile.account_status}")


def _stop_operator(db: Session, args: argparse.Namespace) -> None:
    profile = operators.stop(db, email=args.email)
    print(f"Stopped. {profile.full_name} cannot open the operator pages any more.")


# --------------------------------------------------------------------------- societies
def _create_society(db: Session, args: argparse.Namespace) -> None:
    data = SocietyCreate(society_name=args.name, address=args.address, city=args.city, state=args.state)
    society = operators.create_society(db, data)
    print(f"Created society '{society.society_name}' with id {society.id}")


def _list_societies(db: Session, _: argparse.Namespace) -> None:
    for society in db.scalars(select(Society).order_by(Society.society_name)):
        print(f"{society.id}  {society.society_name} ({society.city}, {society.state})")


def _invite_admin(db: Session, args: argparse.Namespace) -> None:
    if "@" not in args.email:
        raise AppError("Please provide a valid email address.")
    settings = get_settings()
    created = create_invitation(
        db,
        society_id=args.society_id,
        email=args.email,
        created_by=None,
        ttl_hours=args.hours or settings.invitation_ttl_hours,
        frontend_url=settings.frontend_url,
    )
    invitation = created.invitation
    print(f"Invitation for {invitation.invited_email} expires at {invitation.expires_at:%Y-%m-%d %H:%M} UTC")
    print("Share this link privately with the invitee (it is shown only once):")
    print(created.url)


# --------------------------------------------------------------------------- applications
def _list_applications(db: Session, _: argparse.Namespace) -> None:
    waiting = applications.waiting(db)
    if not waiting:
        print("No application is waiting.")
    for item in waiting:
        print(f"\n{item.id}  {item.kind}  sent {item.created_at:%Y-%m-%d}")
        print(f"  Name:     {item.organisation_name}, {item.city}{f', {item.state}' if item.state else ''}")
        print(f"  Contact:  {item.applicant_name}, {item.contact_phone}, {item.applicant_email or 'no email'}")
        for label, value in [
            ("Address:", item.address),
            ("Areas:", item.service_areas),
            ("GST:", item.gst_number),
            ("Message:", item.message),
        ]:
            if value:
                print(f"  {label:<9} {value}")


def _approve_application(db: Session, args: argparse.Namespace) -> None:
    profile = applications.approve(db, args.id)
    login = profile.phone if profile.phone_verified else profile.email
    print(f"Approved. {profile.full_name} ({login}) can now log in as {profile.role.replace('_', ' ')}.")


def _reject_application(db: Session, args: argparse.Namespace) -> None:
    application = applications.reject(db, args.id, args.reason)
    print(f"Rejected the application of {application.organisation_name}. The applicant sees your reason.")


# --------------------------------------------------------------------------- lost numbers
def _list_recoveries(db: Session, _: argparse.Namespace) -> None:
    waiting = recovery.waiting(db)
    if not waiting:
        print("No request is waiting.")
    for request, profile in waiting:
        print(f"\n{request.id}  sent {request.created_at:%Y-%m-%d}")
        print(f"  They say: {request.full_name}, old number {request.old_phone}, new number {request.new_phone}")
        if request.details:
            print(f"  Message:  {request.details}")
        if profile is None:
            print("  No account uses the old number.")
            continue
        print(f"  Account:  {profile.full_name}, since {profile.created_at:%Y-%m-%d}")
        for name, contact in recovery.people_to_ask(db, profile):
            print(f"  You can ask: {name}, {contact or 'no contact'}")


def _approve_recovery(db: Session, args: argparse.Namespace) -> None:
    if not args.identity_checked:
        raise AppError(
            "First make sure this really is the account owner, for example by calling a household they work for. "
            "Then run the command again with --identity-checked."
        )
    profile = recovery.approve(db, args.id, SupabaseAdmin(get_settings()))
    print(f"Done. {profile.full_name} can now log in with {profile.phone}.")


def _reject_recovery(db: Session, args: argparse.Namespace) -> None:
    recovery.reject(db, args.id, args.reason)
    print("Rejected. The person sees your reason.")


# --------------------------------------------------------------------------- closing accounts
def _list_deletions(db: Session, _: argparse.Namespace) -> None:
    waiting = account_deletion.waiting(db)
    if not waiting:
        print("No account is waiting to be closed.")
    for request in waiting:
        print(f"{request.user_id}  asked {request.created_at:%Y-%m-%d}, closes on {request.scheduled_for:%Y-%m-%d}")
        if request.problem:
            print(f"  Problem:  {request.problem}")
    if waiting:
        print("\n'run-jobs' (or BACKGROUND_JOBS=true) closes them on that day.")


# --------------------------------------------------------------------------- volunteers
def _list_volunteers(db: Session, _: argparse.Namespace) -> None:
    everybody = volunteers.everybody(db)
    if not everybody:
        print("Nobody has offered to volunteer yet.")
    for volunteer, profile in everybody:
        print(f"\n{volunteer.user_id}  {volunteer.status}  since {volunteer.created_at:%Y-%m-%d}")
        print(f"  Name:     {profile.full_name}, {volunteer.contact_phone}, {profile.email or 'no email'}")
        areas = ", ".join(sorted(place.area for place in volunteer.areas)) or "whole city"
        print(f"  Place:    {volunteer.city} ({areas})")
        print(f"  Helps:    {', '.join(sorted(skill.kind for skill in volunteer.skills))}")
        if volunteer.about:
            print(f"  About:    {volunteer.about}")
        for reason in volunteers.ended_by_workers(db, volunteer):
            print(f"  A worker ended the help: {reason}")


def _approve_volunteer(db: Session, args: argparse.Namespace) -> None:
    if not args.identity_checked:
        raise AppError(
            "Workers may show this person important papers. First speak to them and check who they are. "
            "Then run the command again with --identity-checked."
        )
    profile = volunteers.decide(db, args.id, VolunteerStatus.ACTIVE)
    print(f"Approved. {profile.full_name} now sees workers who need help.")


def _reject_volunteer(db: Session, args: argparse.Namespace) -> None:
    profile = volunteers.decide(db, args.id, VolunteerStatus.REJECTED, args.reason)
    print(f"Rejected. {profile.full_name} sees your reason and can ask again.")


def _stop_volunteer(db: Session, args: argparse.Namespace) -> None:
    profile = volunteers.decide(db, args.id, VolunteerStatus.STOPPED, args.reason)
    print(f"Stopped. {profile.full_name} does not see any worker now.")


# --------------------------------------------------------------------------- schemes, jobs and messages
def _load_schemes(db: Session, _: argparse.Namespace) -> None:
    result = scheme_loader.load(db)
    print(f"{result['shown']} schemes are in the app now.")
    if result["hidden"]:
        print(f"{result['hidden']} schemes are hidden, because they are no longer in the file.")


def _run_jobs(_: Session, __: argparse.Namespace) -> None:
    results = jobs.run_jobs()
    print(", ".join(f"{name}: {count}" for name, count in results.items()))
    settings = get_settings()
    for name, mode in (("WhatsApp", settings.whatsapp_mode), ("SMS", settings.sms_mode)):
        if mode != "live":
            print(f"{name} is not live ({mode}), so no {name} message was really sent.")


def _whatsapp_templates(_: Session, __: argparse.Namespace) -> None:
    print("Create each template in WhatsApp Manager, category Utility, once in English (en) and once in Hindi (hi).")
    for code, template in TEMPLATES.items():
        print(f"\n{template_name(code)}    values: {', '.join(template.params)}")
        print(f"  en: {template.en}\n  hi: {template.hi}")


# --------------------------------------------------------------------------- development
def _seed_demo(db: Session, args: argparse.Namespace) -> None:
    settings = get_settings()
    if not args.confirm:
        raise AppError(
            f"This adds six sample accounts with work, salaries and leave to {settings.supabase_url}. "
            "Existing accounts are not touched. Run the command again with --confirm."
        )
    logins = demo.seed(db, settings, SupabaseAdmin(settings), tuple(args.phones))
    print("Created. Log in on the app with an email address and this password (it is shown only once):")
    print(f"\n  Password:  {logins.password}")
    for who, email in logins.emails.items():
        print(f"  {who.capitalize() + ':':<11}{email}")
    print(
        f"\n  Workers:   {logins.phones[0]} and {logins.phones[1]}, with an SMS code. Enter both as test numbers under"
    )
    print(
        "             Supabase Dashboard > Authentication > Sign In / Providers > Phone, each with a code you choose."
    )


# --------------------------------------------------------------------------- parser
def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = parser.add_subparsers(dest="command", required=True)

    def command(name: str, run, help_text: str) -> argparse.ArgumentParser:
        item = sub.add_parser(name, help=help_text)
        item.set_defaults(run=run)
        return item

    p = command("create-society", _create_society, "Create a residential society")
    for option in ("--name", "--address", "--city", "--state"):
        p.add_argument(option, required=True)
    p = command("create-operator", _create_operator, "Turn a login into an operator account (BenefitShare team)")
    p.add_argument("--email", required=True, help="A confirmed login, made in the Supabase Dashboard")
    p.add_argument("--name", required=True)
    command("list-operators", _list_operators, "List the team's accounts")
    p = command("stop-operator", _stop_operator, "End an operator's access at once")
    p.add_argument("--email", required=True)
    command("list-societies", _list_societies, "List societies and their ids")
    p = command("invite-admin", _invite_admin, "Create a single-use society administrator invitation")
    p.add_argument("--society-id", required=True, type=uuid.UUID)
    p.add_argument("--email", required=True)
    p.add_argument("--hours", type=int, default=None, help="Validity in hours (default from settings)")

    command("list-applications", _list_applications, "Societies and agencies waiting for approval")
    p = command("approve-application", _approve_application, "Approve: creates the account and its role")
    p.add_argument("--id", required=True, type=uuid.UUID)
    p = command("reject-application", _reject_application, "Reject, with a reason the applicant can read")
    p.add_argument("--id", required=True, type=uuid.UUID)
    p.add_argument("--reason", required=True)

    command("list-recoveries", _list_recoveries, "Workers who lost their mobile number")
    p = command("approve-recovery", _approve_recovery, "Move an account to the new number")
    p.add_argument("--id", required=True, type=uuid.UUID)
    p.add_argument("--identity-checked", action="store_true", help="You checked who this person is")
    p = command("reject-recovery", _reject_recovery, "Reject, with a reason the person can read")
    p.add_argument("--id", required=True, type=uuid.UUID)
    p.add_argument("--reason", required=True)

    command("list-deletions", _list_deletions, "Accounts that wait to be closed, and what is missing")

    command("list-volunteers", _list_volunteers, "Volunteers, those waiting for approval first")
    p = command("approve-volunteer", _approve_volunteer, "Let a volunteer see workers who need help")
    p.add_argument("--id", required=True, type=uuid.UUID)
    p.add_argument("--identity-checked", action="store_true", help="You checked who this person is")
    p = command("reject-volunteer", _reject_volunteer, "Reject, with a reason the person can read")
    p.add_argument("--id", required=True, type=uuid.UUID)
    p.add_argument("--reason", required=True)
    p = command("stop-volunteer", _stop_volunteer, "End all help by this volunteer, for good")
    p.add_argument("--id", required=True, type=uuid.UUID)
    p.add_argument("--reason", required=True)

    command("load-schemes", _load_schemes, "Load or update the government schemes from the data file")
    command("run-jobs", _run_jobs, "Create reminders and send queued messages once")
    command("whatsapp-templates", _whatsapp_templates, "Print the message templates to register with Meta")
    p = command("seed-demo", _seed_demo, "Add sample accounts to a development project")
    p.add_argument("--confirm", action="store_true")
    p.add_argument("--phones", nargs=2, default=list(demo.DEFAULT_PHONES), metavar="+91…", help="The workers' numbers")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    with get_session_factory()() as db:
        try:
            args.run(db, args)
        except AppError as exc:
            print(exc.message, file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
