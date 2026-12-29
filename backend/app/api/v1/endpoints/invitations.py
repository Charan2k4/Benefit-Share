"""Public invitation check, used by the pages that invitation links open.

It only READS an invitation when given its secret token. It cannot create,
list or accept invitations.
"""

from fastapi import APIRouter

from app.api.deps import DbSession
from app.schemas.society import InvitationValidateRequest, InvitationValidateResponse
from app.services import society_helpers
from app.services.invitations import get_valid_invitation

router = APIRouter(prefix="/invitations", tags=["invitations"])


@router.post("/validate", response_model=InvitationValidateResponse)
def validate_invitation(request: InvitationValidateRequest, db: DbSession) -> InvitationValidateResponse:
    # POST keeps the token out of URLs and server access logs.
    if request.kind == "office_helper":
        helper, society = society_helpers.get_valid_invitation(db, request.token)
        return InvitationValidateResponse(
            valid=True,
            society_name=society.society_name,
            invited_email=helper.invited_email,
            invited_name=helper.invited_name,
            expires_at=helper.expires_at,
        )
    invitation, society = get_valid_invitation(db, request.token)
    return InvitationValidateResponse(
        valid=True,
        society_name=society.society_name,
        invited_email=invitation.invited_email,
        expires_at=invitation.expires_at,
    )
