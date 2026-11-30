"""The one place that talks HTTP to a model provider.

The interface is deliberately tiny, so a second provider can be swapped in
without touching prompt assembly, parsing, or the safety gate. The concrete
client speaks the OpenAI chat-completions shape because Groq and several other
hosted models expose the same contract.
"""

from __future__ import annotations

from typing import Protocol

import httpx

from app.llm.errors import (
    LLMConfigurationError,
    LLMParseError,
    LLMProviderError,
    LLMRateLimitError,
    LLMTemporaryError,
    LLMTimeoutError,
    LLMTransportError,
)
from app.llm.models import CompletionResponse, Usage


class CompletionProvider(Protocol):
    """What the planning service needs from any provider."""

    def complete(
        self,
        prompt: str,
        *,
        max_tokens: int,
        timeout: float,
    ) -> CompletionResponse: ...


def _int_or_none(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _usage_from(payload: dict[str, object]) -> Usage:
    raw = payload.get("usage")
    if not isinstance(raw, dict):
        return Usage()
    return Usage(
        prompt_tokens=_int_or_none(raw.get("prompt_tokens")),
        completion_tokens=_int_or_none(raw.get("completion_tokens")),
        total_tokens=_int_or_none(raw.get("total_tokens")),
    )


class OpenAICompatibleProvider:
    """An OpenAI-compatible chat-completions client.

    ``client`` and ``transport`` are injection points for tests. The tests use
    ``httpx.MockTransport`` so the suite never opens a socket.
    """

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        client: httpx.Client | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        if client is not None and transport is not None:
            raise ValueError("pass either a client or a transport, not both")
        if not base_url.strip():
            raise LLMConfigurationError("a provider base URL is required")
        if not model.strip():
            raise LLMConfigurationError("a provider model id is required")

        self.base_url = base_url.rstrip("/")
        self.model = model
        self._api_key = api_key
        self._client = client or httpx.Client(transport=transport)
        self._owns_client = client is None

    @property
    def endpoint(self) -> str:
        return f"{self.base_url}/chat/completions"

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> OpenAICompatibleProvider:
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()

    def complete(
        self,
        prompt: str,
        *,
        max_tokens: int,
        timeout: float,
    ) -> CompletionResponse:
        body = {
            "model": self.model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.4,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
        }

        try:
            response = self._client.post(
                self.endpoint,
                json=body,
                headers={"Authorization": f"Bearer {self._api_key}"},
                timeout=timeout,
            )
        except httpx.TimeoutException:
            # Never chain the transport error: its request object contains the
            # Authorization header, and therefore the key.
            raise LLMTimeoutError(timeout) from None
        except httpx.HTTPError:
            raise LLMTransportError("the provider could not be reached") from None

        if response.status_code == 429:
            raise LLMRateLimitError("the provider rate-limited the request")
        if 500 <= response.status_code < 600:
            raise LLMTemporaryError(f"the provider returned HTTP {response.status_code}")
        if response.status_code >= 400:
            raise LLMProviderError(f"the provider returned HTTP {response.status_code}")

        try:
            payload = response.json()
        except ValueError:
            raise LLMParseError("the provider response was not JSON") from None
        if not isinstance(payload, dict):
            raise LLMParseError("the provider response was not a JSON object")

        choices = payload.get("choices")
        if not isinstance(choices, list) or not choices:
            raise LLMParseError("the provider response did not include a choice")
        first = choices[0]
        message = first.get("message") if isinstance(first, dict) else None
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str):
            raise LLMParseError("the provider response did not include text content")

        return CompletionResponse(content=content, usage=_usage_from(payload))
