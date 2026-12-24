"""Query parameters used by several endpoints."""

from datetime import date
from typing import Annotated

from fastapi import Query

from app.core.dates import business_today, month_start, parse_month

MonthQuery = Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="YYYY-MM")]


def chosen_month(month: str | None) -> date:
    """The first day of the chosen month (default: this month)."""
    return parse_month(month) if month else month_start(business_today())
