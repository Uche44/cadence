"""Emergency-contact formatting for the stop screen.

A phone number is only useful if the dial link works. This module keeps the
normalisation in one place so the API and the screen cannot disagree about what
``tel:`` should contain.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.db import Profile


@dataclass(frozen=True, slots=True)
class EmergencyContact:
    name: str
    relationship: str | None
    phone: str
    tel: str


def normalize_phone(value: str | None) -> str | None:
    """Reduce a human phone number to digits, preserving a leading ``+``.

    Returns ``None`` when there is not enough to dial. Parentheses, spaces,
    dots and dashes are presentation, not part of the number.
    """
    if value is None:
        return None

    cleaned = value.strip()
    if not cleaned:
        return None

    digits = "".join(character for character in cleaned if character.isdigit())
    if len(digits) < 3:
        return None

    return f"+{digits}" if cleaned.startswith("+") else digits


def tel_uri(value: str | None) -> str | None:
    normalized = normalize_phone(value)
    return f"tel:{normalized}" if normalized is not None else None


def emergency_contact(profile: Profile) -> EmergencyContact | None:
    """The profile's contact, or ``None`` when there is no dialable number."""
    tel = tel_uri(profile.emergency_contact_phone)
    if tel is None:
        return None

    phone = (profile.emergency_contact_phone or "").strip()
    name = (profile.emergency_contact_name or "").strip() or "Emergency contact"
    relationship = (profile.emergency_contact_relationship or "").strip() or None
    return EmergencyContact(name=name, relationship=relationship, phone=phone, tel=tel)


def emergency_guidance(contact: EmergencyContact | None) -> str:
    """What to do when the user needs help, with or without a saved contact."""
    if contact is not None:
        return (
            f"Call {contact.name} now. If you cannot reach them, "
            "call your local emergency services."
        )
    return (
        "No emergency contact is saved. Call your local emergency services number now. "
        "If you cannot, ask someone nearby to call for you."
    )
