"""Operator command line for bootstrapping societies and society administrators.

Whoever can run this already holds the server's DATABASE_URL, i.e. is the
platform administrator. This is why it is safe for creating the FIRST society
admin; there is deliberately no public HTTP endpoint that does the same.

Usage (from backend/, with the virtualenv active and backend/.env filled in):

    python -m app.cli create-society --name "Green Meadows" --address "Plot 12, MG Road" \
        --city Hyderabad --state Telangana
    python -m app.cli list-societies
    python -m app.cli invite-admin --society-id <uuid> --email admin@example.com

The invitation link is printed ONCE. Send it to the invitee privately.
"""

import argparse
import sys
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_session_factory
from app.models import Society
from app.services.invitations import create_invitation


def create_society(db: Session, *, name: str, address: str, city: str, state: str) -> Society:
    society = Society(society_name=name.strip(), address=address.strip(), city=city.strip(), state=state.strip())
    db.add(society)
    db.commit()
    db.refresh(society)
    return society


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)

    p_create = sub.add_parser("create-society", help="Create a residential society")
    p_create.add_argument("--name", required=True)
    p_create.add_argument("--address", required=True)
    p_create.add_argument("--city", required=True)
    p_create.add_argument("--state", required=True)

    sub.add_parser("list-societies", help="List societies and their ids")

    p_invite = sub.add_parser("invite-admin", help="Create a single-use society admin invitation")
    p_invite.add_argument("--society-id", required=True, type=uuid.UUID)
    p_invite.add_argument("--email", required=True)
    p_invite.add_argument("--hours", type=int, default=None, help="Validity in hours (default from settings)")

    args = parser.parse_args(argv)
    settings = get_settings()

    with get_session_factory()() as db:
        if args.command == "create-society":
            society = create_society(db, name=args.name, address=args.address, city=args.city, state=args.state)
            print(f"Created society '{society.society_name}' with id {society.id}")
        elif args.command == "list-societies":
            for society in db.scalars(select(Society).order_by(Society.society_name)):
                print(f"{society.id}  {society.society_name} ({society.city}, {society.state})")
        elif args.command == "invite-admin":
            if "@" not in args.email:
                print("Please provide a valid email address.", file=sys.stderr)
                return 2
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
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
