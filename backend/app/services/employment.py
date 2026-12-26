"""Employment management (M4).

Flow
1. The employer shares their Household Code with the worker.
2. The worker previews the household (name, society/city only) and sends a
   connection request. One pending request per worker+household; no request if
   they already work there.
3. The employer approves (filling in and confirming the terms) or rejects.
   The employment row is created ONLY on approval. The worker is notified.
4. A worker may hold many active employments, one per household.

Access rules: every function receives the caller's own Profile from the auth
layer, and every lookup checks that the caller is a party. Records belonging to
someone else are reported as "not found", so ids cannot be probed.
"""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import (
    AttendanceStatus,
    ConnectionRequestStatus,
    EmploymentField,
    EmploymentStatus,
    EndedBy,
    PlacementStatus,
    Role,
)
from app.core.dates import business_now, business_today, month_start, to_business
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import (
    AgencyProfile,
    AttendanceRecord,
    ConnectionRequest,
    EmployerProfile,
    Employment,
    EmploymentQuestion,
    Placement,
    Profile,
    SalaryArrangement,
)
from app.models.profile import code_expiry, generate_connection_code
from app.repositories.employment import EmployerParty, EmploymentRepository, WorkerParty
from app.schemas.employment import (
    AgreementOut,
    ConnectionApproval,
    ConnectionRequestOut,
    EmploymentDetail,
    EmploymentSummary,
    EmploymentUpdate,
    HouseholdPreview,
    PartyEmployer,
    PartyWorker,
    QuestionOut,
    SalaryArrangementOut,
    SuggestedTerms,
)
from app.services import placement_events, salary_calc, schedule_changes, schedules, work_records
from app.services.notifications import notify
from app.services.rate_limits import limit_action

NOT_FOUND_CODE = "No household was found with this Household Code. Check the code with the family."
OLD_CODE = "This Household Code does not work any more. Ask the family for a new one."


def utc_now() -> datetime:
    return datetime.now(UTC)


