"""From a check-in to a safe plan, with every unsafe branch named.

The provider is allowed to be wrong, slow, or absent. This module decides what
the user sees in each of those cases and, crucially, when *not* to call it at
all. A day with no check-in, no clearance, a red flag, or no free time is a
state with an explanation, never a request to a model.

The pipeline is deliberately boring:

    gates → one generation → validate → one regeneration → validate → reject

A rejected plan is an error with a neutral explanation. It is never replaced by
a deterministic substitute: the user either gets an AI plan that passed the
safety gate, or an explicit reason to try again.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.checkin.service import get_checkin, local_today, windows_for
from app.db import BlockStatus, Checkin, Commitment, Plan, PlanBlock, PlanStatus, User
from app.llm import (
    EnergyLevel,
    LLMBudgetExceeded,
    LLMConfigurationError,
    LLMError,
    LLMParseError,
    LLMTimeoutError,
    PlanContext,
    PlanService,
)
from app.onboarding.service import Snapshot, snapshot
from app.safety.fallback import (
    NO_WINDOW_LONG_ENOUGH_REASON,
    NO_WINDOW_REASON,
)
from app.safety.models import EffectiveRules, Intensity
from app.safety.registry import PackRegistry
from app.safety.validation import (
    PlanBlock as CandidateBlock,
)
from app.safety.validation import (
    Violation,
    ViolationKind,
    validate_plan,
)
from app.scheduling.free_windows import Commitment as ScheduledCommitment
from app.scheduling.free_windows import TimeWindow, compute_free_windows
from app.timeutil import to_minutes, to_time


class PlanState(StrEnum):
    """The only things the plan screen is allowed to be."""

    NO_CHECKIN = "no_checkin"
    BLOCKED = "blocked"
    STOPPED = "stopped"
    EMPTY = "empty"
    READY = "ready"
    COMPLETE = "complete"


class ReplanReason(StrEnum):
    """Why the day is being planned again. Only the future changes."""

    ENERGY_DROPPED = "energy_dropped"
    FIVE_MINUTES = "five_minutes"
    SHIFT_RAN_LATE = "shift_ran_late"


class PlanError(Exception):
    """A request that cannot be applied to today's plan."""

    def __init__(self, message: str, status_code: int = 409) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class EmptyReason(StrEnum):
    """Why there is no plan to show yet."""

    NOT_GENERATED = "not_generated"
    NO_FREE_WINDOWS = "no_free_windows"
    WINDOWS_TOO_SHORT = "windows_too_short"


class FallbackReason(StrEnum):
    """Why AI generation was rejected. The plan is never replaced silently."""

    INTENSITY_ABOVE_CAP = "intensity_above_cap"
    BLOCKED_EXERCISE_TAG = "blocked_exercise_tag"
    INVALID_PLAN = "invalid_plan"
    EMPTY_OUTPUT = "empty_output"
    MALFORMED_OUTPUT = "malformed_output"
    TIMEOUT = "timeout"
    PROVIDER_ERROR = "provider_error"
    BUDGET = "budget"
    NOT_CONFIGURED = "not_configured"


NO_CHECKIN_MESSAGE = (
    "Start with a morning check-in so we know your energy and the time you have today."
)
STOPPED_MESSAGE = "Today is closed for movement. Rest is the plan."
STALE_MESSAGE = "Your limits changed since this plan was built. Build a fresh plan to match them."
COMPLETE_MESSAGE = "You finished today's plan. Rest is part of the plan too."

EMPTY_MESSAGES: dict[EmptyReason, str] = {
    EmptyReason.NOT_GENERATED: (
        "Your plan has not been built yet. We can build it from today's free time."
    ),
    EmptyReason.NO_FREE_WINDOWS: NO_WINDOW_REASON,
    EmptyReason.WINDOWS_TOO_SHORT: NO_WINDOW_LONG_ENOUGH_REASON,
}

