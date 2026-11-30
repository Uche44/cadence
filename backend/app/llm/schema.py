"""Parse the provider's JSON into the same blocks the safety gate expects.

Parsing is strict on purpose. A missing title, intensity, duration, start, end,
or tag list is a schema failure, not something to patch over with a default.
Silently inventing a field would hide a broken contract and make the plan's
safety impossible to reason about.
"""

from __future__ import annotations

import json
from datetime import time

from pydantic import BaseModel, Field, ValidationError

from app.llm.errors import LLMParseError, LLMSchemaError
from app.safety.models import Intensity
from app.safety.validation import PlanBlock
from app.timeutil import to_minutes


class RawBlock(BaseModel):
    """The block shape the model is asked to return."""

    title: str = Field(min_length=1)
    intensity: Intensity
    duration_minutes: int = Field(gt=0)
    start: time
    end: time
    tags: list[str]
    linked_interest: str | None = None


class RawPlan(BaseModel):
    """The top-level response shape."""

    blocks: list[RawBlock]


def _json_text(content: str) -> str:
    """Trim an optional markdown fence around the JSON.

    Models sometimes wrap structured output in ```json even when asked not to.
    Removing the fence is safe; guessing at broken JSON is not.
    """
    text = content.strip()
    if not text.startswith("```"):
        return text

    lines = text.splitlines()
    if lines and lines[0].startswith("```"):
        lines = lines[1:]
    if lines and lines[-1].strip() == "```":
        lines = lines[:-1]
    return "\n".join(lines).strip()


def _schema_error(error: ValidationError) -> LLMSchemaError:
    problems = error.errors()
    missing = [
        ".".join(str(part) for part in problem["loc"])
        for problem in problems
        if problem["type"] == "missing"
    ]
    if missing:
        return LLMSchemaError(
            missing[0],
            "missing required field"
            if len(missing) == 1
            else "missing required fields: " + ", ".join(missing),
        )

    first = problems[0]
    field = ".".join(str(part) for part in first["loc"]) or "response"
    return LLMSchemaError(field, str(first["msg"]))


def _to_block(raw: RawBlock, index: int) -> PlanBlock:
    if to_minutes(raw.end) <= to_minutes(raw.start):
        raise LLMSchemaError(f"blocks.{index}.end", "end must be after start")

    actual = to_minutes(raw.end) - to_minutes(raw.start)
    if raw.duration_minutes != actual:
        raise LLMSchemaError(
            f"blocks.{index}.duration_minutes",
            f"duration {raw.duration_minutes} does not match start and end ({actual})",
        )

    return PlanBlock(
        start=raw.start,
        end=raw.end,
        title=raw.title,
        intensity=raw.intensity,
        tags=frozenset(raw.tags),
        linked_interest=raw.linked_interest,
    )


def parse_plan(content: str) -> tuple[PlanBlock, ...]:
    """Turn one provider response into blocks, or raise a typed error."""
    try:
        payload = json.loads(_json_text(content))
    except (json.JSONDecodeError, TypeError) as error:
        raise LLMParseError("the provider did not return valid JSON") from error

    try:
        raw_plan = RawPlan.model_validate(payload)
    except ValidationError as error:
        raise _schema_error(error) from error

    return tuple(_to_block(raw, index) for index, raw in enumerate(raw_plan.blocks))
