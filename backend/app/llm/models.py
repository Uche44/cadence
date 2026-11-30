"""The vocabulary shared by prompt assembly, the provider, and parsing.

Deliberately small and independent of the database and of FastAPI. A plan
request only carries the things the model needs for personalization: free time,
the resolved limits, interests, and energy. Identifiers such as a user id or an
email address have no place here, which makes it hard to leak one by accident.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from app.safety.models import EffectiveRules
from app.safety.validation import PlanBlock
from app.scheduling.free_windows import TimeWindow


class EnergyLevel(StrEnum):
    """How the user described their energy at check-in."""

    LOW = "low"
    STEADY = "steady"
    HIGH = "high"


@dataclass(frozen=True, slots=True)
class PlanContext:
    """Everything the planner is allowed to know about one day."""

    windows: tuple[TimeWindow, ...]
    rules: EffectiveRules
    interests: tuple[str, ...]
    energy: EnergyLevel


@dataclass(frozen=True, slots=True)
class LLMBudget:
    """Hard ceilings for one provider call.

    The token numbers are deliberately generous: they are guardrails against a
    runaway request or response, not a billing optimiser. Token counts are
    estimated at four characters per token only when the provider does not
    return usage.
    """

    latency_seconds: float = 30.0
    max_prompt_tokens: int = 4000
    max_completion_tokens: int = 1200
    max_total_tokens: int = 5200


@dataclass(frozen=True, slots=True)
class Usage:
    """Token counts reported by the provider, when it reports them."""

    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None


@dataclass(frozen=True, slots=True)
class CompletionResponse:
    """The provider's raw text and usage, before any trust is placed in it."""

    content: str
    usage: Usage = Usage()


@dataclass(frozen=True, slots=True)
class GeneratedPlan:
    """A parsed plan, ready for the deterministic safety gate."""

    blocks: tuple[PlanBlock, ...]
    usage: Usage
