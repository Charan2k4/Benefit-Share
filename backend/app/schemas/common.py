"""Reusable validated field types.

`StrictModel` forbids unknown fields. A request that sneaks in `role`,
`account_status`, `verification_status`, etc. is rejected with 422 instead of
being silently ignored, which makes escalation attempts visible and testable.
"""

import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.core.constants import SUPPORTED_LANGUAGES

_PHONE_SEPARATORS = re.compile(r"[\s\-()]")
_PHONE_PATTERN = re.compile(r"^\+?[0-9]{10,15}$")
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _clean_text(value: str) -> str:
    return _CONTROL_CHARS.sub("", value).strip()


def _normalize_phone(value: str | None) -> str | None:
    if value is None:
        return None
    compact = _PHONE_SEPARATORS.sub("", value)
    if compact == "":
        return None
    if not _PHONE_PATTERN.match(compact):
        raise ValueError("Enter a valid phone number with 10 to 15 digits.")
    return compact


def _check_language(value: str) -> str:
    if value not in SUPPORTED_LANGUAGES:
        raise ValueError("Choose a supported language.")
    return value


def _empty_to_none(value: str | None) -> str | None:
    if value is None:
        return None
    value = _clean_text(value)
    return value or None


FullName = Annotated[str, Field(min_length=2, max_length=100), AfterValidator(_clean_text)]
Phone = Annotated[str | None, Field(default=None, max_length=25), AfterValidator(_normalize_phone)]
Language = Annotated[str, AfterValidator(_check_language)]


def optional_text(max_length: int):
    return Annotated[str | None, Field(default=None, max_length=max_length), AfterValidator(_empty_to_none)]


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail
