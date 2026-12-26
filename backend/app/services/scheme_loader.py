"""Copies app/data/welfare_schemes.json into the database: `python -m app.cli load-schemes`.

To change or add a scheme: compare it with the official page, edit the file
(also `last_verified_on` and `sources`) and run the command again. Running it
twice changes nothing. A scheme that is no longer in the file is hidden, not
deleted, because workers may have written down an application for it.
"""

import json
from datetime import date
from pathlib import Path
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import SUPPORTED_LANGUAGES, ApplyAt, DocumentKind, SchemeCategory
from app.models import WelfareScheme, WelfareSchemeText
from app.schemas.welfare import Answers

DATA_FILE = Path(__file__).resolve().parents[1] / "data" / "welfare_schemes.json"
REQUIRED_LANGUAGES = ("en", "hi")

Sentence = Annotated[str, Field(min_length=2, max_length=400)]
OfficialUrl = Annotated[str, Field(pattern=r"^https://[a-z0-9.-]+\.in(/\S*)?$")]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RuleData(_Strict):
    """Checked here once, so that a typing mistake in the file is found while loading."""

    q: str | None = None
    is_: bool | None = Field(default=None, alias="is")
    in_: list[str] | None = Field(default=None, alias="in")
    min: int | None = None
    max: int | None = None
    unsure: list[str | int] | None = None
    any: list["RuleData | None"] | None = None

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        if self.any is not None:
            if self.model_fields_set != {"any"} or len(self.any) < 2:
                raise ValueError('"any" stands alone and needs at least two rules')
            return self
        has_range = self.min is not None or self.max is not None
        if self.q is None or sum([self.is_ is not None, self.in_ is not None, has_range]) != 1:
            raise ValueError('a rule needs "q" and one of "is", "in", "min"/"max"')
        for value in [self.is_, self.min, self.max, *(self.in_ or []), *(self.unsure or [])]:
            if value is not None:
                Answers.model_validate({self.q: value}, strict=True)  # the question and the answer exist
        return self


class _Texts(_Strict):
    name: Annotated[str, Field(min_length=2, max_length=120)]
    official_name: Annotated[str, Field(min_length=2, max_length=120)]
    purpose: Sentence
    benefits: Annotated[list[Sentence], Field(min_length=1)]
    steps: Annotated[list[Sentence], Field(min_length=1)]
    notes: list[Sentence] = []
    check_note: Sentence | None = None


class _Line(_Strict):
    """One sentence in every language. A new language is one more key."""

    model_config = ConfigDict(extra="allow")
    __pydantic_extra__: dict[str, Sentence]

    def languages(self) -> set[str]:
        return set(self.__pydantic_extra__)

    def in_language(self, language: str) -> str:
        return self.__pydantic_extra__[language]


class _Condition(_Line):
    rule: RuleData | None


class _Document(_Line):
    kind: DocumentKind | None


class SchemeData(_Strict):
    slug: Annotated[str, Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=60)]
    category: SchemeCategory
    official_url: OfficialUrl
    apply_url: OfficialUrl | None
    apply_at: ApplyAt
    phones: list[Annotated[str, Field(pattern=r"^[0-9-]{4,15}$")]]
    sources: Annotated[list[OfficialUrl], Field(min_length=1)]
    last_verified_on: date
    needs_check: bool = False
    have_rule: RuleData | None
    conditions: Annotated[list[_Condition], Field(min_length=1)]
    documents: Annotated[list[_Document], Field(min_length=1)]
    texts: dict[Literal[SUPPORTED_LANGUAGES], _Texts]

    @model_validator(mode="after")
    def _same_languages_everywhere(self) -> Self:
        languages = set(self.texts)
        if not languages >= set(REQUIRED_LANGUAGES):
            raise ValueError("texts are needed in English and Hindi")
        if any(line.languages() != languages for line in [*self.conditions, *self.documents]):
            raise ValueError("every condition and document needs the same languages as the texts")
        if any((text.check_note is not None) != self.needs_check for text in self.texts.values()):
            raise ValueError("needs_check and check_note belong together")
        return self


class SchemeFile(_Strict):
    schemes: list[SchemeData]

    @model_validator(mode="after")
    def _unique(self) -> Self:
        slugs = [scheme.slug for scheme in self.schemes]
        if len(slugs) != len(set(slugs)):
            raise ValueError("two schemes have the same slug")
        return self


def read(path: Path = DATA_FILE) -> list[SchemeData]:
    return SchemeFile.model_validate(json.loads(path.read_text(encoding="utf-8"))).schemes


def _rule(rule: RuleData | None) -> dict | None:
    return rule.model_dump(by_alias=True, exclude_unset=True) if rule else None


def _write(scheme: WelfareScheme, data: SchemeData, position: int) -> None:
    scheme.category = data.category.value
    scheme.position = position
    scheme.official_url = data.official_url
    scheme.apply_url = data.apply_url
    scheme.apply_at = data.apply_at.value
    scheme.phones = data.phones
    scheme.sources = data.sources
    scheme.last_verified_on = data.last_verified_on
    scheme.needs_check = data.needs_check
    scheme.rules = [_rule(condition.rule) for condition in data.conditions]
    scheme.have_rule = _rule(data.have_rule)
    scheme.document_kinds = [document.kind for document in data.documents]
    scheme.active = True
    saved = {text.language: text for text in scheme.texts}
    for language, texts in data.texts.items():
        values = texts.model_dump() | {
            "conditions": [line.in_language(language) for line in data.conditions],
            "documents": [line.in_language(language) for line in data.documents],
        }
        row = saved.pop(language, None)
        if row is None:
            scheme.texts.append(WelfareSchemeText(language=language, **values))
        else:
            for name, value in values.items():
                setattr(row, name, value)
    for row in saved.values():
        scheme.texts.remove(row)


def load(db: Session, path: Path = DATA_FILE) -> dict[str, int]:
    """Returns how many schemes are shown and how many were hidden now."""
    schemes = read(path)
    saved = {scheme.slug: scheme for scheme in db.scalars(select(WelfareScheme))}
    for position, data in enumerate(schemes, start=1):
        scheme = saved.pop(data.slug, None)
        if scheme is None:
            scheme = WelfareScheme(slug=data.slug)
            db.add(scheme)
        _write(scheme, data, position)
    hidden = [scheme for scheme in saved.values() if scheme.active]
    for scheme in hidden:
        scheme.active = False
    db.commit()
    return {"shown": len(schemes), "hidden": len(hidden)}
