"""The provider boundary: prompt, parsing, budgets, retries, and secrets.

No network and no database. Every provider here is a fake transport or a small
stub, which is the point: swapping a provider must not require touching the
planner, and an outage must be testable without waiting for one.
"""

from __future__ import annotations

import json
import logging
from datetime import time

import httpx
import pytest

from app.llm import (
    TONE_CONSTRAINTS,
    LLMBudget,
    LLMBudgetExceeded,
    LLMParseError,
    LLMProviderError,
    LLMRateLimitError,
    LLMSchemaError,
    LLMTemporaryError,
    LLMTimeoutError,
    LLMTransportError,
    OpenAICompatibleProvider,
    PlanContext,
    PlanService,
    Usage,
    build_prompt,
    parse_plan,
)
from app.llm.models import CompletionResponse, EnergyLevel
from app.safety.models import EffectiveRules, Intensity
from app.scheduling.free_windows import TimeWindow

WINDOW_ONE = TimeWindow(start=time(8, 0), end=time(9, 30))
WINDOW_TWO = TimeWindow(start=time(17, 0), end=time(18, 0))

RULES = EffectiveRules(
    pack_ids=("baseline",),
    max_intensity=Intensity.MODERATE,
    max_block_minutes=20,
    min_block_minutes=5,
    max_daily_minutes=45,
    blocked_tags=frozenset({"running", "jumping"}),
    red_flags=(),
    sources=(),
    guidance=(),
    requires_doctor_clearance=False,
    is_conservative=False,
    notices=(),
)

CONTEXT = PlanContext(
    windows=(WINDOW_ONE, WINDOW_TWO),
    rules=RULES,
    interests=("Gardening", "Music & dancing"),
    energy=EnergyLevel.LOW,
)

VALID_BLOCK = {
    "title": "Gentle walk",
    "intensity": "low",
    "duration_minutes": 10,
    "start": "08:00",
    "end": "08:10",
    "tags": ["walking"],
    "linked_interest": "Walking in nature",
}

VALID_PLAN = {"blocks": [VALID_BLOCK]}


def plan_json(block: dict | None = None) -> str:
    return json.dumps({"blocks": [block or VALID_BLOCK]})


def completion(content: str | None = None, usage: Usage | None = None) -> CompletionResponse:
    return CompletionResponse(content=content or plan_json(), usage=usage or Usage())


class FakeClock:
    def __init__(self, value: float = 0.0) -> None:
        self.value = value

    def __call__(self) -> float:
        return self.value


class StubProvider:
    def __init__(self, outcomes: list[object]) -> None:
        self._outcomes = list(outcomes)
        self.calls: list[dict[str, object]] = []

    def complete(self, prompt: str, *, max_tokens: int, timeout: float) -> CompletionResponse:
        self.calls.append({"prompt": prompt, "max_tokens": max_tokens, "timeout": timeout})
        outcome = self._outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        if callable(outcome):
            return outcome()
        assert isinstance(outcome, CompletionResponse)
        return outcome


def service_for(provider: StubProvider, **overrides: object) -> PlanService:
    budget = LLMBudget(
        latency_seconds=30.0,
        max_prompt_tokens=4000,
        max_completion_tokens=1200,
        max_total_tokens=5200,
    )
    return PlanService(
        provider,
        budget=budget,
        sleep=lambda _seconds: None,
        clock=FakeClock(),
        **overrides,
    )


# --------------------------------------------------------------------- prompt


def test_the_prompt_carries_windows_caps_tags_interests_energy_and_tone() -> None:
    prompt = build_prompt(CONTEXT)

    for fragment in (
        "08:00",
        "09:30",
        "17:00",
        "18:00",
        "moderate",
        "5 to 20 minutes",
        "45 minutes",
        "running",
        "jumping",
        "Gardening",
        "Music & dancing",
        "low",
    ):
        assert fragment in prompt

    for constraint in TONE_CONSTRAINTS:
        assert constraint in prompt


def test_the_prompt_contains_no_raw_profile_identifiers() -> None:
    prompt = build_prompt(CONTEXT).lower()

    for identifier in (
        "user_id",
        "user-1",
        "email",
        "ada@example.com",
        "display_name",
        "password",
    ):
        assert identifier not in prompt


# --------------------------------------------------------------------- parsing


def test_valid_json_parses_into_the_block_schema() -> None:
    blocks = parse_plan(plan_json())

    assert len(blocks) == 1
    block = blocks[0]
    assert block.title == "Gentle walk"
    assert block.intensity is Intensity.LOW
    assert block.start == time(8, 0)
    assert block.end == time(8, 10)
    assert block.duration_minutes == 10
    assert block.tags == frozenset({"walking"})
    assert block.linked_interest == "Walking in nature"


def test_a_markdown_fence_around_valid_json_is_tolerated() -> None:
    blocks = parse_plan(f"```json\n{plan_json()}\n```")

    assert blocks[0].title == "Gentle walk"


