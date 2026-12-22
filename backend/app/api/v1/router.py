from fastapi import APIRouter

from app.api.v1.endpoints import (
    employer,
    employments,
    health,
    invitations,
    me,
    notifications,
    onboarding,
    society,
    worker,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(me.router)
api_router.include_router(onboarding.router)
api_router.include_router(invitations.router)
api_router.include_router(worker.router)
api_router.include_router(employer.router)
api_router.include_router(society.router)
api_router.include_router(employments.router)
api_router.include_router(notifications.router)
