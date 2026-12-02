"""Composition of the planning provider from application settings.

Tests replace ``app.state.plan_service`` with a fake, so this module only has to
answer one question: what should a real boot use? If no provider is configured,
the service still exists and fails with a typed configuration error. The plan
pipeline surfaces that error instead of substituting a deterministic plan.
"""

from __future__ import annotations

from app.config import Settings
from app.llm import (
    LLMConfigurationError,
    OpenAICompatibleProvider,
    PlanService,
)
from app.llm.models import CompletionResponse


class UnavailableProvider:
    """A provider that is honest about not being configured."""

    def complete(
        self,
        prompt: str,
        *,
        max_tokens: int,
        timeout: float,
    ) -> CompletionResponse:
        raise LLMConfigurationError("no planning provider is configured")


def build_plan_service(settings: Settings) -> PlanService:
    if not settings.llm_api_key.strip() or not settings.llm_model.strip():
        return PlanService(UnavailableProvider())

    return PlanService(
        OpenAICompatibleProvider(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key,
            model=settings.llm_model,
        )
    )
