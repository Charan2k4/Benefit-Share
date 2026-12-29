"""Shared domain vocabulary. These values are mirrored by CHECK constraints in
database/migrations, so the API and the database always agree."""

from collections.abc import Iterable
from enum import StrEnum


def in_list(column: str, values: Iterable[str]) -> str:
    """SQL text for a CHECK constraint: `column IN ('a', 'b')`. Fixed values only."""
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


# The privacy policy and the terms that people agree to. After a change everybody is asked again.
TERMS_VERSION = "2026-12"


class Role(StrEnum):
    WORKER = "worker"  # confirmed mobile number
    EMPLOYER = "employer"  # confirmed email address
    SOCIETY_ADMIN = "society_admin"  # invitation by the operator or by another administrator
    STAFFING_AGENCY = "staffing_agency"  # approved application
    SOCIETY_HELPER = "society_helper"  # invited and approved by the society's administrator
    VOLUNTEER = "volunteer"  # confirmed email; helps nobody before the operator approved
    OPERATOR = "operator"  # the BenefitShare team; created only with app/cli.py


class AccountStatus(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"
    DEACTIVATED = "deactivated"


class VerificationStatus(StrEnum):
    UNVERIFIED = "unverified"
    PENDING = "pending"
    VERIFIED = "verified"
    REJECTED = "rejected"


class MembershipRole(StrEnum):
    ADMIN = "admin"
    WORKER = "worker"
    HOUSEKEEPING_STAFF = "housekeeping_staff"


class MembershipStatus(StrEnum):
    PENDING = "pending"
    ACTIVE = "active"
    INACTIVE = "inactive"


class HelperStatus(StrEnum):
    """Somebody who helps in a society's office."""

    INVITED = "invited"  # the link was not used yet
    PENDING = "pending"  # joined, waiting for the society's administrator
    ACTIVE = "active"
    REJECTED = "rejected"
    REVOKED = "revoked"  # the invitation was taken back, or the access was ended


class HelperRight(StrEnum):
    """What an administrator can allow an office helper to do. Everything else stays with the administrators."""

    HOMES = "homes"  # buildings and homes
    WORKERS = "workers"  # workers, staff and checks
    REPORT = "report"  # numbers and files without wages


# --- Organisations (societies and staffing agencies) ----------------------------
class OrganisationKind(StrEnum):
    SOCIETY = "society"
    STAFFING_AGENCY = "staffing_agency"


class ApplicationStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"


class RosterStatus(StrEnum):
    """A worker on the list of an agency or society."""

    INVITED = "invited"  # waiting for the worker's answer
    ACTIVE = "active"  # the worker accepted
    DECLINED = "declined"
    ENDED = "ended"


class PlacementStatus(StrEnum):
    """An agency's worker in a household."""

    PROPOSED = "proposed"  # waiting for the worker
    ACCEPTED = "accepted"  # the worker accepted; waiting for the household
    ACTIVE = "active"  # the household approved: "placed"
    ON_LEAVE = "on_leave"
    REPLACED = "replaced"
    ENDED = "ended"
    DECLINED = "declined"
    CANCELLED = "cancelled"


OPEN_PLACEMENTS = (
    PlacementStatus.PROPOSED.value,
    PlacementStatus.ACCEPTED.value,
    PlacementStatus.ACTIVE.value,
    PlacementStatus.ON_LEAVE.value,
)


# ISO 639-1 codes. The UI ships English and Hindi today; the others are accepted
# so new translations can be added without a schema change.
SUPPORTED_LANGUAGES = ("en", "hi", "te", "ta", "kn", "mr", "bn")


# --- M4: employment ------------------------------------------------------------
class ConnectionRequestStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    CANCELLED = "cancelled"


class EmploymentStatus(StrEnum):
    ACTIVE = "active"
    ENDED = "ended"


class EndedBy(StrEnum):
    WORKER = "worker"
    EMPLOYER = "employer"
    ACCOUNT_CLOSED = "account_closed"


class QuestionTopic(StrEnum):
    """What a worker can say is not right about a job."""

    SALARY = "salary"
    START_DATE = "start_date"
    END_DATE = "end_date"
    WORK = "work"
    WORKING_TIMES = "working_times"
    PAYMENT_DAY = "payment_day"
    HOUSEHOLD = "household"
    OTHER = "other"


class QuestionStatus(StrEnum):
    OPEN = "open"
    CORRECTED = "corrected"  # the household changed the detail
    KEPT = "kept"  # the household says it is right as it is
    WITHDRAWN = "withdrawn"  # by the worker


class EmploymentField(StrEnum):
    """Details whose old and new values are kept when they change."""

    WORK_DESCRIPTION = "work_description"
    START_DATE = "start_date"
    END_DATE = "end_date"
    PAYMENT_DAY = "payment_day"


class ProposalStatus(StrEnum):
    """New working times that one side suggests and the other side answers."""

    PENDING = "pending"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    CANCELLED = "cancelled"


# --- M5: salary ----------------------------------------------------------------
class TransactionType(StrEnum):
    SALARY_PAYMENT = "salary_payment"  # money paid against a month's salary
    ADVANCE_DEDUCTION = "advance_deduction"  # part of an advance recovered from a month's salary
    BONUS = "bonus"  # extra money; never counted against salary
    ADJUSTMENT = "adjustment"  # +/- change to what is due for a month (arrears, unpaid leave...)
    OVERTIME = "overtime"  # extra hours x hourly rate; part of what is due for the month


class PaymentMethod(StrEnum):
    CASH = "cash"
    UPI = "upi"
    BANK_TRANSFER = "bank_transfer"
    CHEQUE = "cheque"
    OTHER = "other"


class AdvanceStatus(StrEnum):
    OUTSTANDING = "outstanding"
    PARTIALLY_RECOVERED = "partially_recovered"
    RECOVERED = "recovered"
    WAIVED = "waived"


class WorkerResponse(StrEnum):
    """The worker's answer to a salary record the employer entered."""

    PENDING = "pending"
    ACKNOWLEDGED = "acknowledged"
    DISPUTED = "disputed"


class RecordAction(StrEnum):
    """One step in the life of a payment or an advance."""

    RECORDED = "recorded"
    CONFIRMED = "confirmed"  # by the worker
    DISPUTED = "disputed"  # by the worker
    REPLIED = "replied"  # by the household, after the worker disagreed
    CANCELLED = "cancelled"
    WAIVED = "waived"


# --- M6: attendance and leave ---------------------------------------------------
class AttendanceStatus(StrEnum):
    PENDING = "pending"  # waiting for the household
    CONFIRMED = "confirmed"
    DISPUTED = "disputed"
    CANCELLED = "cancelled"  # by the worker


class AttendanceSource(StrEnum):
    CHECK_IN = "check_in"  # pressed the button; the time is the server's
    ADDED_LATER = "added_later"  # the worker wrote the times down later


class AttendanceAction(StrEnum):
    CHECKED_IN = "checked_in"
    CHECKED_OUT = "checked_out"
    ADDED = "added"
    CORRECTED = "corrected"
    CANCELLED = "cancelled"
    CONFIRMED = "confirmed"
    DISPUTED = "disputed"
    REOPENED = "reopened"  # the household took its confirmation back


class LeaveReason(StrEnum):
    SICK = "sick"
    FAMILY = "family"
    PERSONAL = "personal"
    OTHER = "other"


class LeaveStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    CANCELLED = "cancelled"


# --- M7: schemes, papers and the money plan ---------------------------------------
class SchemeCategory(StrEnum):
    WORKER_CARD = "worker_card"
    PENSION = "pension"
    INSURANCE = "insurance"
    HEALTH = "health"
    FAMILY = "family"
    FOOD = "food"
    HOME = "home"
    SAVINGS = "savings"
    EDUCATION = "education"


class SchemeGroup(StrEnum):
    """The six headings of the scheme list."""

    HEALTH = "health"
    PENSION = "pension"
    FINANCIAL = "financial"
    EDUCATION = "education"
    HOUSING = "housing"
    OTHER = "other"


SCHEME_GROUPS = {
    SchemeCategory.HEALTH: SchemeGroup.HEALTH,
    SchemeCategory.PENSION: SchemeGroup.PENSION,
    SchemeCategory.INSURANCE: SchemeGroup.FINANCIAL,
    SchemeCategory.FAMILY: SchemeGroup.FINANCIAL,
    SchemeCategory.SAVINGS: SchemeGroup.FINANCIAL,
    SchemeCategory.EDUCATION: SchemeGroup.EDUCATION,
    SchemeCategory.HOME: SchemeGroup.HOUSING,
    SchemeCategory.FOOD: SchemeGroup.OTHER,
    SchemeCategory.WORKER_CARD: SchemeGroup.OTHER,
}


class ApplyAt(StrEnum):
    """Where people apply for a scheme."""

    ONLINE = "online"
    OFFICE = "office"
    BOTH = "both"


class WelfareStatus(StrEnum):
    """What the worker wrote down about an application. The government decides, not this app."""

    PLANNED = "planned"
    APPLIED = "applied"
    PAPERS_NEEDED = "papers_needed"  # the office asked for more
    APPROVED = "approved"
    REJECTED = "rejected"


class DocumentKind(StrEnum):
    """Papers a worker can tick. Their numbers are never stored; a copy only if the worker adds one."""

    AADHAAR = "aadhaar"
    AADHAAR_PHONE = "aadhaar_phone"  # a mobile number linked with Aadhaar
    PAN = "pan"
    VOTER_ID = "voter_id"
    ADDRESS_PROOF = "address_proof"
    PHOTO = "photo"
    BANK_PASSBOOK = "bank_passbook"
    RATION_CARD = "ration_card"
    INCOME_CERTIFICATE = "income_certificate"
    BIRTH_CERTIFICATE = "birth_certificate"
    MOTHER_CHILD_CARD = "mother_child_card"
    ESHRAM_CARD = "eshram_card"


# A copy can also be of another paper.
FILE_KINDS = (*(kind.value for kind in DocumentKind), "other")
FILE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf"}
MAX_FILE_BYTES = 5 * 1024 * 1024
FILE_BUCKET = "worker-files"


class ExpenseCategory(StrEnum):
    RENT = "rent"
    FOOD = "food"
    SCHOOL = "school"
    HEALTH = "health"
    TRAVEL = "travel"
    PHONE = "phone"
    BILLS = "bills"  # electricity, water, cooking gas
    LOAN = "loan"
    FAMILY = "family"  # sent home
    OTHER = "other"


class IncomeCategory(StrEnum):
    """Money that does not come through a household in this app."""

    OTHER_WORK = "other_work"
    FAMILY = "family"
    GOVERNMENT = "government"
    OTHER = "other"


# --- M8: help with money and with papers --------------------------------------------
class AssistancePurpose(StrEnum):
    HEALTH = "health"
    SCHOOL = "school"
    RENT = "rent"
    FAMILY = "family"  # a wedding, a funeral, someone at home needs money
    INSURANCE = "insurance"  # a share of an insurance, for example a government scheme
    PENSION = "pension"
    OTHER = "other"


class AssistanceKind(StrEnum):
    GIFT = "gift"  # a contribution, nothing to pay back
    LOAN = "loan"  # the worker wants to pay it back
    OTHER = "other"  # help that is not money


class PaperHelpKind(StrEnum):
    """What a volunteer can help with."""

    IDENTITY_PAPERS = "identity_papers"  # Aadhaar, PAN, voter ID
    BANK = "bank"
    RATION_CARD = "ration_card"
    SCHEME = "scheme"
    HEALTH_PAPERS = "health_papers"
    SCHOOL_PAPERS = "school_papers"
    LETTERS = "letters"  # reading or writing a letter or a form
    OTHER = "other"


class HelpTime(StrEnum):
    """When somebody has time. Stored as a bit mask, in this order: 1, 2, 4, 8, 16, 32."""

    WEEKDAY_MORNING = "weekday_morning"
    WEEKDAY_AFTERNOON = "weekday_afternoon"
    WEEKDAY_EVENING = "weekday_evening"
    WEEKEND_MORNING = "weekend_morning"
    WEEKEND_AFTERNOON = "weekend_afternoon"
    WEEKEND_EVENING = "weekend_evening"


class VolunteerStatus(StrEnum):
    PENDING = "pending"  # waiting for the BenefitShare team
    ACTIVE = "active"
    PAUSED = "paused"  # by the volunteer
    REJECTED = "rejected"  # can ask again
    STOPPED = "stopped"  # by the BenefitShare team, for good


class PaperHelpStatus(StrEnum):
    OPEN = "open"
    MATCHED = "matched"
    DONE = "done"
    CANCELLED = "cancelled"


class MatchStatus(StrEnum):
    OFFERED = "offered"  # waiting for the worker
    ACCEPTED = "accepted"  # both see each other's name and number
    DECLINED = "declined"
    WITHDRAWN = "withdrawn"  # by the volunteer
    ENDED = "ended"  # by the worker
    DONE = "done"


class SocietyHomeStatus(StrEnum):
    """Does this home belong to the society? Both sides have to agree."""

    WAITING_SOCIETY = "waiting_society"  # the household asked
    WAITING_HOUSEHOLD = "waiting_household"  # the society asked
    CONFIRMED = "confirmed"
    DECLINED = "declined"
    ENDED = "ended"


class HomeWorkerStatus(StrEnum):
    """Does this worker work in this home? The worker is asked first, then the household."""

    WAITING_WORKER = "waiting_worker"
    WAITING_HOUSEHOLD = "waiting_household"
    CONFIRMED = "confirmed"
    DECLINED = "declined"
    ENDED = "ended"


class CheckKind(StrEnum):
    """What a society looked at. Never the number of a document."""

    IDENTITY = "identity"
    ADDRESS = "address"
    POLICE = "police"
    REFERENCE = "reference"


class MessageChannel(StrEnum):
    WHATSAPP = "whatsapp"
    SMS = "sms"


class DeliveryStatus(StrEnum):
    """A WhatsApp message or SMS. Only the provider's answers may move it past "queued"."""

    QUEUED = "queued"
    SENT = "sent"  # accepted by the provider
    DELIVERED = "delivered"
    READ = "read"
    FAILED = "failed"
    SKIPPED = "skipped"  # switched off by the user in the meantime
    SIMULATED = "simulated"  # test mode: nothing was sent


# Upper bound for any single amount (INR). Catches typing mistakes such as extra zeros.
MAX_AMOUNT = 10_000_000
