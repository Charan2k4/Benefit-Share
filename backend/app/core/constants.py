"""Shared domain vocabulary. These values are mirrored by CHECK constraints in
database/migrations, so the API and the database always agree."""

from collections.abc import Iterable
from enum import StrEnum


def in_list(column: str, values: Iterable[str]) -> str:
    """SQL text for a CHECK constraint: `column IN ('a', 'b')`. Fixed values only."""
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


class Role(StrEnum):
    WORKER = "worker"  # mobile number + SMS code
    EMPLOYER = "employer"  # confirmed email
    SOCIETY_ADMIN = "society_admin"  # invitation, or an approved application
    STAFFING_AGENCY = "staffing_agency"  # approved application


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


class WelfareStatus(StrEnum):
    """What the worker wrote down about an application. The government decides, not this app."""

    PLANNED = "planned"
    APPLIED = "applied"
    APPROVED = "approved"
    REJECTED = "rejected"


class DocumentKind(StrEnum):
    """Papers a worker can tick. No copies and no numbers are stored."""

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


class DeliveryStatus(StrEnum):
    """A WhatsApp message. Only the provider's answers may move it past "queued"."""

    QUEUED = "queued"
    SENT = "sent"  # accepted by WhatsApp
    DELIVERED = "delivered"
    READ = "read"
    FAILED = "failed"
    SKIPPED = "skipped"  # switched off by the user in the meantime
    SIMULATED = "simulated"  # test mode: nothing was sent


# Upper bound for any single amount (INR). Catches typing mistakes such as extra zeros.
MAX_AMOUNT = 10_000_000
