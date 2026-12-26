"""Societies and staffing agencies ask to join; the platform operator decides.

Sending an application gives no access at all. The role is assigned in
`approve`, which only the operator can run (python -m app.cli). This keeps the
rule that nobody can make themselves a society administrator or an agency.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import ApplicationStatus, MembershipRole, MembershipStatus, OrganisationKind, Role
from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.security import AuthenticatedUser
from app.models import AgencyProfile, AgencyServiceArea, OrganisationApplication, Profile, Society, SocietyMember
from app.models.base import utcnow
from app.repositories.auth_users import AuthContact, AuthUserRepository
from app.schemas.organisation import ApplicationCreate
from app.services import audit
from app.services.notifications import notify
from app.services.onboarding import build_profile, require_confirmed, require_new_account
from app.services.rate_limits import limit_action

AREA_SEPARATOR = ", "


def submit(
    db: Session, user: AuthenticatedUser, contact: AuthContact, data: ApplicationCreate
) -> OrganisationApplication:
    require_confirmed(contact)
    require_new_account(db, user.user_id, contact)
    limit_action(db, "application", user.user_id, tries=5, minutes=24 * 60)
    details = data.model_dump(exclude={"kind", "service_areas"})
    application = OrganisationApplication(
        user_id=user.user_id,
        kind=data.kind.value,
        applicant_email=contact.email,
        service_areas=AREA_SEPARATOR.join(data.service_areas) or None,
        **details,
    )
    db.add(application)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("Your application is already waiting for approval.", code="application_pending") from exc
    db.refresh(application)
    return application


def latest_for(db: Session, user_id: uuid.UUID) -> OrganisationApplication | None:
    return db.scalar(
        select(OrganisationApplication)
        .where(
            OrganisationApplication.user_id == user_id,
            OrganisationApplication.status != ApplicationStatus.WITHDRAWN.value,
        )
        .order_by(OrganisationApplication.created_at.desc())
        .limit(1)
    )


def withdraw(db: Session, user: AuthenticatedUser) -> None:
    application = latest_for(db, user.user_id)
    if application is None or application.status != ApplicationStatus.PENDING.value:
        raise NotFoundError("There is no application to take back.", code="application_not_found")
    _decide(application, ApplicationStatus.WITHDRAWN, None)
    db.commit()


# --------------------------------------------------------------------------- operator only (CLI)
def waiting(db: Session) -> list[OrganisationApplication]:
    return list(
        db.scalars(
            select(OrganisationApplication)
            .where(OrganisationApplication.status == ApplicationStatus.PENDING.value)
            .order_by(OrganisationApplication.created_at)
        )
    )


def _pending(db: Session, application_id: uuid.UUID) -> OrganisationApplication:
    application = db.scalar(
        select(OrganisationApplication).where(OrganisationApplication.id == application_id).with_for_update()
    )
    if application is None:
        raise NotFoundError("Application not found.")
    if application.status != ApplicationStatus.PENDING.value:
        raise ConflictError(f"This application is already {application.status}.")
    return application


def _decide(application: OrganisationApplication, status: ApplicationStatus, note: str | None) -> None:
    application.status = status.value
    application.decided_at = utcnow()
    application.decision_note = note


def approve(db: Session, application_id: uuid.UUID, note: str | None = None) -> Profile:
    """Create the profile (with its role) and the society or agency, in one transaction."""
    application = _pending(db, application_id)
    contact = AuthUserRepository(db).confirmed_contact(application.user_id)
    if contact.email is None and contact.phone is None:
        raise AppError("The applicant's mobile number or email address is no longer confirmed.")
    require_new_account(db, application.user_id, contact)

    is_society = application.kind == OrganisationKind.SOCIETY.value
    profile = build_profile(
        application.user_id,
        contact,
        Role.SOCIETY_ADMIN if is_society else Role.STAFFING_AGENCY,
        full_name=application.applicant_name,
        preferred_language=application.preferred_language,
        contact_phone=application.contact_phone,
    )
    db.add(profile)
    db.flush()
    if is_society:
        organisation_id = _create_society(db, application, profile)
    else:
        organisation_id = _create_agency(db, application, profile)
    _decide(application, ApplicationStatus.APPROVED, note)
    notify(
        db,
        profile.id,
        "application_approved",
        {"organisation": application.organisation_name},
        "/society/dashboard" if is_society else "/agency/dashboard",
    )
    audit.record(
        db,
        None,
        "application_approved",
        "organisation_application",
        application.id,
        organisation_id=organisation_id,
        organisation=application.organisation_name,
    )
    db.commit()
    db.refresh(profile)
    return profile


def _create_society(db: Session, application: OrganisationApplication, profile: Profile) -> uuid.UUID:
    society = Society(
        society_name=application.organisation_name,
        address=application.address,
        city=application.city,
        state=application.state,
    )
    db.add(society)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(
            "A society with this name already exists in this city. Invite the applicant with "
            "'invite-admin' if they manage it, then reject this application."
        ) from exc
    db.add(
        SocietyMember(
            society_id=society.id,
            user_id=profile.id,
            membership_role=MembershipRole.ADMIN.value,
            status=MembershipStatus.ACTIVE.value,
        )
    )
    return society.id


def _create_agency(db: Session, application: OrganisationApplication, profile: Profile) -> uuid.UUID:
    db.add(
        AgencyProfile(
            user_id=profile.id,
            company_name=application.organisation_name,
            contact_person=application.applicant_name,
            contact_phone=application.contact_phone,
            city=application.city,
            gst_number=application.gst_number,
        )
    )
    db.flush()
    for area in filter(None, (application.service_areas or "").split(AREA_SEPARATOR)):
        db.add(AgencyServiceArea(agency_id=profile.id, area=area))
    return profile.id


def reject(db: Session, application_id: uuid.UUID, note: str) -> OrganisationApplication:
    application = _pending(db, application_id)
    _decide(application, ApplicationStatus.REJECTED, note)
    audit.record(
        db,
        None,
        "application_rejected",
        "organisation_application",
        application.id,
        organisation=application.organisation_name,
    )
    db.commit()
    db.refresh(application)
    return application
