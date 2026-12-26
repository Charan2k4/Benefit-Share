"""Only on the demo website (DEMO_MODE=true). Everywhere else these addresses do not exist."""

from fastapi import APIRouter

from app.api.deps import DbSession
from app.core.config import get_settings
from app.schemas.demo import DemoPerson, DemoSession, DemoStart
from app.services import demo_access

router = APIRouter(prefix="/demo", tags=["demo"])


@router.get("/people", response_model=list[DemoPerson])
def sample_people(db: DbSession) -> list[DemoPerson]:
    demo_access.require_demo(get_settings())
    return demo_access.people(db)


@router.post("/session", response_model=DemoSession)
def start_session(data: DemoStart, db: DbSession) -> DemoSession:
    """Look around as this sample person. Nothing can be changed."""
    settings = get_settings()
    demo_access.require_demo(settings)
    return demo_access.start(db, settings, data.role)