def test_malformed_json_is_a_typed_parse_error() -> None:
    with pytest.raises(LLMParseError):
        parse_plan('{"blocks": [}')


@pytest.mark.parametrize(
    "field",
    ["title", "intensity", "duration_minutes", "start", "end", "tags"],
)
def test_a_missing_block_field_names_the_field(field: str) -> None:
    block = dict(VALID_BLOCK)
    del block[field]

    with pytest.raises(LLMSchemaError) as caught:
        parse_plan(json.dumps({"blocks": [block]}))

    assert field in caught.value.field
    assert field in str(caught.value)


def test_a_missing_blocks_list_names_blocks() -> None:
    with pytest.raises(LLMSchemaError) as caught:
        parse_plan("{}")

    assert caught.value.field == "blocks"


def test_an_invalid_intensity_is_a_schema_error() -> None:
    block = {**VALID_BLOCK, "intensity": "extreme"}

    with pytest.raises(LLMSchemaError) as caught:
        parse_plan(json.dumps({"blocks": [block]}))

    assert caught.value.field == "blocks.0.intensity"


def test_an_end_before_the_start_is_a_schema_error() -> None:
    block = {**VALID_BLOCK, "start": "08:10", "end": "08:00", "duration_minutes": 10}

    with pytest.raises(LLMSchemaError) as caught:
        parse_plan(json.dumps({"blocks": [block]}))

    assert caught.value.field == "blocks.0.end"


def test_a_duration_that_contradicts_start_and_end_is_a_schema_error() -> None:
    block = {**VALID_BLOCK, "duration_minutes": 15}

    with pytest.raises(LLMSchemaError) as caught:
        parse_plan(json.dumps({"blocks": [block]}))

    assert caught.value.field == "blocks.0.duration_minutes"


# --------------------------------------------------------------------- retries


def test_a_rate_limit_gets_exactly_one_retry_then_a_typed_error() -> None:
    sleeps: list[float] = []
    provider = StubProvider([LLMRateLimitError("slow down"), LLMRateLimitError("still limited")])
    service = PlanService(
        provider,
        budget=LLMBudget(),
        sleep=sleeps.append,
        clock=FakeClock(),
    )

    with pytest.raises(LLMRateLimitError):
        service.generate(CONTEXT)

    assert len(provider.calls) == 2
    assert sleeps == [0.5]


def test_a_temporary_failure_gets_the_same_retry_policy_then_a_typed_error() -> None:
    sleeps: list[float] = []
    provider = StubProvider([LLMTemporaryError("bad gateway"), LLMTemporaryError("still down")])
    service = PlanService(
        provider,
        budget=LLMBudget(),
        sleep=sleeps.append,
        clock=FakeClock(),
    )

    with pytest.raises(LLMProviderError) as caught:
        service.generate(CONTEXT)

    assert isinstance(caught.value, LLMTemporaryError)
    assert len(provider.calls) == 2
    assert sleeps == [0.5]


def test_a_retry_can_succeed() -> None:
    provider = StubProvider([LLMRateLimitError("slow down"), completion()])
    service = PlanService(
        provider,
        budget=LLMBudget(),
        sleep=lambda _seconds: None,
        clock=FakeClock(),
    )

    plan = service.generate(CONTEXT)

    assert plan.blocks[0].title == "Gentle walk"
    assert len(provider.calls) == 2


# --------------------------------------------------------------------- budgets


def test_a_prompt_over_the_token_budget_never_reaches_the_provider() -> None:
    provider = StubProvider([completion()])
    service = PlanService(
        provider,
        budget=LLMBudget(max_prompt_tokens=1),
        sleep=lambda _seconds: None,
        clock=FakeClock(),
    )

    with pytest.raises(LLMBudgetExceeded) as caught:
        service.generate(CONTEXT)

    assert caught.value.budget == "prompt_tokens"
    assert provider.calls == []


def test_a_completion_over_the_token_budget_is_rejected() -> None:
    provider = StubProvider(
        [completion(usage=Usage(prompt_tokens=10, completion_tokens=500, total_tokens=510))]
    )
    service = PlanService(
        provider,
        budget=LLMBudget(
            max_prompt_tokens=4000,
            max_completion_tokens=100,
            max_total_tokens=1000,
        ),
        sleep=lambda _seconds: None,
        clock=FakeClock(),
    )

    with pytest.raises(LLMBudgetExceeded) as caught:
        service.generate(CONTEXT)

    assert caught.value.budget == "completion_tokens"