def normalize_code(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


# --------------------------------------------------------------------------- output builders
def household_preview(party: EmployerParty) -> HouseholdPreview:
    profile, employer, society = party
    return HouseholdPreview(
        employer_name=profile.full_name,
        household_name=employer.household_name,
        society_name=society.society_name if society else None,
        city=society.city if society else None,
    )


def party_worker(party: WorkerParty) -> PartyWorker:
    profile, worker = party
    return PartyWorker(
        id=profile.id,
        full_name=profile.full_name,
        phone=profile.phone,
        general_location=worker.general_location if worker.share_location else None,
        verification_status=worker.verification_status,
    )


def party_employer(party: EmployerParty) -> PartyEmployer:
    profile, employer, society = party
    return PartyEmployer(
        id=profile.id,
        full_name=profile.full_name,
        phone=profile.phone,
        household_name=employer.household_name,
        household_address=employer.household_address,
        society_name=society.society_name if society else None,
        city=society.city if society else None,
    )


def reference_for(prefix: str, record_id: uuid.UUID) -> str:
    return f"BS-{prefix}-{record_id.hex[:8].upper()}"


def current_arrangement(employment: Employment, arrangements: list[SalaryArrangement]) -> SalaryArrangement | None:
    """Salary arrangement for the current month (or the last month of an ended
    employment, or the first month of one that starts in the future)."""
    reference = month_start(business_today())
    if employment.end_date is not None:
        reference = min(reference, month_start(employment.end_date))
    reference = max(reference, month_start(employment.start_date))
    return salary_calc.arrangement_for_month(arrangements, reference)


def current_salary(employment: Employment, arrangements: list[SalaryArrangement]) -> Decimal | None:
    arrangement = current_arrangement(employment, arrangements)
    return salary_calc.money(arrangement.monthly_amount) if arrangement else None


def _summary_fields(db: Session, employment: Employment, viewer: Role) -> dict:
    repo = EmploymentRepository(db)
    arrangements = repo.arrangements(employment.id)
    salary = current_salary(employment, arrangements)
    schedule = schedules.current_schedule(db, employment)
    questioned = bool(work_records.open_questions(db, [employment.id])[employment.id])
    fields = {
        "id": employment.id,
        "status": employment.status,
        "work_description": employment.work_description,
        "start_date": employment.start_date,
        "end_date": employment.end_date,
        "work_schedule": employment.work_schedule,
        "schedule": schedules.schedule_out(schedule),
        "payment_day": employment.payment_day,
        "current_salary": salary,
        "hourly_pay": schedules.hourly_pay(salary, schedule),
        "agreement": AgreementOut.model_validate(work_records.agreement(employment, questioned)),
    }
    if viewer is Role.EMPLOYER:
        fields["worker"] = party_worker(repo.worker_party(employment.worker_id))
    else:
        fields["employer"] = party_employer(repo.employer_party(employment.employer_id))
    return fields


def employment_summary(db: Session, employment: Employment, viewer: Role) -> EmploymentSummary:
    return EmploymentSummary(**_summary_fields(db, employment, viewer))


def employment_detail(db: Session, employment: Employment, viewer: Role) -> EmploymentDetail:
    arrangements = EmploymentRepository(db).arrangements(employment.id)
    letter = work_records.latest_letter(db, employment.id)
    change = work_records.waiting_proposal(db, employment.id)
    schedule = schedules.current_schedule(db, employment)
    is_active = employment.status == EmploymentStatus.ACTIVE.value
    questions = db.scalars(
        select(EmploymentQuestion)
        .where(EmploymentQuestion.employment_id == employment.id)
        .order_by(EmploymentQuestion.created_at.desc())
    )
    return EmploymentDetail(
        **_summary_fields(db, employment, viewer),
        viewer_role=viewer.value,
        employer_confirmed_at=employment.employer_confirmed_at,
        worker_acknowledged_at=employment.worker_acknowledged_at,
        ended_reason=employment.ended_reason,
        created_at=employment.created_at,
        salary_history=[SalaryArrangementOut.model_validate(a) for a in arrangements],
        letter_issued_at=letter.issued_at if letter else None,
        letter_is_current=work_records.letter_is_current(employment, letter),
        questions=[QuestionOut.model_validate(question) for question in questions],
        schedule_change=schedule_changes.change_out(db, change, employment, viewer) if change else None,
        clashes=schedule_changes.clashes(db, employment.worker_id, employment.id, schedule.slots)
        if viewer is Role.WORKER and is_active and schedule
        else [],
        ended_by=employment.ended_by,
        end_confirmed_at=employment.end_confirmed_at,
        closing_summary=employment.closing_summary,
        arrival_alerts=employment.arrival_alerts if viewer is Role.EMPLOYER else None,
    )


def request_out_for_worker(db: Session, request: ConnectionRequest) -> ConnectionRequestOut:
    repo = EmploymentRepository(db)
    return ConnectionRequestOut(
        id=request.id,
        status=request.status,
        message=request.message,
        response_note=request.response_note,
        created_at=request.created_at,
        decided_at=request.decided_at,
        household=household_preview(repo.employer_party(request.employer_id)),
        employment_id=repo.employment_id_for_request(request.id),
    )


def request_out_for_employer(db: Session, request: ConnectionRequest) -> ConnectionRequestOut:
    repo = EmploymentRepository(db)
    return ConnectionRequestOut(
        id=request.id,
        status=request.status,
        message=request.message,
        response_note=request.response_note,
        created_at=request.created_at,
        decided_at=request.decided_at,
        worker=party_worker(repo.worker_party(request.worker_id)),
        employment_id=repo.employment_id_for_request(request.id),
        suggested=_suggested_terms(db, request),
    )


def _suggested_terms(db: Session, request: ConnectionRequest) -> SuggestedTerms | None:
    """Terms from the staffing agency that brought this worker, to pre-fill the approval form."""
    row = db.execute(
        select(Placement, AgencyProfile.company_name)
        .join(AgencyProfile, AgencyProfile.user_id == Placement.agency_id)
        .where(Placement.connection_request_id == request.id)
    ).first()
    if row is None:
        return None
    placement, agency_name = row
    return SuggestedTerms(
        agency_name=agency_name,
        work_description=placement.work_description,
        work_schedule=placement.work_schedule,
        start_date=placement.start_date,
    )


# --------------------------------------------------------------------------- access
def get_party_employment(db: Session, profile: Profile, employment_id: uuid.UUID, *, lock: bool = False) -> Employment:
    """The employment, if the caller is its worker or its employer. Otherwise 404."""
    employment = EmploymentRepository(db).get_employment(employment_id, lock=lock)
    if employment is None or profile.id not in (employment.worker_id, employment.employer_id):
        raise NotFoundError("Employment not found.", code="employment_not_found")
    return employment


def get_employer_employment(
    db: Session, profile: Profile, employment_id: uuid.UUID, *, lock: bool = False
) -> Employment:
    employment = EmploymentRepository(db).get_employment(employment_id, lock=lock)
    if employment is None or employment.employer_id != profile.id:
        raise NotFoundError("Employment not found.", code="employment_not_found")
    return employment


def viewer_role(profile: Profile, employment: Employment) -> Role:
    return Role.EMPLOYER if profile.id == employment.employer_id else Role.WORKER


# --------------------------------------------------------------------------- household
def code_works(employer: EmployerProfile) -> bool:
    if employer.connection_code_revoked_at is not None:
        return False
    expires = employer.connection_code_expires_at
    return expires is None or to_business(expires) > business_now()


def stop_household_code(db: Session, employer: EmployerProfile) -> EmployerProfile:
    """The code, its QR code and its link stop working. Workers who already joined stay connected."""
    if employer.connection_code_revoked_at is None:
        employer.connection_code_revoked_at = utc_now()
        db.commit()
        db.refresh(employer)
    return employer


def new_household_code(db: Session, employer: EmployerProfile) -> EmployerProfile:
    """Issue a new code (e.g. if the old one was shared too widely). Old code stops working."""
    repo = EmploymentRepository(db)
    for _ in range(10):
        code = generate_connection_code()
        if not repo.code_in_use(code):
            employer.connection_code = code
            employer.connection_code_created_at = utc_now()
            employer.connection_code_expires_at = code_expiry()
            employer.connection_code_revoked_at = None
            db.commit()
            db.refresh(employer)
            return employer
    raise ConflictError("Could not create a new Household Code. Please try again.")


# --------------------------------------------------------------------------- worker actions
def lookup_household(db: Session, user: Profile, code: str) -> EmployerParty:
    """Find a household by its code. Limited, so codes cannot be guessed by trying many."""
    limit_action(db, "household_code", user.id, tries=20, minutes=10)
    party = EmploymentRepository(db).employer_by_code(normalize_code(code))
    if party is None:
        raise NotFoundError(NOT_FOUND_CODE, code="household_not_found")
    if not code_works(party[1]):
        raise NotFoundError(OLD_CODE, code="household_code_stopped")
    return party


def open_request(db: Session, worker: Profile, employer_id: uuid.UUID, message: str | None) -> ConnectionRequest:
    """Ask a household to let the worker join. Adds to the caller's transaction."""
    repo = EmploymentRepository(db)
    if repo.active_employment_exists(worker.id, employer_id):
        raise ConflictError("You already work for this household.", code="already_employed")
    pending = ConflictError(
        "You have already sent a request to this household. Please wait for a reply.", code="request_pending"
    )
    if repo.pending_request_exists(worker.id, employer_id):
        raise pending
    request = ConnectionRequest(worker_id=worker.id, employer_id=employer_id, message=message)
    db.add(request)
    try:
        db.flush()
    except IntegrityError as exc:  # two simultaneous requests: the partial unique index lets one win
        db.rollback()
        raise pending from exc
    notify(db, employer_id, "connection_request_received", {"worker_name": worker.full_name}, "/employer/requests")
    return request


def create_request(db: Session, worker: Profile, code: str, message: str | None) -> ConnectionRequest:
    employer_profile, _, _ = lookup_household(db, worker, code)
    request = open_request(db, worker, employer_profile.id, message)
    db.commit()
    db.refresh(request)
    return request


def cancel_request(db: Session, worker: Profile, request_id: uuid.UUID) -> ConnectionRequest:
    request = EmploymentRepository(db).get_request(request_id, lock=True)
    if request is None or request.worker_id != worker.id:
        raise NotFoundError("Request not found.", code="request_not_found")
    if request.status != ConnectionRequestStatus.PENDING.value:
        raise ConflictError("This request has already been answered.", code="request_closed")
    request.status = ConnectionRequestStatus.CANCELLED.value
    request.decided_at = utc_now()
    placement_events.request_closed(db, worker, request, PlacementStatus.CANCELLED)
    db.commit()
    db.refresh(request)
    return request


def acknowledge_employment(db: Session, worker: Profile, employment_id: uuid.UUID) -> Employment:
    employment = get_party_employment(db, worker, employment_id)
    if employment.worker_id != worker.id:
        raise NotFoundError("Employment not found.", code="employment_not_found")
    employment.worker_acknowledged_at = utc_now()
    if employment.ended_by == EndedBy.EMPLOYER.value and employment.end_confirmed_at is None:
        employment.end_confirmed_at = employment.worker_acknowledged_at  # the last day is one of the details
    notify(
        db,
        employment.employer_id,
        "employment_acknowledged",
        {"worker_name": worker.full_name},
        f"/employer/workers/{employment.id}",
    )
    db.commit()
    db.refresh(employment)
    return employment


# --------------------------------------------------------------------------- employer actions
def _pending_request_for_employer(db: Session, employer: Profile, request_id: uuid.UUID) -> ConnectionRequest:
    request = EmploymentRepository(db).get_request(request_id, lock=True)
    if request is None or request.employer_id != employer.id:
        raise NotFoundError("Request not found.", code="request_not_found")
    if request.status != ConnectionRequestStatus.PENDING.value:
        raise ConflictError("This request has already been answered.", code="request_closed")
    return request


def approve_request(db: Session, employer: Profile, request_id: uuid.UUID, approval: ConnectionApproval) -> Employment:
    request = _pending_request_for_employer(db, employer, request_id)
    repo = EmploymentRepository(db)
    if repo.active_employment_exists(request.worker_id, employer.id):
        raise ConflictError("This worker already works for you.", code="already_employed")

    now = utc_now()
    employment = Employment(
        worker_id=request.worker_id,
        employer_id=employer.id,
        connection_request_id=request.id,
        status=EmploymentStatus.ACTIVE.value,
        work_description=approval.work_description,
        start_date=approval.start_date,
        work_schedule=approval.work_schedule,
        payment_day=approval.payment_day,
        employer_confirmed_at=now,
    )
    request.status = ConnectionRequestStatus.APPROVED.value
    request.decided_at = now
    db.add(employment)
    db.flush()
    if approval.monthly_salary is not None:
        db.add(
            SalaryArrangement(
                employment_id=employment.id,
                monthly_amount=approval.monthly_salary,
                effective_from=month_start(approval.start_date),
                notes=None,
                created_by=employer.id,
            )
        )
    if approval.schedule is not None:
        schedules.add_schedule(db, employment, employer, approval.start_date, approval.schedule)
    _, employer_details, _ = repo.employer_party(employer.id)
    notify(
        db,
        request.worker_id,
        "connection_approved",
        {"employer_name": employer.full_name, "household_name": employer_details.household_name},
        f"/worker/work/{employment.id}",
    )
    placement_events.request_approved(db, employer, request, employment)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("This worker already works for you.", code="already_employed") from exc
    db.refresh(employment)
    return employment


def reject_request(db: Session, employer: Profile, request_id: uuid.UUID, note: str | None) -> ConnectionRequest:
    request = _pending_request_for_employer(db, employer, request_id)
    request.status = ConnectionRequestStatus.REJECTED.value
    request.decided_at = utc_now()
    request.response_note = note
    placement_events.request_closed(db, employer, request, PlacementStatus.DECLINED)
    notify(db, request.worker_id, "connection_rejected", {"employer_name": employer.full_name}, "/worker/work")
    db.commit()
    db.refresh(request)
    return request


def _require_free_months(db: Session, employment: Employment, start: date, end: date | None) -> None:
    """The dates of a job must still cover every payment and every working day that was recorded."""
    from app.repositories.salary import SalaryRepository  # local import: avoids a cycle

    repo = SalaryRepository(db)
    money = [t.period_month for t in repo.transactions(employment.id) if t.voided_at is None]
    money += [month_start(a.given_on) for a in repo.advances(employment.id) if a.voided_at is None]
    days = db.execute(
        select(func.min(AttendanceRecord.work_date), func.max(AttendanceRecord.work_date)).where(
            AttendanceRecord.employment_id == employment.id,
            AttendanceRecord.status != AttendanceStatus.CANCELLED.value,
        )
    ).one()
    before = any(month < month_start(start) for month in money) or (days[0] is not None and days[0] < start)
    if before:
        raise ValidationFailedError(
            "There are payments or working days before this date. Cancel or correct them first.",
            code="records_before_start",
        )
    after = end is not None and (
        any(month > month_start(end) for month in money) or (days[1] is not None and days[1] > end)
    )
    if after:
        raise ValidationFailedError(
            "There are payments or working days after this date. Cancel or correct them first.",
            code="records_after_end",
        )


def require_good_end(db: Session, employment: Employment, end: date) -> None:
    if end < employment.start_date:
        raise ValidationFailedError("The end date cannot be before the start date.", code="invalid_end_date")
    if end > business_today():
        raise ValidationFailedError(
            "The last working day cannot be in the future. Come back on that day.", code="end_in_future"
        )
    _require_free_months(db, employment, employment.start_date, end)


def _changed_details(db: Session, employment: Employment, update: EmploymentUpdate) -> dict[EmploymentField, object]:
    """The new values that really differ, after checking that they are allowed."""
    given = update.model_dump(exclude_unset=True, exclude={"confirm_details", "work_schedule"})
    # These always have a value: null means "unchanged".
    for required in ("work_description", "start_date", "end_date"):
        if given.get(required) is None:
            given.pop(required, None)
    changed = {EmploymentField(k): v for k, v in given.items() if getattr(employment, k) != v}
    ended = employment.status == EmploymentStatus.ENDED.value
    if EmploymentField.END_DATE in changed and not ended:
        raise ConflictError("This work has not ended yet.", code="employment_not_ended")
    if ended and EmploymentField.PAYMENT_DAY in changed:
        raise ConflictError("This employment has ended and can no longer be changed.", code="employment_ended")
    start = changed.get(EmploymentField.START_DATE, employment.start_date)
    if EmploymentField.END_DATE in changed:
        if changed[EmploymentField.END_DATE] < start:
            raise ValidationFailedError("The end date cannot be before the start date.", code="invalid_end_date")
        if changed[EmploymentField.END_DATE] > business_today():
            raise ValidationFailedError(
                "The last working day cannot be in the future. Come back on that day.", code="end_in_future"
            )
    if {EmploymentField.START_DATE, EmploymentField.END_DATE} & changed.keys():
        end = changed.get(EmploymentField.END_DATE, employment.end_date)
        if end is not None and end < start:
            raise ValidationFailedError("The end date cannot be before the start date.", code="invalid_end_date")
        _require_free_months(db, employment, start, end)
    return changed


def change_details(db: Session, employment: Employment, update: EmploymentUpdate) -> bool:
    """Correct details and keep the old values. Adds to the caller's transaction. False: nothing was different."""
    changed = _changed_details(db, employment, update)
    for field, value in changed.items():
        work_records.log_change(db, employment, field, getattr(employment, field.value), value, Role.EMPLOYER)
        setattr(employment, field.value, value)
    if update.work_schedule is not None:
        employment.work_schedule = update.work_schedule
    if EmploymentField.END_DATE in changed:
        employment.ended_by, employment.ended_at = EndedBy.EMPLOYER.value, utc_now()
        employment.end_confirmed_at = None
    return bool(changed)


def update_employment(db: Session, employer: Profile, employment_id: uuid.UUID, update: EmploymentUpdate) -> Employment:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    if change_details(db, employment, update) or employment.status == EmploymentStatus.ACTIVE.value:
        # The employer confirmed the (new) terms; the worker must look at them again.
        employment.employer_confirmed_at = utc_now()
        employment.worker_acknowledged_at = None
        notify(
            db,
            employment.worker_id,
            "employment_updated",
            {"employer_name": employer.full_name},
            f"/worker/work/{employment.id}",
        )
    db.commit()
    db.refresh(employment)
    return employment
