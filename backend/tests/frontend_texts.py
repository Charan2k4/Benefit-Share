"""The words for messages, alerts, tips and errors live in the frontend (frontend/src/i18n).

The API sends codes with a few values. Without words for a code, people would see
a technical name; without the right values, a sentence with holes. So the test
client and the database fixture (conftest.py) check everything that any test
makes the application send.
"""

import re
from collections.abc import Iterator, Mapping
from pathlib import Path

I18N = Path(__file__).resolve().parents[2] / "frontend" / "src" / "i18n"
_ENTRY = re.compile(
    r"^\s*(?:'(?P<quoted>[\w.]+)'|(?P<plain>\w+)):\s*(?P<quote>['\"`])(?P<words>.*?)(?<!\\)(?P=quote),", re.M | re.S
)


def _read(*files: Path) -> dict[str, set[str]]:
    """Key -> the names of the values its sentence needs."""
    source = "\n".join(file.read_text(encoding="utf-8") for file in files)
    return {
        entry["quoted"] or entry["plain"]: set(re.findall(r"\{(\w+)\}", entry["words"]))
        for entry in _ENTRY.finditer(source)
    }


# The frontend's own tests check that the other languages have the same keys and values.
SENTENCES = _read(*sorted((I18N / "en").glob("*.ts")))
# English shows the message of the server, so only the other languages have a list.
ERRORS = _read(I18N / "hi" / "apiErrors.ts")


def problem(prefix: str, code: str, params: Mapping) -> str | None:
    """What is wrong with a code that the application sends, or None."""
    needed = SENTENCES.get(f"{prefix}.{code}")
    if needed is None:
        return f"no words for {prefix}.{code}"
    missing = needed - {name for name, value in params.items() if value is not None}
    return f"{prefix}.{code} needs {sorted(missing)}" if missing else None


def _codes(body: object) -> Iterator[tuple[str, str, Mapping]]:
    """Every alert, message, tip and history entry in the answer of the API."""
    if isinstance(body, list):
        for item in body:
            yield from _codes(item)
    elif isinstance(body, dict):
        if "action" in body and "actor_role" in body:
            yield "history", body["action"], body["details"]
        elif {"action", "by", "details"} <= body.keys():
            yield "operatorLog", body["action"], body["details"]
        elif "code" in body and isinstance(body.get("params"), dict):
            prefix = "alerts" if "level" in body else "notifications" if "read_at" in body else "tip"
            yield prefix, body["code"], body["params"]
        else:
            yield from _codes(list(body.values()))


def problems_in(status: int, body: object) -> list[str]:
    if status >= 400:
        code = body.get("error", {}).get("code") if isinstance(body, dict) else None
        return [f"no words for the error {code}"] if code and code not in ERRORS else []
    return [text for text in (problem(*found) for found in _codes(body)) if text]
