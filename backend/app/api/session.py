"""Session completion endpoints.

The player runs in the browser; these two calls are the only writes it makes.
Both return the block's new status so the client can leave without guessing.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, sessionmaker

from app.auth.dependencies import require_same_origin
from app.checkin.catalog import MAX_UTC_OFFSET, MIN_UTC_OFFSET
from app.db import CompletionOutcome, User
from app.deps import app_now, app_session_factory
from app.onboarding.dependencies import require_current_consent
from app.session.service import SessionError, finish_block

router = APIRouter(
    prefix="/sessions",
    tags=["sessions"],
    dependencies=[Depends(require_same_origin)],
)

MAX_ELAPSED_SECONDS = 24 * 60 * 60


class CompleteRequest(BaseModel):
    elapsed_seconds: int = Field(ge=0, le=MAX_ELAPSED_SECONDS)


class SessionOut(BaseModel):
    block_id: str
    status: str
    elapsed_seconds: int | None


@router.post("/{block_id}/complete", response_model=SessionOut)
def complete_session(
    block_id: str,
    payload: CompleteRequest,
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    now: datetime = Depends(app_now),
) -> SessionOut:
    session = factory()
    try:
        block = finish_block(
            session,
            user,
            block_id,
            CompletionOutcome.DONE,
            now,
            utc_offset_minutes,
            elapsed_seconds=payload.elapsed_seconds,
        )
        return SessionOut(
            block_id=block.id,
            status=block.status.value,
            elapsed_seconds=payload.elapsed_seconds,
        )
    except SessionError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    finally:
        session.close()


@router.post("/{block_id}/skip", response_model=SessionOut)
def skip_session(
    block_id: str,
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    now: datetime = Depends(app_now),
) -> SessionOut:
    session = factory()
    try:
        block = finish_block(
            session,
            user,
            block_id,
            CompletionOutcome.SKIPPED,
            now,
            utc_offset_minutes,
        )
        return SessionOut(block_id=block.id, status=block.status.value, elapsed_seconds=None)
    except SessionError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    finally:
        session.close()
