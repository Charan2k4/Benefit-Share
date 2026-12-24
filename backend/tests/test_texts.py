"""Every error the application can raise has words in the other languages.

Messages, alerts and tips are checked wherever a test makes the application send
one (see frontend_texts.py). Errors are rare, so here the source code is searched.
"""

import ast
from pathlib import Path

import app
from app.core import errors
from tests import frontend_texts

SOURCE = Path(app.__file__).parent


def _classes(parent: type) -> set[type]:
    return {parent}.union(*(_classes(child) for child in parent.__subclasses__()))


def _error_codes() -> set[str]:
    kinds = _classes(errors.AppError)
    names = {kind.__name__ for kind in kinds}
    codes = {kind.code for kind in kinds - {errors.AppError}}
    for path in SOURCE.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Call) and getattr(node.func, "id", None) in names:
                codes |= {
                    constant.value
                    for keyword in node.keywords
                    if keyword.arg == "code"
                    for constant in ast.walk(keyword.value)
                    if isinstance(constant, ast.Constant) and isinstance(constant.value, str)
                }
    return codes


def test_every_error_has_words():
    codes = _error_codes()
    assert len(codes) > 60  # the search works
    assert sorted(codes - frontend_texts.ERRORS.keys()) == []


def test_the_texts_are_found():
    assert frontend_texts.SENTENCES["notifications.connection_approved"] == {"employer_name"}
    assert (
        frontend_texts.problem("notifications", "no_such_message", {}) == "no words for notifications.no_such_message"
    )
    assert "employer_name" in frontend_texts.problem("notifications", "connection_approved", {"worker_name": "Lakshmi"})
    assert frontend_texts.problems_in(409, {"error": {"code": "no_such_error"}}) == [
        "no words for the error no_such_error"
    ]
    assert frontend_texts.problems_in(200, {"alerts": [{"code": "nothing", "params": {}, "level": "info"}]})