#: Neutral language only. Each notice says what changed, never why a person is
#: ill, and never names a persona. ``why`` is the point of the review screen.
FALLBACK_MESSAGES: dict[FallbackReason, str] = {
    FallbackReason.INTENSITY_ABOVE_CAP: (
        "We started with a gentler plan so every session stays within your limits."
    ),
    FallbackReason.BLOCKED_EXERCISE_TAG: (
        "We left out movements that are not part of today's plan and kept a gentle alternative."
    ),
    FallbackReason.INVALID_PLAN: (
        "The first version did not fit today's limits, so we built a simpler, safe plan."
    ),
    FallbackReason.EMPTY_OUTPUT: (
        "We did not get sessions we could use, so we built a simple plan from your free time."
    ),
    FallbackReason.MALFORMED_OUTPUT: (
        "The plan service sent something we could not read, so we built a simple plan "
        "from your free time."
    ),
    FallbackReason.TIMEOUT: (
        "The plan service took too long, so we built a simple plan from your free time."
    ),
    FallbackReason.PROVIDER_ERROR: (
        "The plan service is unavailable right now, so we built a simple plan from your free time."
    ),
    FallbackReason.BUDGET: (
        "The plan service used more than its budget, so we built a simple plan from your free time."
    ),
}

#: Strict mode: a rejected AI plan is an error, not a substitute plan. These
#: messages explain the failure without pretending a plan was built.
AI_FAILURE_MESSAGES: dict[FallbackReason, str] = {
    FallbackReason.INTENSITY_ABOVE_CAP: (
        "The AI planner proposed sessions above today's intensity limit, so they were not used. "
        "Please try again."
    ),
    FallbackReason.BLOCKED_EXERCISE_TAG: (
        "The AI planner proposed movements outside today's plan, so they were not used. "
        "Please try again."
    ),
    FallbackReason.INVALID_PLAN: (
        "The AI planner's plan did not fit today's limits, so it was not used. Please try again."
    ),
    FallbackReason.EMPTY_OUTPUT: ("The AI planner did not return any sessions. Please try again."),
    FallbackReason.MALFORMED_OUTPUT: (
        "The AI planner returned a response we could not read. Please try again."
    ),
    FallbackReason.TIMEOUT: "The AI planner took too long. Please try again.",
    FallbackReason.PROVIDER_ERROR: (
        "The AI planner is unavailable right now. Please try again in a moment."
    ),
    FallbackReason.BUDGET: (
        "The AI planner exceeded its budget, so the plan was not used. Please try again."
    ),
    FallbackReason.NOT_CONFIGURED: (
        "The AI planner is not configured yet. Set CADENCE_LLM_API_KEY and CADENCE_LLM_MODEL."
    ),
}

#: Two attempts is the documented policy: the first result, then one
#: regeneration, then rejection. More would turn a bad model day into a bad
#: user day.
MAX_GENERATION_ATTEMPTS = 2

#: Temporary positions keep the ``(plan_id, position)`` unique constraint happy
#: while blocks are reordered after a regeneration.
_TEMP_POSITION_BASE = 1_000_000


@dataclass(frozen=True, slots=True)
class PlanView:
    """Everything the API needs to describe today's plan or its absence."""

    day: date
    state: PlanState
    checkin: Checkin | None
    plan: Plan | None
    commitments: tuple[Commitment, ...]
    windows: tuple[TimeWindow, ...]
    blocks: tuple[PlanBlock, ...]
    empty_reason: EmptyReason | None
    fallback_reason: FallbackReason | None
    message: str | None
    now_minute: int
    stale: bool

    @property
    def fallback_message(self) -> str | None:
        if self.fallback_reason is None:
            return None
        return FALLBACK_MESSAGES[self.fallback_reason]

    @property
    def block_count(self) -> int:
        return len(self.blocks)

    @property
    def total_minutes(self) -> int:
        return sum(block.end_minute - block.start_minute for block in self.blocks)

    @property
    def completed_count(self) -> int:
        return sum(1 for block in self.blocks if block.status is BlockStatus.DONE)

    @property
    def remaining_count(self) -> int:
        return sum(1 for block in self.blocks if block.status is BlockStatus.PLANNED)

    @property
    def generated_at(self) -> datetime | None:
        return self.plan.generated_at if self.plan is not None else None

    def can_start(self, block: PlanBlock) -> bool:
        """A past or finished block never offers a start action."""
        return block.status is BlockStatus.PLANNED and block.end_minute > self.now_minute

    @property
    def locked(self) -> bool:
        """True once the day is wrapped up and not explicitly reopened."""
        if self.checkin is None or self.checkin.wrapped_at is None:
            return False
        reopened = self.checkin.reopened_at
        return reopened is None or reopened < self.checkin.wrapped_at


# --------------------------------------------------------------- public entry


