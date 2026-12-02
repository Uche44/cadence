"""Emergency guidance for the stop screen.

The app does not store or dial a personal emergency contact. Every stop points
the user to local emergency services, which is the guidance that is safe for
everyone regardless of whether they have someone nearby.
"""

from __future__ import annotations


def emergency_guidance() -> str:
    """What to do when the user needs help."""
    return (
        "Call your local emergency services number now. "
        "If you cannot, ask someone nearby to call for you."
    )
