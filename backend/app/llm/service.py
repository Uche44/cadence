"""Plan generation over an unreliable provider.

This module owns the policy around the client: assemble the prompt, enforce the
latency and token budgets, retry a rate limit or a 5xx exactly once, then parse
the response into blocks. It does not decide whether the plan is safe; that is
the next gate's job, and keeping the two apart is what lets the model be wrong
without the product being unsafe.
"""

from __future__ import annotations

import time
from collections.abc import Callable

from app.llm.errors import (
    LLMBudgetExceeded,
    LLMRateLimitError,
    LLMTemporaryError,
    LLMTimeoutError,
)
from app.llm.models import (
    CompletionResponse,
    GeneratedPlan,
    LLMBudget,
    PlanContext,
    Usage,
)
from app.llm.prompt import build_prompt
from app.llm.provider import CompletionProvider
from app.llm.schema import parse_plan

#: One retry means two attempts. More than that turns an outage into a hang.
DEFAULT_MAX_ATTEMPTS = 2
DEFAULT_BACKOFF_SECONDS = 0.5

#: The provider does not always return usage. This estimate is intentionally
#: rough and only used to enforce a ceiling, never to bill anyone.
CHARS_PER_TOKEN = 4


def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, (len(text) + CHARS_PER_TOKEN - 1) // CHARS_PER_TOKEN)


class PlanService:
    """Generate one plan, or fail with a typed reason the caller can handle."""

    def __init__(
        self,
        provider: CompletionProvider,
        *,
        budget: LLMBudget | None = None,
        max_attempts: int = DEFAULT_MAX_ATTEMPTS,
        backoff_seconds: float = DEFAULT_BACKOFF_SECONDS,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        if max_attempts < 1:
            raise ValueError("max_attempts must allow at least one attempt")
        if backoff_seconds < 0:
            raise ValueError("backoff_seconds cannot be negative")

        self._provider = provider
        self._budget = budget or LLMBudget()
        self._max_attempts = max_attempts
        self._backoff_seconds = backoff_seconds
        self._clock = clock
        self._sleep = sleep

    def generate(self, context: PlanContext) -> GeneratedPlan:
        prompt = build_prompt(context)
        prompt_tokens = estimate_tokens(prompt)
        if prompt_tokens > self._budget.max_prompt_tokens:
            raise LLMBudgetExceeded(
                "prompt_tokens",
                self._budget.max_prompt_tokens,
                prompt_tokens,
            )

        started = self._clock()
        deadline = started + self._budget.latency_seconds
        response = self._complete(prompt, deadline)

        elapsed = self._clock() - started
        if elapsed > self._budget.latency_seconds:
            raise LLMTimeoutError(self._budget.latency_seconds, elapsed)

        usage = self._checked_usage(response, prompt_tokens)
        blocks = parse_plan(response.content)
        return GeneratedPlan(blocks=blocks, usage=usage)

    # ------------------------------------------------------------------ retry

    def _complete(self, prompt: str, deadline: float) -> CompletionResponse:
        attempt = 0
        while True:
            attempt += 1
            remaining = deadline - self._clock()
            if remaining <= 0:
                raise LLMTimeoutError(self._budget.latency_seconds)

            try:
                return self._provider.complete(
                    prompt,
                    max_tokens=self._budget.max_completion_tokens,
                    timeout=remaining,
                )
            except (LLMRateLimitError, LLMTemporaryError):
                if attempt >= self._max_attempts:
                    raise
                self._sleep(self._backoff_seconds)

    # ----------------------------------------------------------------- budget

    def _checked_usage(self, response: CompletionResponse, prompt_estimate: int) -> Usage:
        reported = response.usage
        prompt_tokens = reported.prompt_tokens
        completion_tokens = reported.completion_tokens
        total_tokens = reported.total_tokens

        if prompt_tokens is None:
            prompt_tokens = prompt_estimate
        if completion_tokens is None:
            completion_tokens = estimate_tokens(response.content)
        if total_tokens is None:
            total_tokens = prompt_tokens + completion_tokens

        if prompt_tokens > self._budget.max_prompt_tokens:
            raise LLMBudgetExceeded(
                "prompt_tokens",
                self._budget.max_prompt_tokens,
                prompt_tokens,
            )
        if completion_tokens > self._budget.max_completion_tokens:
            raise LLMBudgetExceeded(
                "completion_tokens",
                self._budget.max_completion_tokens,
                completion_tokens,
            )
        if total_tokens > self._budget.max_total_tokens:
            raise LLMBudgetExceeded(
                "total_tokens",
                self._budget.max_total_tokens,
                total_tokens,
            )

        return Usage(
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
        )
