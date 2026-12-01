"""Evening wrap-up endpoints.

The counts in the response are derived from the same block statuses the plan
screen shows, so the wrap-up cannot claim a different day from the timeline.
"""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, sessionmaker

from app.auth.dependencies import require_same_origin
from app.checkin.catalog import MAX_UTC_OFFSET, MIN_UTC_OFFSET
from app.db import CompletionOutcome, FeltRating, User
from app.deps import app_now, app_session_factory
from app.onboarding.dependencies import require_current_consent
from app.wrapup.service import (
    SKIP_REASONS,
    Outcome,
    WrapupError,
    WrapupView,
    complete_wrapup,
    read_wrapup,
    reopen_day,
)

router = APIRouter(
    prefix="/wrapup",
    tags=["wrapup"],
    dependencies=[Depends(require_same_origin)],
)


class OutcomeIn(BaseModel):
    block_id: str
    outcome: CompletionOutcome
    reason: str | None = None


class WrapupRequest(BaseModel):
    outcomes: list[OutcomeIn] = Field(default_factory=list)
    felt_rating: FeltRating


class WrapupBlockOut(BaseModel):
    id: str
    title: str
    status: str
    reason: str | None


class WrapupOut(BaseModel):
    date: date
    locked: bool
    felt_rating: str | None
    blocks: list[WrapupBlockOut]
    done_count: int
    skipped_count: int
    planned_count: int
    total_count: int
    percent_complete: int
    skip_reasons: dict[str, str]


def _out(view: WrapupView) -> WrapupOut:
    return WrapupOut(
        date=view.day,
        locked=view.locked,
        felt_rating=view.felt_rating.value if view.felt_rating else None,
        blocks=[
            WrapupBlockOut(
                id=block.id,
                title=block.title,
                status=block.status,
                reason=block.reason,
            )
            for block in view.blocks
        ],
        done_count=view.done_count,
        skipped_count=view.skipped_count,
        planned_count=view.planned_count,
        total_count=view.total_count,
        percent_complete=view.percent_complete,
        skip_reasons=SKIP_REASONS,
    )


def _run(action, *args, **kwargs) -> WrapupOut:
    try:
        return _out(action(*args, **kwargs))
    except WrapupError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error


@router.get("", response_model=WrapupOut)
def read_today_wrapup(
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    now: datetime = Depends(app_now),
) -> WrapupOut:
    session = factory()
    try:
        return _run(read_wrapup, session, user, now, utc_offset_minutes)
    finally:
        session.close()


@router.post("", response_model=WrapupOut)
def save_today_wrapup(
    payload: WrapupRequest,
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    now: datetime = Depends(app_now),
) -> WrapupOut:
    session = factory()
    try:
        outcomes = [
            Outcome(block_id=item.block_id, outcome=item.outcome, reason=item.reason)
            for item in payload.outcomes
        ]
        return _run(
            complete_wrapup,
            session,
            user,
            now,
            outcomes,
            payload.felt_rating,
            utc_offset_minutes,
        )
    finally:
        session.close()


@router.post("/reopen", response_model=WrapupOut)
def reopen_today(
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    now: datetime = Depends(app_now),
) -> WrapupOut:
    session = factory()
    try:
        return _run(reopen_day, session, user, now, utc_offset_minutes)
    finally:
        session.close()
