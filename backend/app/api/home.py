"""The home summary.

The counts here are read back from the persisted plan, not from anything the
model claimed about itself. That keeps the home screen honest even when the
provider's output and the database disagree.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.api.onboarding import PlanningOut, RulesOut, onboarding_state
from app.api.plan import PlanSummaryOut, plan_summary
from app.checkin.catalog import MAX_UTC_OFFSET, MIN_UTC_OFFSET
from app.db import Checkin, Plan, User
from app.deps import app_now, app_registry, app_session_factory
from app.onboarding.dependencies import require_current_consent
from app.plan import read_plan
from app.safety.registry import PackRegistry

router = APIRouter(prefix="/home", tags=["home"])


class HomeOut(BaseModel):
    display_name: str
    planning: PlanningOut
    rules: RulesOut
    stale_plans: int
    plan: PlanSummaryOut


@router.get("", response_model=HomeOut)
def read_home(
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    registry: PackRegistry = Depends(app_registry),
    now: datetime = Depends(app_now),
) -> HomeOut:
    session = factory()
    try:
        state = onboarding_state(session, user, registry)
        stale = session.execute(
            select(func.count(Plan.id))
            .join(Checkin, Plan.checkin_id == Checkin.id)
            .where(Checkin.user_id == user.id, Plan.stale.is_(True))
        ).scalar_one()
        return HomeOut(
            display_name=user.display_name,
            planning=state.planning,
            rules=state.rules,
            stale_plans=int(stale),
            plan=plan_summary(read_plan(session, user, registry, now, utc_offset_minutes)),
        )
    finally:
        session.close()