def read_plan(
    session: Session,
    user: User,
    registry: PackRegistry,
    now: datetime,
    utc_offset_minutes: int = 0,
) -> PlanView:
    """Describe today's plan without ever calling a provider."""
    found = snapshot(session, user, registry)
    day = local_today(now, utc_offset_minutes)
    minute = local_minute(now, utc_offset_minutes)
    checkin = get_checkin(session, user.id, day)

    if checkin is None:
        return _empty_view(
            day=day,
            state=PlanState.NO_CHECKIN,
            message=NO_CHECKIN_MESSAGE,
            now_minute=minute,
        )

    plan = plan_for(session, checkin)

    if checkin.stopped_at is not None:
        return _view(
            day=day,
            state=PlanState.STOPPED,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=(),
            blocks=(),
            message=STOPPED_MESSAGE,
            now_minute=minute,
        )

    if not found.readiness.ready:
        return _view(
            day=day,
            state=PlanState.BLOCKED,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=(),
            blocks=(),
            message=found.readiness.message,
            now_minute=minute,
        )

    windows = tuple(windows_for(found.profile, list(checkin.commitments)))

    if not windows:
        return _view(
            day=day,
            state=PlanState.EMPTY,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=(),
            blocks=(),
            empty_reason=EmptyReason.NO_FREE_WINDOWS,
            message=EMPTY_MESSAGES[EmptyReason.NO_FREE_WINDOWS],
            now_minute=minute,
        )

    if plan is not None and _rejected_by_ai(plan):
        # Strict AI mode: a plan persisted by the old deterministic fallback is
        # not a current plan. Ask for a fresh AI plan instead of showing it.
        return _view(
            day=day,
            state=PlanState.EMPTY,
            checkin=checkin,
            plan=None,
            commitments=tuple(checkin.commitments),
            windows=windows,
            blocks=(),
            empty_reason=EmptyReason.NOT_GENERATED,
            message=EMPTY_MESSAGES[EmptyReason.NOT_GENERATED],
            now_minute=minute,
        )

    if plan is None:
        return _view(
            day=day,
            state=PlanState.EMPTY,
            checkin=checkin,
            plan=None,
            commitments=tuple(checkin.commitments),
            windows=windows,
            blocks=(),
            empty_reason=EmptyReason.NOT_GENERATED,
            message=EMPTY_MESSAGES[EmptyReason.NOT_GENERATED],
            now_minute=minute,
        )

    if plan.status is PlanStatus.STOPPED:
        return _view(
            day=day,
            state=PlanState.STOPPED,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=(),
            blocks=(),
            message=STOPPED_MESSAGE,
            now_minute=minute,
        )

    blocks = _ordered(plan.blocks)

    if not blocks:
        reason = _empty_reason_from_plan(plan)
        return _view(
            day=day,
            state=PlanState.EMPTY,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=windows,
            blocks=(),
            empty_reason=reason,
            message=EMPTY_MESSAGES[reason],
            now_minute=minute,
            stale=plan.stale,
        )

    if not any(block.status is BlockStatus.PLANNED for block in blocks):
        return _view(
            day=day,
            state=PlanState.COMPLETE,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=windows,
            blocks=blocks,
            fallback_reason=_fallback_reason(plan),
            message=COMPLETE_MESSAGE,
            now_minute=minute,
            stale=plan.stale,
        )

    return _view(
        day=day,
        state=PlanState.READY,
        checkin=checkin,
        plan=plan,
        commitments=tuple(checkin.commitments),
        windows=windows,
        blocks=blocks,
        fallback_reason=_fallback_reason(plan),
        message=STALE_MESSAGE if plan.stale else None,
        now_minute=minute,
        stale=plan.stale,
    )


