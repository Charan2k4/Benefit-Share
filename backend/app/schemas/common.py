"""Reusable validated field types.

`StrictModel` forbids unknown fields. A request that sneaks in `role`,
`account_status`, `verification_status`, etc. is rejected with 422 instead of
being silently ignored, which makes escalation attempts visible and testable.
"""

import re
from datetime import time
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.core.constants import SUPPORTED_LANGUAGES

_PHONE_SEPARATORS = re.compile(r"[\s\-().]")
_E164 = re.compile(r"^\+[1-9][0-9]{7,14}$")
_INDIAN_MOBILE = re.compile(r"^\+91[6-9][0-9]{9}$")
DEFAULT_COUNTRY_CODE = "+91"
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _clean_text(value: str) -> str:
    return _CONTROL_CHARS.sub("", value).strip()


def normalize_phone(value: str) -> str:
    """Store every number the same way, with its country code (E.164).

    "98765 43210", "098765-43210" and "+91 98765 43210" all become
    "+919876543210". Numbers from other countries must include the "+" code.
    """
    compact = _PHONE_SEPARATORS.sub("", value)
    if compact.startswith("00"):
        compact = "+" + compact[2:]
    if not compact.startswith("+"):
        if len(compact) == 10:
            compact = DEFAULT_COUNTRY_CODE + compact
        elif len(compact) == 11 and compact.startswith("0"):
            compact = DEFAULT_COUNTRY_CODE + compact[1:]
        elif len(compact) == 12 and compact.startswith("91"):
            compact = "+" + compact
    if not _E164.match(compact):
        raise ValueError("Enter a valid phone number. For other countries, start with + and the country code.")
    if compact.startswith(DEFAULT_COUNTRY_CODE) and len(compact) != 13:
        raise ValueError("An Indian phone number has 10 digits.")
    return compact


def _optional_phone(value: str | None) -> str | None:
    return normalize_phone(value) if value and value.strip() else None


def _mobile_phone(value: str) -> str:
    phone = normalize_phone(value)
    if phone.startswith(DEFAULT_COUNTRY_CODE) and not _INDIAN_MOBILE.match(phone):
        raise ValueError("Enter a mobile number. Indian mobile numbers start with 6, 7, 8 or 9.")
    return phone


def _check_language(value: str) -> str:
    if value not in SUPPORTED_LANGUAGES:
        raise ValueError("Choose a supported language.")
    return value


def _empty_to_none(value: str | None) -> str | None:
    if value is None:
        return None
    value = _clean_text(value)
    return value or None


def _whole_minutes(value: time) -> time:
    return value.replace(second=0, microsecond=0, tzinfo=None)


# A time on the clock, such as "08:00".
ClockTime = Annotated[time, AfterValidator(_whole_minutes)]
FullName = Annotated[str, Field(min_length=2, max_length=100), AfterValidator(_clean_text)]
# A contact number the user may leave empty.
Phone = Annotated[str | None, Field(default=None, max_length=25), AfterValidator(_optional_phone)]
# A contact number that must be given (landlines allowed).
RequiredPhone = Annotated[str, Field(max_length=25), AfterValidator(normalize_phone)]
# A number that must be able to receive an SMS code.
MobilePhone = Annotated[str, Field(max_length=25), AfterValidator(_mobile_phone)]
Language = Annotated[str, AfterValidator(_check_language)]


def optional_text(max_length: int):
    return Annotated[str | None, Field(default=None, max_length=max_length), AfterValidator(_empty_to_none)]


def required_text(max_length: int, min_length: int = 2):
    return Annotated[str, Field(min_length=min_length, max_length=max_length), AfterValidator(_clean_text)]


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail
