"""Honest progress aggregation.

Everything here is derived from what actually happened: a block counts as active
only when its status is ``done``, so planned and skipped sessions contribute
zero minutes. Nothing is estimated and no encouragement is invented.

The week is the user's local calendar week (Monday to Sunday), not a UTC window.
A streak treats a rested or stopped day as neutral: it neither extends the streak
nor breaks it, while a day that simply passed without a completion resets it.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.checkin.service import local_today
from app.db import BlockStatus, Checkin, Plan, PlanBlock, User

#: How far back the streak may look. Long enough to be meaningful, bounded so a
#: long-lived account does not turn the progress screen into a full table scan.
STREAK_LOOKBACK_DAYS = 120

#: A single finished session, in minutes, for pacing. The definition is stated
#: in the response so the UI never has to guess what the number means.
PACING_DEFINITION = "Share of finished sessions you completed."

OTHER_INTEREST = "Other movement"


@dataclass(frozen=True, slots=True)
class BreakdownSlice:
    interest: str
    minutes: int
    percent: int


@dataclass(frozen=True, slots=True)
class ProgressDay:
    day: date
    status: str
    active_minutes: int


@dataclass(frozen=True, slots=True)
class ProgressView:
    today: date
    week_start: date
    week_end: date
    streak_days: int
    active_minutes: int
    completed_sessions: int
    skipped_sessions: int
    pacing_rate: int
    pacing_definition: str
    breakdown: tuple[BreakdownSlice, ...]
    days: tuple[ProgressDay, ...]
    has_data: bool
    #: Deliberately always empty. Cadence does not infer clinical correlations
    #: from a handful of sessions, so the field exists to stay honest rather
    #: than to leave room for an invented claim.
    insight: str | None = None


def _completed(blocks: list[PlanBlock]) -> list[PlanBlock]:
    return [block for block in blocks if block.status is BlockStatus.DONE]


def _minutes(block: PlanBlock) -> int:
    return block.end_minute - block.start_minute


def _percentages(minutes: dict[str, int]) -> list[BreakdownSlice]:
    """Convert minute totals to integer percentages that sum to exactly 100.

    Largest-remainder rounding: floor every share, then hand the leftover points
    to the largest fractional parts. This is what keeps a breakdown from showing
    99% or 101%.
    """
    total = sum(minutes.values())
    if total <= 0:
        return []

    raw = {interest: value * 100 / total for interest, value in minutes.items()}
    floors = {interest: int(value) for interest, value in raw.items()}
    leftover = 100 - sum(floors.values())

    ranked = sorted(
        minutes,
        key=lambda interest: (raw[interest] - floors[interest], minutes[interest], interest),
        reverse=True,
    )
    for interest in ranked[:leftover]:
        floors[interest] += 1

    ordered = sorted(minutes, key=lambda interest: (-minutes[interest], interest))
    return [
        BreakdownSlice(interest=interest, minutes=minutes[interest], percent=floors[interest])
        for interest in ordered
    ]


def _day_status(checkin: Checkin | None, active_minutes: int, today: date, day: date) -> str:
    if active_minutes > 0:
        return "active"
    if checkin is not None and (checkin.rested_at is not None or checkin.stopped_at is not None):
        return "rested"
    if day > today:
        return "future"
    if day == today:
        return "pending"
    return "missed"


def _streak(by_day: dict[date, tuple[Checkin | None, int]], today: date, earliest: date) -> int:
    streak = 0
    day = today

    while day >= earliest:
        checkin, active_minutes = by_day.get(day, (None, 0))
        rested = checkin is not None and (
            checkin.rested_at is not None or checkin.stopped_at is not None
        )

        if active_minutes > 0:
            streak += 1
        elif rested:
            pass
        elif day == today:
            # Today is still in progress; it neither counts nor resets yet.
            pass
        else:
            break

        day -= timedelta(days=1)

    return streak


def read_progress(
    session: Session, user: User, now: datetime, utc_offset_minutes: int = 0
) -> ProgressView:
    today = local_today(now, utc_offset_minutes)
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    earliest = today - timedelta(days=STREAK_LOOKBACK_DAYS)

    checkins = (
        session.execute(
            select(Checkin)
            .where(
                Checkin.user_id == user.id,
                Checkin.local_date >= earliest,
                Checkin.local_date <= today,
            )
            .options(
                selectinload(Checkin.plan)
                .selectinload(Plan.blocks)
                .selectinload(PlanBlock.completion)
            )
        )
        .scalars()
        .all()
    )

    by_day: dict[date, tuple[Checkin | None, int]] = {}
    week_blocks: list[PlanBlock] = []

    for checkin in checkins:
        blocks = list(checkin.plan.blocks) if checkin.plan is not None else []
        done = _completed(blocks)
        by_day[checkin.local_date] = (checkin, sum(_minutes(block) for block in done))
        if week_start <= checkin.local_date <= week_end:
            week_blocks.extend(done)

    active_minutes = sum(_minutes(block) for block in week_blocks)
    completed_sessions = len(week_blocks)
    skipped_sessions = sum(
        1
        for checkin in checkins
        if week_start <= checkin.local_date <= week_end and checkin.plan is not None
        for block in checkin.plan.blocks
        if block.status is BlockStatus.SKIPPED
    )
    finished = completed_sessions + skipped_sessions
    pacing_rate = round(completed_sessions * 100 / finished) if finished else 0

    interest_minutes: dict[str, int] = defaultdict(int)
    for block in week_blocks:
        interest_minutes[block.linked_interest or OTHER_INTEREST] += _minutes(block)

    week_days: list[ProgressDay] = []
    for offset in range(7):
        day = week_start + timedelta(days=offset)
        checkin, day_minutes = by_day.get(day, (None, 0))
        week_days.append(
            ProgressDay(
                day=day,
                status=_day_status(checkin, day_minutes, today, day),
                active_minutes=day_minutes,
            )
        )

    return ProgressView(
        today=today,
        week_start=week_start,
        week_end=week_end,
        streak_days=_streak(by_day, today, earliest),
        active_minutes=active_minutes,
        completed_sessions=completed_sessions,
        skipped_sessions=skipped_sessions,
        pacing_rate=pacing_rate,
        pacing_definition=PACING_DEFINITION,
        breakdown=tuple(_percentages(dict(interest_minutes))),
        days=tuple(week_days),
        has_data=bool(by_day),
        insight=None,
    )