def generate_plan(
    session: Session,
    user: User,
    registry: PackRegistry,
    service: PlanService,
    now: datetime,
    utc_offset_minutes: int = 0,
    replan: ReplanReason | None = None,
) -> PlanView:
    """Run the gates, then the generation pipeline, and persist the result.

    The session is committed here so the caller never sees a plan that differs
    from what a later read would return. A re-plan changes only the future:
    completed blocks stay, and windows that have already passed are not reused.
    """
    found = snapshot(session, user, registry)
    day = local_today(now, utc_offset_minutes)
    minute = local_minute(now, utc_offset_minutes)
    checkin = get_checkin(session, user.id, day)

    if checkin is None:
        return _empty_view(
            day=day,
            state=PlanState.NO_CHECKIN,
            message=NO_CHECKIN_MESSAGE,
            now_minute=minute,
        )

    plan = plan_for(session, checkin)

    if replan is not None and is_locked(checkin):
        raise PlanError("Today is wrapped up. Reopen it before re-planning.")

    if checkin.stopped_at is not None:
        return _view(
            day=day,
            state=PlanState.STOPPED,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=(),
            blocks=(),
            message=STOPPED_MESSAGE,
            now_minute=minute,
        )

    if not found.readiness.ready:
        return _view(
            day=day,
            state=PlanState.BLOCKED,
            checkin=checkin,
            plan=plan,
            commitments=tuple(checkin.commitments),
            windows=(),
            blocks=(),
            message=found.readiness.message,
            now_minute=minute,
        )

    windows = tuple(windows_for(found.profile, list(checkin.commitments)))

    if not windows:
        _persist_plan(
            session,
            checkin,
            plan,
            found,
            completed=(),
            blocks=(),
            fallback_reason=EmptyReason.NO_FREE_WINDOWS,
            now=now,
        )
        return _commit_and_read(session, user, registry, now, utc_offset_minutes)

    completed = _completed_blocks(plan)
    completed_minutes = sum(block.end_minute - block.start_minute for block in completed)

    generation_windows = _windows_beside_completed(found, checkin, completed)
    if replan is not None:
        generation_windows = _future_only(generation_windows, minute)

    remaining_rules = _rules_for_replan(found.rules, replan)
    remaining_rules = replace(
        remaining_rules,
        max_daily_minutes=max(0, remaining_rules.max_daily_minutes - completed_minutes),
    )

    if remaining_rules.max_daily_minutes < remaining_rules.min_block_minutes:
        if completed:
            _persist_plan(
                session,
                checkin,
                plan,
                found,
                completed=completed,
                blocks=(),
                fallback_reason=None,
                now=now,
            )
        else:
            _persist_plan(
                session,
                checkin,
                plan,
                found,
                completed=(),
                blocks=(),
                fallback_reason=EmptyReason.WINDOWS_TOO_SHORT,
                now=now,
            )
        return _commit_and_read(session, user, registry, now, utc_offset_minutes)

    if not generation_windows:
        # Completed sessions already claim all the usable time. Keeping them is
        # the honest outcome; there is no failure and no provider call.
        _persist_plan(
            session,
            checkin,
            plan,
            found,
            completed=completed,
            blocks=(),
            fallback_reason=None,
            now=now,
        )
        return _commit_and_read(session, user, registry, now, utc_offset_minutes)

    context = PlanContext(
        windows=tuple(generation_windows),
        rules=remaining_rules,
        interests=tuple(found.profile.interests),
        energy=EnergyLevel(checkin.energy.value),
    )

    candidate, reason = _valid_candidate(service, context, remaining_rules, generation_windows)

    if candidate is not None:
        _persist_plan(
            session,
            checkin,
            plan,
            found,
            completed=completed,
            blocks=candidate,
            fallback_reason=None,
            now=now,
        )
        return _commit_and_read(session, user, registry, now, utc_offset_minutes)

    # Strict AI mode: never substitute a deterministic plan. Leave any existing
    # completed blocks untouched and surface the failure to the caller so the
    # user can retry the AI planner explicitly.
    raise PlanError(
        AI_FAILURE_MESSAGES[reason]
        if reason is not None
        else EMPTY_MESSAGES[EmptyReason.NOT_GENERATED],
        status_code=502,
    )


# ------------------------------------------------------------------- pipeline


def _commit_and_read(
    session: Session,
    user: User,
    registry: PackRegistry,
    now: datetime,
    utc_offset_minutes: int,
) -> PlanView:
    """Commit, then rebuild the view from the database.

    ``expire_all`` matters because the session was created with
    ``expire_on_commit=False`` and the relationship may still hold the blocks
    from before a regeneration.
    """
    session.commit()
    session.expire_all()
    return read_plan(session, user, registry, now, utc_offset_minutes)


def _valid_candidate(
    service: PlanService,
    context: PlanContext,
    rules: EffectiveRules,
    windows: tuple[TimeWindow, ...],
) -> tuple[tuple[CandidateBlock, ...] | None, FallbackReason | None]:
    """Return validated blocks, or ``None`` plus the reason they were rejected.

    The reason from the *last* attempt is the one shown. Earlier attempts are
    history, not something to explain to the user twice.
    """
    reason: FallbackReason | None = None

    for _attempt in range(MAX_GENERATION_ATTEMPTS):
        try:
            generated = service.generate(context)
        except LLMError as error:
            reason = _reason_for_error(error)
            continue

        if not generated.blocks:
            # Zero blocks is a failed plan, not an empty success. If a user has
            # free time, saying "nothing to do" would be a lie.
            reason = FallbackReason.EMPTY_OUTPUT
            continue

        violations = validate_plan(generated.blocks, rules, windows)
        if violations:
            reason = _reason_for_violations(violations)
            continue

        return generated.blocks, None

    return None, reason