def test_a_response_over_the_total_token_budget_is_rejected() -> None:
    provider = StubProvider(
        [completion(usage=Usage(prompt_tokens=10, completion_tokens=50, total_tokens=2000))]
    )
    service = PlanService(
        provider,
        budget=LLMBudget(
            max_prompt_tokens=4000,
            max_completion_tokens=100,
            max_total_tokens=1000,
        ),
        sleep=lambda _seconds: None,
        clock=FakeClock(),
    )

    with pytest.raises(LLMBudgetExceeded) as caught:
        service.generate(CONTEXT)

    assert caught.value.budget == "total_tokens"


def test_a_late_response_is_a_typed_timeout_naming_latency() -> None:
    clock = FakeClock()

    def slow_response() -> CompletionResponse:
        clock.value = 11.0
        return completion()

    provider = StubProvider([slow_response])
    service = PlanService(
        provider,
        budget=LLMBudget(latency_seconds=10.0),
        sleep=lambda _seconds: None,
        clock=clock,
    )

    with pytest.raises(LLMTimeoutError) as caught:
        service.generate(CONTEXT)

    assert caught.value.budget == "latency"
    assert caught.value.latency_seconds == 10.0


def test_a_transport_timeout_is_a_typed_timeout() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("too slow", request=request)

    provider = OpenAICompatibleProvider(
        base_url="https://provider.example/v1",
        api_key="secret",
        model="model",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(LLMTimeoutError) as caught:
        provider.complete("prompt", max_tokens=10, timeout=2.0)

    assert caught.value.budget == "latency"
    provider.close()


# ------------------------------------------------------------------ provider


def _success_handler(
    calls: list[httpx.Request],
) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": plan_json()}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 20, "total_tokens": 30},
            },
        )

    return httpx.MockTransport(handler)


def test_the_same_interface_works_against_two_base_urls() -> None:
    seen_a: list[httpx.Request] = []
    seen_b: list[httpx.Request] = []

    with httpx.Client(transport=_success_handler(seen_a)) as client_a:
        provider_a = OpenAICompatibleProvider(
            base_url="https://alpha.example/v1",
            api_key="alpha-key",
            model="alpha-model",
            client=client_a,
        )
        plan_a = PlanService(provider_a, sleep=lambda _s: None).generate(CONTEXT)

    with httpx.Client(transport=_success_handler(seen_b)) as client_b:
        provider_b = OpenAICompatibleProvider(
            base_url="https://beta.example/v1",
            api_key="beta-key",
            model="beta-model",
            client=client_b,
        )
        plan_b = PlanService(provider_b, sleep=lambda _s: None).generate(CONTEXT)

    assert plan_a.blocks == plan_b.blocks
    assert str(seen_a[0].url) == "https://alpha.example/v1/chat/completions"
    assert str(seen_b[0].url) == "https://beta.example/v1/chat/completions"
    assert seen_a[0].headers["authorization"] == "Bearer alpha-key"
    assert seen_b[0].headers["authorization"] == "Bearer beta-key"


def test_the_request_body_carries_the_prompt_and_the_token_ceiling() -> None:
    calls: list[httpx.Request] = []
    provider = OpenAICompatibleProvider(
        base_url="https://provider.example/v1",
        api_key="key",
        model="chosen-model",
        transport=_success_handler(calls),
    )

    service = PlanService(
        provider,
        budget=LLMBudget(max_completion_tokens=321),
        sleep=lambda _s: None,
    )
    service.generate(CONTEXT)

    body = json.loads(calls[0].content)
    assert body["model"] == "chosen-model"
    assert body["max_tokens"] == 321
    assert body["messages"][0]["role"] == "user"
    assert "08:00" in body["messages"][0]["content"]
    provider.close()


def test_missing_content_in_the_envelope_is_a_parse_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"message": {}}]})

    provider = OpenAICompatibleProvider(
        base_url="https://provider.example/v1",
        api_key="key",
        model="model",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(LLMParseError):
        provider.complete("prompt", max_tokens=10, timeout=2)

    provider.close()


def test_a_connection_failure_is_a_typed_transport_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    provider = OpenAICompatibleProvider(
        base_url="https://provider.example/v1",
        api_key="secret",
        model="model",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(LLMTransportError):
        provider.complete("prompt", max_tokens=10, timeout=2)

    provider.close()


# -------------------------------------------------------------------- secrets


def test_the_api_key_never_appears_in_errors_logs_or_the_request_body(
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret = "sk-super-secret-key"
    bodies: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode())
        return httpx.Response(500, json={"error": "upstream exploded"})

    provider = OpenAICompatibleProvider(
        base_url="https://provider.example/v1",
        api_key=secret,
        model="model",
        transport=httpx.MockTransport(handler),
    )
    service = PlanService(provider, sleep=lambda _s: None)

    with caplog.at_level(logging.DEBUG), pytest.raises(LLMProviderError) as caught:
        service.generate(CONTEXT)

    assert secret not in str(caught.value)
    assert secret not in repr(caught.value)
    assert secret not in caplog.text
    assert secret not in bodies[0]
    provider.close()
