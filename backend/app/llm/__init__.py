"""The model-provider boundary.

Everything that talks to an LLM lives under this package. The rest of the app
depends on these names, never on a provider SDK or an HTTP shape.
"""

from app.llm.errors import (
    LLMBudgetExceeded,
    LLMConfigurationError,
    LLMError,
    LLMParseError,
    LLMProviderError,
    LLMRateLimitError,
    LLMSchemaError,
    LLMTemporaryError,
    LLMTimeoutError,
    LLMTransportError,
)
from app.llm.models import (
    CompletionResponse,
    EnergyLevel,
    GeneratedPlan,
    LLMBudget,
    PlanContext,
    Usage,
)
from app.llm.prompt import TONE_CONSTRAINTS, build_prompt
from app.llm.provider import CompletionProvider, OpenAICompatibleProvider
from app.llm.schema import parse_plan
from app.llm.service import PlanService, estimate_tokens

__all__ = [
    "TONE_CONSTRAINTS",
    "CompletionProvider",
    "CompletionResponse",
    "EnergyLevel",
    "GeneratedPlan",
    "LLMBudget",
    "LLMBudgetExceeded",
    "LLMConfigurationError",
    "LLMError",
    "LLMParseError",
    "LLMProviderError",
    "LLMRateLimitError",
    "LLMSchemaError",
    "LLMTemporaryError",
    "LLMTimeoutError",
    "LLMTransportError",
    "OpenAICompatibleProvider",
    "PlanContext",
    "PlanService",
    "Usage",
    "build_prompt",
    "estimate_tokens",
    "parse_plan",
]