def _reason_for_error(error: LLMError) -> FallbackReason:
    # Timeout is a budget error subclass, so it must be checked first.
    if isinstance(error, LLMTimeoutError):
        return FallbackReason.TIMEOUT
    if isinstance(error, LLMBudgetExceeded):
        return FallbackReason.BUDGET
    if isinstance(error, LLMConfigurationError):
        return FallbackReason.NOT_CONFIGURED
    if isinstance(error, LLMParseError):
        return FallbackReason.MALFORMED_OUTPUT
    return FallbackReason.PROVIDER_ERROR


def _reason_for_violations(violations: tuple[Violation, ...]) -> FallbackReason:
    kinds = {violation.kind for violation in violations}
    if ViolationKind.INTENSITY_ABOVE_CAP in kinds:
        return FallbackReason.INTENSITY_ABOVE_CAP
    if ViolationKind.BLOCKED_EXERCISE_TAG in kinds:
        return FallbackReason.BLOCKED_EXERCISE_TAG
    return FallbackReason.INVALID_PLAN


# ----------------------------------------------------------------- persistence


def _persist_plan(
    session: Session,
    checkin: Checkin,
    plan: Plan | None,
    found: Snapshot,
    *,
    completed: tuple[PlanBlock, ...],
    blocks: tuple[CandidateBlock, ...],
    fallback_reason: FallbackReason | EmptyReason | None,
    now: datetime,
) -> None:
    """Write the plan and its non-completed blocks, preserving completed ones.

    ``completed`` are existing ORM rows that carry a completion record. They are
    kept by identity; every other row is replaced. Positions are reassigned in
    chronological order, so a regeneration cannot leave the timeline scrambled.
    """
    if plan is None:
        plan = Plan(checkin_id=checkin.id)
        session.add(plan)

    plan.status = PlanStatus.PLANNED
    plan.pack_ids = list(found.rules.pack_ids)
    plan.rules_fingerprint = found.fingerprint
    plan.stale = False
    plan.fallback_reason = fallback_reason.value if fallback_reason is not None else None
    plan.generated_at = now
    session.flush()

    for existing in list(plan.blocks):
        if existing.status is not BlockStatus.DONE:
            session.delete(existing)
    session.flush()

    created: list[PlanBlock] = []
    for index, block in enumerate(blocks):
        created.append(
            PlanBlock(
                plan_id=plan.id,
                position=_TEMP_POSITION_BASE + len(completed) + index,
                title=block.title,
                intensity=block.intensity,
                start_minute=_minutes(block.start),
                end_minute=_minutes(block.end),
                tags=sorted(block.tags),
                linked_interest=block.linked_interest,
                status=BlockStatus.PLANNED,
            )
        )

    # Move the completed rows out of the way before final positions are handed
    # out, so reordering never trips the (plan_id, position) unique constraint.
    for index, existing in enumerate(completed):
        existing.position = _TEMP_POSITION_BASE + index

    session.add_all(created)
    session.flush()

    everything = list(completed) + created
    everything.sort(key=lambda block: (block.start_minute, block.end_minute, block.title))
    for index, block in enumerate(everything):
        block.position = index

    session.flush()


# --------------------------------------------------------------------- helpers


def plan_for(session: Session, checkin: Checkin) -> Plan | None:
    return session.execute(select(Plan).where(Plan.checkin_id == checkin.id)).scalar_one_or_none()


def local_minute(now: datetime, utc_offset_minutes: int = 0) -> int:
    moment = now if now.tzinfo is not None else now.replace(tzinfo=UTC)
    local = moment.astimezone(UTC) + timedelta(minutes=utc_offset_minutes)
    return local.hour * 60 + local.minute


def is_locked(checkin: Checkin) -> bool:
    if checkin.wrapped_at is None:
        return False
    reopened = checkin.reopened_at
    return reopened is None or reopened < checkin.wrapped_at


