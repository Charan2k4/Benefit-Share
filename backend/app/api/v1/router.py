from fastapi import APIRouter

from app.api.v1.endpoints import (
    agency,
    assistance,
    demo,
    employer,
    employments,
    files,
    health,
    invitations,
    me,
    notifications,
    office,
    onboarding,
    operator,
    passport,
    planning,
    schemes,
    society,
    volunteers,
    webhooks,
    work_records,
    workdays,
    worker,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(demo.router)
api_router.include_router(me.router)
api_router.include_router(onboarding.router)
api_router.include_router(invitations.router)
api_router.include_router(worker.router)
api_router.include_router(employer.router)
api_router.include_router(society.router)
api_router.include_router(office.router)
api_router.include_router(agency.router)
api_router.include_router(employments.router)
api_router.include_router(work_records.worker_router)
api_router.include_router(work_records.employer_router)
api_router.include_router(workdays.worker_router)
api_router.include_router(workdays.employer_router)
api_router.include_router(workdays.shared_router)
api_router.include_router(schemes.router)
api_router.include_router(schemes.worker_router)
api_router.include_router(planning.router)
api_router.include_router(passport.worker_router)
api_router.include_router(passport.public_router)
api_router.include_router(assistance.worker_router)
api_router.include_router(assistance.employer_router)
api_router.include_router(volunteers.worker_router)
api_router.include_router(volunteers.router)
api_router.include_router(files.worker_router)
api_router.include_router(files.router)
api_router.include_router(notifications.router)
api_router.include_router(webhooks.router)
api_router.include_router(operator.router)
