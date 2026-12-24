"""Files that people open in Excel, Numbers or Google Sheets."""

import csv
import io
import re
from collections.abc import Iterable

_NUMBER = re.compile(r"-?\d+(\.\d+)?")


def _cell(value: object) -> str:
    """Names and notes are typed by people. A text that starts like a formula would be
    calculated by the spreadsheet, so it gets an apostrophe and stays text."""
    text = "" if value is None else str(value)
    if text.startswith(("=", "+", "-", "@", "\t", "\r")) and not _NUMBER.fullmatch(text):
        return f"'{text}"
    return text


def csv_text(rows: Iterable[Iterable[object]]) -> str:
    out = io.StringIO()
    csv.writer(out).writerows([_cell(value) for value in row] for row in rows)
    return "\ufeff" + out.getvalue()  # this mark tells Excel that the text may be in Hindi
