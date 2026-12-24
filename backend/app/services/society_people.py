"""The administrators of a society, and telling them something."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import MembershipRole, MembershipStatus
from app.models import SocietyMember
from app.services.notifications import notify


def administrators(db: Session, society_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.scalars(
            select(SocietyMember.user_id).where(
                SocietyMember.society_id == society_id,
                SocietyMember.membership_role == MembershipRole.ADMIN.value,
                SocietyMember.status == MembershipStatus.ACTIVE.value,
            )
        )
    )


def tell(db: Session, society_id: uuid.UUID, code: str, params: dict, link: str) -> None:
    for user_id in administrators(db, society_id):
        notify(db, user_id, code, params, link)
