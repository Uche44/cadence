"""Progress endpoint.

The response is a direct rendering of the aggregation module. Nothing is
computed in the route, so the numbers shown are the numbers tested.
"""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session, sessionmaker

from app.checkin.catalog import MAX_UTC_OFFSET, MIN_UTC_OFFSET
from app.db import User
from app.deps import app_now, app_session_factory
from app.onboarding.dependencies import require_current_consent
from app.progress.service import ProgressView, read_progress

router = APIRouter(prefix="/progress", tags=["progress"])


class BreakdownOut(BaseModel):
    interest: str
    minutes: int
    percent: int


class ProgressDayOut(BaseModel):
    date: date
    status: str
    active_minutes: int


class ProgressOut(BaseModel):
    today: date
    week_start: date
    week_end: date
    streak_days: int
    active_minutes: int
    completed_sessions: int
    skipped_sessions: int
    pacing_rate: int
    pacing_definition: str
    breakdown: list[BreakdownOut]
    days: list[ProgressDayOut]
    has_data: bool
    insight: str | None


def _out(view: ProgressView) -> ProgressOut:
    return ProgressOut(
        today=view.today,
        week_start=view.week_start,
        week_end=view.week_end,
        streak_days=view.streak_days,
        active_minutes=view.active_minutes,
        completed_sessions=view.completed_sessions,
        skipped_sessions=view.skipped_sessions,
        pacing_rate=view.pacing_rate,
        pacing_definition=view.pacing_definition,
        breakdown=[
            BreakdownOut(interest=item.interest, minutes=item.minutes, percent=item.percent)
            for item in view.breakdown
        ],
        days=[
            ProgressDayOut(date=item.day, status=item.status, active_minutes=item.active_minutes)
            for item in view.days
        ],
        has_data=view.has_data,
        insight=view.insight,
    )


@router.get("", response_model=ProgressOut)
def read_today_progress(
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    now: datetime = Depends(app_now),
) -> ProgressOut:
    session = factory()
    try:
        return _out(read_progress(session, user, now, utc_offset_minutes))
    finally:
        session.close()
