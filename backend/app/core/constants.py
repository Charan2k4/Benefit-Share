"""Shared domain vocabulary. These values are mirrored by CHECK constraints in
database/migrations, so the API and the database always agree."""

from enum import StrEnum


class Role(StrEnum):
    WORKER = "worker"
    EMPLOYER = "employer"
    SOCIETY_ADMIN = "society_admin"


# Roles anyone may choose at public registration. SOCIETY_ADMIN is invitation-only.
PUBLIC_REGISTRATION_ROLES = (Role.WORKER, Role.EMPLOYER)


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


# Upper bound for any single amount (INR). Catches typing mistakes such as extra zeros.
MAX_AMOUNT = 10_000_000
