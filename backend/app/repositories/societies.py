import uuid
from datetime import datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.constants import EmploymentStatus, MembershipRole, MembershipStatus, SocietyHomeStatus
from app.models import Employment, Society, SocietyHousehold, SocietyInvitation, SocietyMember


class SocietyRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def get(self, society_id: uuid.UUID) -> Society | None:
        return self._db.get(Society, society_id)

    def list_directory(self) -> list[Society]:
        return list(self._db.scalars(select(Society).order_by(Society.society_name)))

    def get_admin_membership(self, user_id: uuid.UUID) -> SocietyMember | None:
        return self._db.scalar(
            select(SocietyMember).where(
                SocietyMember.user_id == user_id,
                SocietyMember.membership_role == MembershipRole.ADMIN.value,
                SocietyMember.status == MembershipStatus.ACTIVE.value,
            )
        )

    def count_administrators(self, society_id: uuid.UUID) -> int:
        return self._db.scalar(
            select(func.count())
            .select_from(SocietyMember)
            .where(
                SocietyMember.society_id == society_id,
                SocietyMember.membership_role == MembershipRole.ADMIN.value,
                SocietyMember.status == MembershipStatus.ACTIVE.value,
            )
        )

    def count_workers_in_homes(self, society_id: uuid.UUID) -> int:
        """How many different people work in the society's confirmed homes. Only the number leaves."""
        return self._db.scalar(
            select(func.count(func.distinct(Employment.worker_id)))
            .join(SocietyHousehold, SocietyHousehold.employer_id == Employment.employer_id)
            .where(
                SocietyHousehold.society_id == society_id,
                SocietyHousehold.status == SocietyHomeStatus.CONFIRMED.value,
                Employment.status == EmploymentStatus.ACTIVE.value,
            )
        )


class InvitationRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def get_by_token_hash(self, token_hash: str) -> SocietyInvitation | None:
        return self._db.scalar(select(SocietyInvitation).where(SocietyInvitation.invitation_token_hash == token_hash))

    def revoke_pending_for(self, society_id: uuid.UUID, email: str, now: datetime) -> None:
        self._db.execute(
            update(SocietyInvitation)
            .where(
                SocietyInvitation.society_id == society_id,
                SocietyInvitation.invited_email == email,
                SocietyInvitation.used_at.is_(None),
                SocietyInvitation.revoked_at.is_(None),
            )
            .values(revoked_at=now)
            .execution_options(synchronize_session=False)
        )

    def list_pending(self, society_id: uuid.UUID, now: datetime) -> list[SocietyInvitation]:
        return list(
            self._db.scalars(
                select(SocietyInvitation)
                .where(
                    SocietyInvitation.society_id == society_id,
                    SocietyInvitation.used_at.is_(None),
                    SocietyInvitation.revoked_at.is_(None),
                    SocietyInvitation.expires_at > now,
                )
                .order_by(SocietyInvitation.created_at.desc())
            )
        )

    def mark_used(self, invitation_id: uuid.UUID, user_id: uuid.UUID, now: datetime) -> bool:
        """Atomically claim an invitation. Returns False if someone else used it first."""
        result = self._db.execute(
            update(SocietyInvitation)
            .where(
                SocietyInvitation.id == invitation_id,
                SocietyInvitation.used_at.is_(None),
                SocietyInvitation.revoked_at.is_(None),
                SocietyInvitation.expires_at > now,
            )
            .values(used_at=now, used_by=user_id)
            # The WHERE clause is decided by the database, not by objects in memory.
            .execution_options(synchronize_session=False)
        )
        return result.rowcount == 1
