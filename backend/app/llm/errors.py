"""Typed failures for the planning provider.

The provider is an unreliable external dependency. Every way it can fail gets a
name here so callers can decide what to do without inspecting strings, and so a
raw transport exception never escapes with a request object that still carries
the API key.

None of these messages include the key, the request headers, or the provider's
response body. A failure should explain *what* went wrong, not leak credentials.
"""

from __future__ import annotations


class LLMError(Exception):
    """Base class for every provider failure."""


class LLMConfigurationError(LLMError):
    """The provider is not configured well enough to call."""


class LLMTransportError(LLMError):
    """The provider could not be reached, or the connection broke."""


class LLMProviderError(LLMError):
    """The provider answered with a failure status."""


class LLMTemporaryError(LLMProviderError):
    """A 5xx, which may succeed when retried once."""


class LLMRateLimitError(LLMProviderError):
    """A 429, which may succeed after one backoff retry."""


class LLMParseError(LLMError):
    """The response body was not JSON, or did not carry usable content."""


class LLMSchemaError(LLMParseError):
    """The JSON parsed but did not match the plan contract.

    ``field`` is a dotted path such as ``blocks.0.title`` so the caller can name
    exactly what the provider omitted or got wrong.
    """

    def __init__(self, field: str, message: str) -> None:
        self.field = field
        super().__init__(f"{field}: {message}")


class LLMBudgetExceeded(LLMError):
    """A latency or token budget was exceeded before the plan was trusted.

    ``budget`` names which one: ``latency``, ``prompt_tokens``,
    ``completion_tokens``, or ``total_tokens``.
    """

    def __init__(self, budget: str, limit: float, actual: float | None = None) -> None:
        self.budget = budget
        self.limit = limit
        self.actual = actual
        detail = f"{budget} budget exceeded (limit {limit:g}"
        if actual is not None:
            detail += f", actual {actual:g}"
        super().__init__(detail + ")")


class LLMTimeoutError(LLMBudgetExceeded):
    """The deadline passed before a complete response arrived."""

    def __init__(self, limit: float, actual: float | None = None) -> None:
        super().__init__("latency", limit, actual)
        self.latency_seconds = limit
