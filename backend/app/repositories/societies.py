import uuid
from datetime import datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.constants import EmploymentStatus, MembershipRole, MembershipStatus
from app.models import EmployerProfile, Employment, Profile, Society, SocietyInvitation, SocietyMember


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

    def member_counts(self, society_id: uuid.UUID) -> dict[tuple[str, str], int]:
        rows = self._db.execute(
            select(SocietyMember.membership_role, SocietyMember.status, func.count())
            .where(SocietyMember.society_id == society_id)
            .group_by(SocietyMember.membership_role, SocietyMember.status)
        )
        return {(role, status): count for role, status, count in rows}

    def affiliated_households(
        self, society_id: uuid.UUID, limit: int = 20
    ) -> tuple[int, list[tuple[str, datetime, int]]]:
        """(total, [(household display name, affiliated since, active worker COUNT)])."""
        total = self._db.scalar(
            select(func.count()).select_from(EmployerProfile).where(EmployerProfile.society_id == society_id)
        )
        active_workers = (
            select(func.count())
            .select_from(Employment)
            .where(
                Employment.employer_id == EmployerProfile.user_id, Employment.status == EmploymentStatus.ACTIVE.value
            )
            .correlate(EmployerProfile)
            .scalar_subquery()
        )
        rows = self._db.execute(
            select(Profile.full_name, EmployerProfile.updated_at, active_workers)
            .join(Profile, Profile.id == EmployerProfile.user_id)
            .where(EmployerProfile.society_id == society_id)
            .order_by(EmployerProfile.updated_at.desc())
            .limit(limit)
        )
        return int(total or 0), [(name, since, int(count or 0)) for name, since, count in rows]

    def employment_counts(self, society_id: uuid.UUID) -> tuple[int, int]:
        """(distinct workers, active employments) in households affiliated with the society.
        Counts only: the society never receives names, salaries or payments."""
        row = self._db.execute(
            select(func.count(func.distinct(Employment.worker_id)), func.count(Employment.id))
            .join(EmployerProfile, EmployerProfile.user_id == Employment.employer_id)
            .where(EmployerProfile.society_id == society_id, Employment.status == EmploymentStatus.ACTIVE.value)
        ).one()
        return int(row[0] or 0), int(row[1] or 0)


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
