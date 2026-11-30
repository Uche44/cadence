"""Prompt assembly for one day's plan.

The prompt is a request, not a safety control. It states the limits clearly so
the model has the best chance of staying inside them, but the plan still has to
pass the deterministic gate in ``app.safety.validation`` before anyone sees it.

The same prompt is built for every provider. Nothing in it names the person:
interests and energy are personalization, an id or an email address is not.
"""

from __future__ import annotations

from app.llm.models import PlanContext

#: The tone every generated title and description must follow.
TONE_CONSTRAINTS: tuple[str, ...] = (
    "Warm, plain, and encouraging. Write like a calm friend, not a coach.",
    "One day at a time: no streaks, no catch-up, and no guilt about a missed day.",
    "Never use a persona name or pretend to be a particular person.",
    "No diagnosis, treatment, dosage, or clinical advice. Describe movement only.",
    "No pressure verbs such as should, must, or need to.",
    "Keep titles short enough for a phone card.",
)

_RESPONSE_SHAPE = (
    '{"blocks":[{"title":"...","intensity":"low|moderate|vigorous",'
    '"duration_minutes":10,"start":"HH:MM","end":"HH:MM",'
    '"tags":["walking"],"linked_interest":"..."}]}'
)


def _window_line(start: str, end: str, minutes: int) -> str:
    return f"- {start}-{end} ({minutes} min)"


def build_prompt(context: PlanContext) -> str:
    """Assemble a deterministic, single-message planning prompt."""
    rules = context.rules
    blocked = ", ".join(sorted(rules.blocked_tags)) or "none"
    interests = ", ".join(context.interests) or "none listed"
    windows = "\n".join(
        _window_line(
            window.start.strftime("%H:%M"),
            window.end.strftime("%H:%M"),
            window.duration_minutes,
        )
        for window in context.windows
    )

    tone = "\n".join(f"- {line}" for line in TONE_CONSTRAINTS)

    return (
        "Plan one day of gentle movement using the constraints below.\n\n"
        "Return only a JSON object with this shape, with no prose and no markdown fences:\n"
        f"{_RESPONSE_SHAPE}\n\n"
        f"Tone constraints:\n{tone}\n\n"
        "Today:\n"
        f"- Energy: {context.energy.value}\n"
        f"- Interests: {interests}\n\n"
        "Hard limits (never exceed):\n"
        f"- Maximum intensity: {rules.max_intensity.value}\n"
        f"- Block length: {rules.min_block_minutes} to {rules.max_block_minutes} minutes\n"
        f"- Daily total: at most {rules.max_daily_minutes} minutes\n"
        f"- Never use these tags: {blocked}\n\n"
        "Free windows (plan only inside these):\n"
        f"{windows or '- none today'}\n\n"
        "Every block must start and end inside one free window, and the blocks together "
        "must stay within the daily total. Return at least one block when a window is long "
        "enough. Use the interests above to choose the kind of movement, and keep the "
        "intensity at or below the cap."
    )
