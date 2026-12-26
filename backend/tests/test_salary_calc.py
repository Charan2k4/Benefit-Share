"""Unit tests for the pure salary arithmetic (no database)."""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace

from app.services import salary_calc

DEC = date(2026, 12, 1)
NOV = date(2026, 11, 1)
TODAY = date(2026, 12, 20)


def employment(start=date(2026, 11, 10), end=None):
    return SimpleNamespace(start_date=start, end_date=end)


def arrangement(amount, effective, created=0):
    return SimpleNamespace(
        monthly_amount=Decimal(amount),
        effective_from=effective,
        created_at=datetime(2026, 1, 1, 0, 0, created, tzinfo=UTC),
    )


def txn(kind, amount, month=DEC, voided=False, advance_id=None, answer="acknowledged"):
    return SimpleNamespace(
        transaction_type=kind,
        amount=Decimal(amount),
        period_month=month,
        voided_at=datetime.now(UTC) if voided else None,
        advance_id=advance_id,
        worker_status=answer,
    )


def advance(amount, given_on=DEC, status="outstanding"):
    return SimpleNamespace(
        id=uuid.uuid4(),
        amount=Decimal(amount),
        given_on=given_on,
        voided_at=None,
        status=status,
        worker_status="acknowledged",
    )


def test_specification_example():
    adv = advance(1000)
    figures = salary_calc.compute_month(
        employment(),
        DEC,
        [arrangement(5000, NOV)],
        [txn("salary_payment", 2000), txn("advance_deduction", 1000, advance_id=adv.id)],
        [adv],
        TODAY,
    )
    assert figures.outstanding == Decimal("2000.00")
    assert figures.advances_given == Decimal("1000.00")


def test_latest_arrangement_wins_and_history_applies_to_past_months():
    arrangements = [arrangement(5000, NOV, 1), arrangement(5500, DEC, 2), arrangement(5200, DEC, 3)]
    assert salary_calc.salary_for_month(arrangements, NOV) == Decimal("5000.00")
    assert salary_calc.salary_for_month(arrangements, DEC) == Decimal("5200.00")  # newest row for same month


def test_bonus_and_voided_rows_do_not_reduce_salary():
    figures = salary_calc.compute_month(
        employment(),
        DEC,
        [arrangement(5000, NOV)],
        [txn("bonus", 700), txn("salary_payment", 4000, voided=True)],
        [],
        TODAY,
    )
    assert figures.outstanding == Decimal("5000.00")
    assert figures.bonuses == Decimal("700.00")
    assert figures.total_received == Decimal("700.00")


def test_months_outside_employment_have_no_salary():
    ended = employment(start=date(2026, 6, 1), end=date(2026, 11, 15))
    figures = salary_calc.compute_month(ended, DEC, [arrangement(5000, date(2026, 6, 1))], [], [], TODAY)
    assert (figures.active, figures.due) == (False, Decimal("0.00"))
    assert salary_calc.employment_months(ended, TODAY)[-1] == NOV
    assert salary_calc.employment_months(employment(start=date(2027, 1, 1)), TODAY) == []


def test_advance_remaining_ignores_voided_deductions_and_waivers():
    adv = advance(1000)
    rows = [
        txn("advance_deduction", 300, advance_id=adv.id),
        txn("advance_deduction", 500, voided=True, advance_id=adv.id),
    ]
    assert salary_calc.advance_remaining(adv, rows) == Decimal("700.00")
    adv.status = "waived"
    assert salary_calc.advance_remaining(adv, rows) == Decimal("0.00")
