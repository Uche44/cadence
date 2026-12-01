"""Session completion: what actually happened to one block.

Starting a session writes nothing. Leaving early therefore leaves the block
planned, which is the honest record: a partial attempt is not a completion.
Only reaching the end or explicitly skipping changes the block.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.checkin.service import local_today
from app.db import (
    BlockStatus,
    Checkin,
    Completion,
    CompletionOutcome,
    Plan,
    PlanBlock,
    PlanStatus,
    User,
)


class SessionError(Exception):
    """A request that cannot be applied to today's plan."""

    def __init__(self, message: str, status_code: int = 409) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def finish_block(
    session: Session,
    user: User,
    block_id: str,
    outcome: CompletionOutcome,
    now: datetime,
    utc_offset_minutes: int = 0,
    elapsed_seconds: int | None = None,
) -> PlanBlock:
    """Mark a planned block done or skipped and record the outcome."""
    day = local_today(now, utc_offset_minutes)
    block = session.execute(
        select(PlanBlock)
        .join(Plan, PlanBlock.plan_id == Plan.id)
        .join(Checkin, Plan.checkin_id == Checkin.id)
        .where(
            PlanBlock.id == block_id,
            Checkin.user_id == user.id,
            Checkin.local_date == day,
        )
    ).scalar_one_or_none()

    if block is None:
        raise SessionError("That session is not part of today's plan.", status_code=404)

    if block.plan.status is PlanStatus.STOPPED:
        raise SessionError("Today is closed for movement. Rest is the plan.")

    if block.status is not BlockStatus.PLANNED:
        raise SessionError("This session is already finished.")

    block.status = BlockStatus.DONE if outcome is CompletionOutcome.DONE else BlockStatus.SKIPPED
    session.add(
        Completion(
            block_id=block.id,
            outcome=outcome,
            elapsed_seconds=elapsed_seconds if outcome is CompletionOutcome.DONE else None,
            recorded_at=now,
        )
    )
    session.commit()
    return block
