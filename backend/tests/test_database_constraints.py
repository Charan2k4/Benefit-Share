"""Database-level guarantees (they hold even if application code has a bug)."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import EmployerProfile, Profile, SocietyInvitation, SocietyMember, WorkerProfile


def _profile(user_id, role="worker", email=None, **kw):
    kw.setdefault("preferred_language", "en")
    return Profile(id=user_id, full_name="Some One", email=email or f"{user_id.hex[:8]}@example.com", role=role, **kw)


def _expect_integrity_error(db, *objects):
    db.add_all(objects)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_one_profile_per_auth_user(db, make_user):
    user = make_user()
    db.add(_profile(user.id))
    db.commit()
    db.expunge_all()
    _expect_integrity_error(db, _profile(user.id, email="other@example.com"))


def test_email_is_unique_across_profiles(db, make_user):
    a, b = make_user(), make_user()
    db.add(_profile(a.id, email="same@example.com"))
    db.commit()
    _expect_integrity_error(db, _profile(b.id, email="same@example.com"))


@pytest.mark.parametrize("kwargs", [{"role": "superuser"}, {"account_status": "hacked"}, {"preferred_language": "zz"}])
def test_check_constraints_reject_invalid_values(db, make_user, kwargs):
    user = make_user()
    _expect_integrity_error(db, _profile(user.id, **kwargs))


def test_worker_details_cannot_attach_to_an_employer(db, make_user):
    user = make_user()
    db.add(_profile(user.id, role="employer"))
    db.commit()
    # Composite FK (user_id, role) -> profiles(id, role) blocks this.
    _expect_integrity_error(db, WorkerProfile(user_id=user.id))


def test_employer_details_cannot_attach_to_a_worker(db, make_user):
    user = make_user()
    db.add(_profile(user.id, role="worker"))
    db.commit()
    _expect_integrity_error(db, EmployerProfile(user_id=user.id))


def test_role_cannot_change_while_role_details_exist(db, make_user):
    user = make_user()
    db.add(_profile(user.id, role="worker"))
    db.flush()
    db.add(WorkerProfile(user_id=user.id))
    db.commit()
    profile = db.get(Profile, user.id)
    profile.role = "employer"
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_duplicate_society_membership_rejected(db, make_user, society):
    user = make_user()
    db.add(_profile(user.id, role="society_admin"))
    db.commit()
    db.add(SocietyMember(society_id=society.id, user_id=user.id, membership_role="admin", status="active"))
    db.commit()
    _expect_integrity_error(
        db, SocietyMember(society_id=society.id, user_id=user.id, membership_role="worker", status="active")
    )


def test_invitation_token_hash_is_unique(db, society):
    expires = datetime.now(UTC) + timedelta(days=1)
    token_hash = "a" * 64
    db.add(
        SocietyInvitation(
            society_id=society.id, invitation_token_hash=token_hash, invited_email="a@x.com", expires_at=expires
        )
    )
    db.commit()
    _expect_integrity_error(
        db,
        SocietyInvitation(
            society_id=society.id, invitation_token_hash=token_hash, invited_email="b@x.com", expires_at=expires
        ),
    )


def test_deleting_profile_cascades_to_role_details(db, make_user):
    user = make_user()
    db.add(_profile(user.id))
    db.flush()
    db.add(WorkerProfile(user_id=user.id))
    db.commit()
    db.delete(db.get(WorkerProfile, user.id))
    db.delete(db.get(Profile, user.id))
    db.commit()
    assert db.get(WorkerProfile, user.id) is None


def test_random_uuid_profile_without_auth_user_rejected_on_postgres(db):
    from tests.conftest import IS_POSTGRES

    if not IS_POSTGRES:
        pytest.skip("auth.users foreign key exists only in the SQL migration")
    _expect_integrity_error(db, _profile(uuid.uuid4()))
