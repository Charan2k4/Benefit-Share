"""Import every model so Base.metadata knows about all tables (used by Alembic)."""

from app.models.base import Base
from app.models.employment import ConnectionRequest, Employment, Notification
from app.models.profile import EmployerProfile, Profile, WorkerProfile
from app.models.salary import SalaryAdvance, SalaryArrangement, SalaryTransaction
from app.models.society import Society, SocietyInvitation, SocietyMember

__all__ = [
    "Base",
    "ConnectionRequest",
    "EmployerProfile",
    "Employment",
    "Notification",
    "Profile",
    "SalaryAdvance",
    "SalaryArrangement",
    "SalaryTransaction",
    "Society",
    "SocietyInvitation",
    "SocietyMember",
    "WorkerProfile",
]
