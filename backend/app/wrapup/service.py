"""Evening wrap-up: close the day honestly and lock it.

Counts come from block statuses, never from a separate tally that could drift.
Skipping asks for a reason from a small, offered set, and that reason is kept on
the completion record. Wrapping up locks the day; reopening is explicit and
recorded, not a silent edit.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy.orm import Session

from app.checkin.service import get_checkin, local_today
from app.db import (
    BlockStatus,
    Checkin,
    Completion,
    CompletionOutcome,
    FeltRating,
    PlanBlock,
    User,
)
from app.plan.service import is_locked, plan_for

SKIP_REASONS: dict[str, str] = {
    "too_tired": "Too tired",
    "no_time": "No time left",
    "pain_or_discomfort": "Pain or discomfort",
    "chose_rest": "Chose to rest",
}


class WrapupError(Exception):
    def __init__(self, message: str, status_code: int = 409) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True, slots=True)
class Outcome:
    block_id: str
    outcome: CompletionOutcome
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class WrapupBlock:
    id: str
    title: str
    status: str
    reason: str | None


@dataclass(frozen=True, slots=True)
class WrapupView:
    day: date
    locked: bool
    felt_rating: FeltRating | None
    blocks: tuple[WrapupBlock, ...]
    done_count: int
    skipped_count: int
    planned_count: int

    @property
    def total_count(self) -> int:
        return self.done_count + self.skipped_count + self.planned_count

    @property
    def percent_complete(self) -> int:
        if self.total_count == 0:
            return 0
        return round(self.done_count * 100 / self.total_count)


def _require_checkin(session: Session, user: User, now: datetime, offset: int) -> Checkin:
    checkin = get_checkin(session, user.id, local_today(now, offset))
    if checkin is None:
        raise WrapupError("Start with a morning check-in before wrapping up.", status_code=404)
    return checkin


def read_wrapup(
    session: Session, user: User, now: datetime, utc_offset_minutes: int = 0
) -> WrapupView:
    checkin = _require_checkin(session, user, now, utc_offset_minutes)
    plan = plan_for(session, checkin)
    blocks = sorted(plan.blocks, key=lambda block: block.position) if plan else []

    return WrapupView(
        day=checkin.local_date,
        locked=is_locked(checkin),
        felt_rating=checkin.felt_rating,
        blocks=tuple(
            WrapupBlock(
                id=block.id,
                title=block.title,
                status=block.status.value,
                reason=block.completion.reason if block.completion else None,
            )
            for block in blocks
        ),
        done_count=sum(1 for block in blocks if block.status is BlockStatus.DONE),
        skipped_count=sum(1 for block in blocks if block.status is BlockStatus.SKIPPED),
        planned_count=sum(1 for block in blocks if block.status is BlockStatus.PLANNED),
    )


def complete_wrapup(
    session: Session,
    user: User,
    now: datetime,
    outcomes: list[Outcome],
    felt_rating: FeltRating,
    utc_offset_minutes: int = 0,
) -> WrapupView:
    checkin = _require_checkin(session, user, now, utc_offset_minutes)
    if is_locked(checkin):
        raise WrapupError("Today is already wrapped up.")

    plan = plan_for(session, checkin)
    if plan is None:
        raise WrapupError("There is no plan to wrap up.")

    by_id: dict[str, PlanBlock] = {block.id: block for block in plan.blocks}
    for item in outcomes:
        block = by_id.get(item.block_id)
        if block is None:
            raise WrapupError("That session is not part of today's plan.", status_code=404)
        if block.status is not BlockStatus.PLANNED:
            continue

        if item.outcome is CompletionOutcome.DONE:
            block.status = BlockStatus.DONE
            session.add(
                Completion(
                    block_id=block.id,
                    outcome=CompletionOutcome.DONE,
                    elapsed_seconds=(block.end_minute - block.start_minute) * 60,
                    recorded_at=now,
                )
            )
        else:
            if item.reason not in SKIP_REASONS:
                raise WrapupError("Choose a reason for every skipped session.", status_code=422)
            block.status = BlockStatus.SKIPPED
            session.add(
                Completion(
                    block_id=block.id,
                    outcome=CompletionOutcome.SKIPPED,
                    reason=item.reason,
                    recorded_at=now,
                )
            )

    checkin.felt_rating = felt_rating
    checkin.wrapped_at = now
    checkin.reopened_at = None
    session.commit()
    session.expire_all()
    return read_wrapup(session, user, now, utc_offset_minutes)


def reopen_day(
    session: Session, user: User, now: datetime, utc_offset_minutes: int = 0
) -> WrapupView:
    checkin = _require_checkin(session, user, now, utc_offset_minutes)
    if not is_locked(checkin):
        raise WrapupError("Today is not wrapped up yet.")
    checkin.reopened_at = now
    session.commit()
    session.expire_all()
    return read_wrapup(session, user, now, utc_offset_minutes)
