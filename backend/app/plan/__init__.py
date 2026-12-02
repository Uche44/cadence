"""Plan generation: gates, provider policy, strict rejection, and persistence.

The package exports the vocabulary the API and the tests share. Nothing here
knows about FastAPI; the HTTP shape lives in ``app.api.plan``.
"""

from app.plan.runtime import UnavailableProvider, build_plan_service
from app.plan.service import (
    AI_FAILURE_MESSAGES,
    COMPLETE_MESSAGE,
    EMPTY_MESSAGES,
    FALLBACK_MESSAGES,
    MAX_GENERATION_ATTEMPTS,
    NO_CHECKIN_MESSAGE,
    STOPPED_MESSAGE,
    EmptyReason,
    FallbackReason,
    PlanError,
    PlanState,
    PlanView,
    ReplanReason,
    generate_plan,
    local_minute,
    read_plan,
)

__all__ = [
    "AI_FAILURE_MESSAGES",
    "COMPLETE_MESSAGE",
    "EMPTY_MESSAGES",
    "FALLBACK_MESSAGES",
    "MAX_GENERATION_ATTEMPTS",
    "NO_CHECKIN_MESSAGE",
    "STOPPED_MESSAGE",
    "EmptyReason",
    "FallbackReason",
    "PlanError",
    "PlanState",
    "PlanView",
    "ReplanReason",
    "UnavailableProvider",
    "build_plan_service",
    "generate_plan",
    "local_minute",
    "read_plan",
]