def _future_only(windows: tuple[TimeWindow, ...], now_minute: int) -> tuple[TimeWindow, ...]:
    """Keep only the part of each window that is still ahead of the clock."""
    result: list[TimeWindow] = []
    for window in windows:
        start = max(to_minutes(window.start), now_minute)
        end = to_minutes(window.end)
        if end - start < 5:
            continue
        result.append(TimeWindow(start=to_time(start), end=to_time(end)))
    return tuple(result)


def _rules_for_replan(rules: EffectiveRules, replan: ReplanReason | None) -> EffectiveRules:
    if replan is ReplanReason.ENERGY_DROPPED:
        order = (Intensity.LOW, Intensity.MODERATE, Intensity.VIGOROUS)
        index = order.index(rules.max_intensity)
        return replace(rules, max_intensity=order[max(0, index - 1)])
    if replan is ReplanReason.FIVE_MINUTES:
        block_cap = min(5, rules.max_block_minutes)
        return replace(
            rules,
            max_daily_minutes=min(5, rules.max_daily_minutes),
            max_block_minutes=block_cap,
            min_block_minutes=min(rules.min_block_minutes, block_cap),
        )
    return rules


def _completed_blocks(plan: Plan | None) -> tuple[PlanBlock, ...]:
    if plan is None:
        return ()
    return tuple(
        sorted(
            (block for block in plan.blocks if block.status is BlockStatus.DONE),
            key=lambda block: (block.start_minute, block.end_minute, block.title),
        )
    )


def _windows_beside_completed(
    found: Snapshot,
    checkin: Checkin,
    completed: tuple[PlanBlock, ...],
) -> tuple[TimeWindow, ...]:
    """Free time that is not already taken by a completed session or commitment."""
    profile = found.profile
    scheduled = [
        ScheduledCommitment(
            start=to_time(commitment.start_minute),
            end=to_time(min(commitment.end_minute, 1439)),
            label=commitment.label,
        )
        for commitment in checkin.commitments
        if commitment.end_minute > commitment.start_minute
    ]
    scheduled.extend(
        ScheduledCommitment(
            start=to_time(block.start_minute),
            end=to_time(block.end_minute),
            label=block.title,
        )
        for block in completed
    )
    return tuple(
        compute_free_windows(
            to_time(profile.wake_minute),
            to_time(profile.bed_minute),
            scheduled,
            min_window_minutes=5,
        )
    )


def _fallback_reason(plan: Plan) -> FallbackReason | None:
    if not plan.fallback_reason:
        return None
    try:
        return FallbackReason(plan.fallback_reason)
    except ValueError:
        return None


def _rejected_by_ai(plan: Plan) -> bool:
    """True for a plan the old deterministic fallback persisted.

    Completed blocks are real history and stay visible; only a plan made
    entirely of fallback rows is treated as not generated.
    """
    if _fallback_reason(plan) is None:
        return False
    return not any(block.status is BlockStatus.DONE for block in plan.blocks)


def _empty_reason_from_plan(plan: Plan) -> EmptyReason:
    if plan.fallback_reason == EmptyReason.NO_FREE_WINDOWS.value:
        return EmptyReason.NO_FREE_WINDOWS
    return EmptyReason.WINDOWS_TOO_SHORT


def _ordered(blocks: list[PlanBlock]) -> tuple[PlanBlock, ...]:
    return tuple(
        sorted(blocks, key=lambda block: (block.start_minute, block.end_minute, block.title))
    )


def _minutes(moment) -> int:
    return moment.hour * 60 + moment.minute


def _empty_view(
    *,
    day: date,
    state: PlanState,
    message: str | None,
    now_minute: int,
) -> PlanView:
    return _view(
        day=day,
        state=state,
        checkin=None,
        plan=None,
        commitments=(),
        windows=(),
        blocks=(),
        message=message,
        now_minute=now_minute,
    )


def _view(
    *,
    day: date,
    state: PlanState,
    checkin: Checkin | None,
    plan: Plan | None,
    commitments: tuple[Commitment, ...],
    windows: tuple[TimeWindow, ...],
    blocks: tuple[PlanBlock, ...],
    now_minute: int,
    message: str | None = None,
    empty_reason: EmptyReason | None = None,
    fallback_reason: FallbackReason | None = None,
    stale: bool = False,
) -> PlanView:
    return PlanView(
        day=day,
        state=state,
        checkin=checkin,
        plan=plan,
        commitments=commitments,
        windows=windows,
        blocks=blocks,
        empty_reason=empty_reason,
        fallback_reason=fallback_reason,
        message=message,
        now_minute=now_minute,
        stale=stale,
    )
