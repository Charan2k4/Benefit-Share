"""For office helpers of a society: their own page. The society's data is under /society,
where each endpoint checks what the administrator allowed them."""

from fastapi import APIRouter

from app.api.deps import ConfirmedContact, DbSession, HelperProfileDep
from app.schemas.office import HelperJoinRequest, OfficeHome
from app.services import society_helpers

router = APIRouter(prefix="/office", tags=["office helpers"])


@router.get("/home", response_model=OfficeHome)
def office_home(profile: HelperProfileDep, db: DbSession) -> OfficeHome:
    return society_helpers.home(db, profile)


@router.post("/join", response_model=OfficeHome)
def join_again(
    data: HelperJoinRequest, profile: HelperProfileDep, contact: ConfirmedContact, db: DbSession
) -> OfficeHome:
    """A new invitation, for a helper whose earlier work ended or who was not approved."""
    return society_helpers.join_again(db, profile, contact, data.invitation_token)
