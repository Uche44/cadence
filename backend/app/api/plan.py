"""The plan read and generation endpoints.

``GET /api/plan`` describes today without ever calling a provider. ``POST
/api/plan`` runs the full pipeline and persists the result. Splitting them is
what makes the empty, generating, and failure states honest: a page load cannot
quietly trigger a model call, and a generation cannot hide behind a refresh.

The response always carries a state and an explanation. A blocked, stopped, or
empty day is a 200 with a reason, not an error the client has to decode.
"""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session, sessionmaker

from app.auth.dependencies import require_same_origin
from app.checkin.catalog import MAX_UTC_OFFSET, MIN_UTC_OFFSET
from app.db import PlanBlock, User
from app.deps import app_now, app_plan_service, app_registry, app_session_factory
from app.llm import PlanService
from app.onboarding.dependencies import require_current_consent
from app.plan import (
    EmptyReason,
    PlanError,
    PlanState,
    PlanView,
    ReplanReason,
    generate_plan,
    read_plan,
)
from app.safety.registry import PackRegistry
from app.timeutil import to_minutes

router = APIRouter(
    prefix="/plan",
    tags=["plan"],
    dependencies=[Depends(require_same_origin)],
)


# ------------------------------------------------------------------ responses


class PlanBlockOut(BaseModel):
    id: str
    position: int
    title: str
    intensity: str
    start_minute: int
    end_minute: int
    duration_minutes: int
    tags: list[str]
    linked_interest: str | None
    status: str
    can_start: bool


class PlanCommitmentOut(BaseModel):
    id: str
    label: str
    start_minute: int
    end_minute: int


class PlanWindowOut(BaseModel):
    start_minute: int
    end_minute: int
    duration_minutes: int


class PlanFallbackOut(BaseModel):
    reason: str
    message: str


class PlanSummaryOut(BaseModel):
    state: str
    block_count: int
    total_minutes: int
    completed_count: int
    remaining_count: int
    fallback: PlanFallbackOut | None
    stale: bool
    generated_at: datetime | None


class PlanOut(BaseModel):
    date: date
    state: str
    message: str | None
    empty_reason: str | None
    summary: PlanSummaryOut
    blocks: list[PlanBlockOut]
    commitments: list[PlanCommitmentOut]
    windows: list[PlanWindowOut]
    fallback: PlanFallbackOut | None
    stale: bool
    generated_at: datetime | None
    now_minute: int
    can_generate: bool
    locked: bool


class ReplanRequest(BaseModel):
    reason: ReplanReason | None = None


# ------------------------------------------------------------------- assembly


def _block_out(view: PlanView, block: PlanBlock) -> PlanBlockOut:
    return PlanBlockOut(
        id=block.id,
        position=block.position,
        title=block.title,
        intensity=block.intensity.value,
        start_minute=block.start_minute,
        end_minute=block.end_minute,
        duration_minutes=block.end_minute - block.start_minute,
        tags=list(block.tags),
        linked_interest=block.linked_interest,
        status=block.status.value,
        can_start=view.can_start(block),
    )


def _fallback_out(view: PlanView) -> PlanFallbackOut | None:
    if view.fallback_reason is None:
        return None
    return PlanFallbackOut(
        reason=view.fallback_reason.value,
        message=view.fallback_message or "",
    )


def plan_summary(view: PlanView) -> PlanSummaryOut:
    """Counts come from persisted rows, never from what the model said."""
    return PlanSummaryOut(
        state=view.state.value,
        block_count=view.block_count,
        total_minutes=view.total_minutes,
        completed_count=view.completed_count,
        remaining_count=view.remaining_count,
        fallback=_fallback_out(view),
        stale=view.stale,
        generated_at=view.generated_at,
    )


def plan_out(view: PlanView) -> PlanOut:
    return PlanOut(
        date=view.day,
        state=view.state.value,
        message=view.message,
        empty_reason=view.empty_reason.value if view.empty_reason is not None else None,
        summary=plan_summary(view),
        blocks=[_block_out(view, block) for block in view.blocks],
        commitments=[
            PlanCommitmentOut(
                id=commitment.id,
                label=commitment.label,
                start_minute=commitment.start_minute,
                end_minute=commitment.end_minute,
            )
            for commitment in sorted(
                view.commitments,
                key=lambda item: (item.start_minute, item.end_minute, item.label),
            )
        ],
        windows=[
            PlanWindowOut(
                start_minute=to_minutes(window.start),
                end_minute=to_minutes(window.end),
                duration_minutes=window.duration_minutes,
            )
            for window in view.windows
        ],
        fallback=_fallback_out(view),
        stale=view.stale,
        generated_at=view.generated_at,
        now_minute=view.now_minute,
        can_generate=(
            not view.locked
            and (
                (view.state is PlanState.EMPTY and view.empty_reason is EmptyReason.NOT_GENERATED)
                or (view.state is PlanState.READY and view.stale)
            )
        ),
        locked=view.locked,
    )


# --------------------------------------------------------------------- routes


@router.get("", response_model=PlanOut)
def read_today_plan(
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    registry: PackRegistry = Depends(app_registry),
    now: datetime = Depends(app_now),
) -> PlanOut:
    session = factory()
    try:
        return plan_out(read_plan(session, user, registry, now, utc_offset_minutes))
    finally:
        session.close()


@router.post("", response_model=PlanOut)
def build_today_plan(
    payload: ReplanRequest | None = None,
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    registry: PackRegistry = Depends(app_registry),
    service: PlanService = Depends(app_plan_service),
    now: datetime = Depends(app_now),
) -> PlanOut:
    session = factory()
    try:
        return plan_out(
            generate_plan(
                session,
                user,
                registry,
                service,
                now,
                utc_offset_minutes,
                replan=payload.reason if payload else None,
            )
        )
    except PlanError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    finally:
        session.close()
