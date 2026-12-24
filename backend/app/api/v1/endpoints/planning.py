"""The money plan (M7). Only for the worker: no other role has an endpoint for it."""

import uuid

from fastapi import APIRouter, status

from app.api.deps import DbSession, WorkerProfileDep
from app.api.params import MonthQuery, chosen_month
from app.models import MoneyEntry
from app.schemas.planning import (
    MoneyEntryCreate,
    MoneyEntryOut,
    MoneyEntryValues,
    MoneyPlan,
    SavingsEntryCreate,
    SavingsGoalSave,
)
from app.services import planning

router = APIRouter(prefix="/worker/money-plan", tags=["money plan"])


@router.get("", response_model=MoneyPlan)
def money_plan(profile: WorkerProfileDep, db: DbSession, month: MonthQuery = None) -> MoneyPlan:
    return planning.plan(db, profile, chosen_month(month))


@router.post("/entries", response_model=MoneyEntryOut, status_code=status.HTTP_201_CREATED)
def add_entry(data: MoneyEntryCreate, profile: WorkerProfileDep, db: DbSession) -> MoneyEntry:
    return planning.add_entry(db, profile, data)


@router.put("/entries/{entry_id}", response_model=MoneyEntryOut)
def change_entry(entry_id: uuid.UUID, data: MoneyEntryValues, profile: WorkerProfileDep, db: DbSession) -> MoneyEntry:
    return planning.change_entry(db, profile, entry_id, data)


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    planning.delete_entry(db, profile, entry_id)


@router.post("/goals", status_code=status.HTTP_204_NO_CONTENT)
def add_goal(data: SavingsGoalSave, profile: WorkerProfileDep, db: DbSession) -> None:
    planning.add_goal(db, profile, data)


@router.put("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def change_goal(goal_id: uuid.UUID, data: SavingsGoalSave, profile: WorkerProfileDep, db: DbSession) -> None:
    planning.change_goal(db, profile, goal_id, data)


@router.post("/goals/{goal_id}/close", status_code=status.HTTP_204_NO_CONTENT)
def close_goal(goal_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    planning.close_goal(db, profile, goal_id)


@router.post("/savings", status_code=status.HTTP_204_NO_CONTENT)
def add_savings(data: SavingsEntryCreate, profile: WorkerProfileDep, db: DbSession) -> None:
    planning.add_savings(db, profile, data)


@router.delete("/savings/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_savings(entry_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    planning.delete_savings(db, profile, entry_id)
