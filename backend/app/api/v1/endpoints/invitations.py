"""Public invitation check, used by the society-admin registration page.

It only READS an invitation when given its secret token. It cannot create,
list or accept invitations.
"""

from fastapi import APIRouter

from app.api.deps import DbSession
from app.schemas.society import InvitationValidateRequest, InvitationValidateResponse
from app.services.invitations import get_valid_invitation

router = APIRouter(prefix="/invitations", tags=["invitations"])


@router.post("/validate", response_model=InvitationValidateResponse)
def validate_invitation(request: InvitationValidateRequest, db: DbSession) -> InvitationValidateResponse:
    # POST keeps the token out of URLs and server access logs.
    invitation, society = get_valid_invitation(db, request.token)
    return InvitationValidateResponse(
        valid=True,
        society_name=society.society_name,
        invited_email=invitation.invited_email,
        expires_at=invitation.expires_at,
    )
