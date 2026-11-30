"""The red-flag stop path.

A stop is a state, not a deletion. The check-in stays, the plan stays, and every
block and completion stays with it; the only things that change are the stop
timestamps and the plan's status. That is what lets a later export tell the
truth about the day.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import Checkin, Plan, PlanStatus, Profile, SymptomNote, User
from app.stop.contacts import EmergencyContact, emergency_contact, emergency_guidance

MAX_SYMPTOM_NOTE: int = 2000


class StopError(ValueError):
    """A stop action the server cannot accept."""


@dataclass(frozen=True, slots=True)
class StopView:
    checkin: Checkin | None
    active: bool
    contact: EmergencyContact | None
    emergency_guidance: str
    notes: list[SymptomNote]


def _clean_note(value: str | None) -> str | None:
    if value is None:
        return None
    text = " ".join(value.split()).strip()
    return text or None


def note_text(symptoms: list[str], note: str | None) -> str:
    """The timestamped note saved automatically on the first stop."""
    parts: list[str] = []
    if symptoms:
        parts.append("Reported red flags: " + "; ".join(symptoms))
    cleaned = _clean_note(note)
    if cleaned:
        parts.append(cleaned)

    text = "\n\n".join(parts) or "Red-flag stop recorded."
    return text[:MAX_SYMPTOM_NOTE]


def plan_for(session: Session, checkin: Checkin) -> Plan | None:
    return session.execute(select(Plan).where(Plan.checkin_id == checkin.id)).scalar_one_or_none()


def notes_for(session: Session, user_id: str, limit: int = 50) -> list[SymptomNote]:
    return list(
        session.execute(
            select(SymptomNote)
            .where(SymptomNote.user_id == user_id)
            .order_by(SymptomNote.recorded_at.desc(), SymptomNote.id.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )


def mark_stopped(
    session: Session,
    user: User,
    checkin: Checkin,
    *,
    symptoms: list[str],
    note: str | None,
    now: datetime,
) -> Checkin:
    """Stop the day, deactivating any plan without removing its history.

    The automatic note is written only on the first stop. A later red-flag save
    on the same day updates the check-in but does not duplicate the record.
    """
    first_stop = checkin.stopped_at is None
    if first_stop:
        checkin.stopped_at = now
    checkin.rested_at = None

    plan = plan_for(session, checkin)
    if plan is not None:
        plan.status = PlanStatus.STOPPED

    if first_stop:
        session.add(
            SymptomNote(
                user_id=user.id,
                checkin_id=checkin.id,
                note=note_text(symptoms, note),
                recorded_at=now,
            )
        )

    session.flush()
    return checkin


def clear_stop(checkin: Checkin) -> None:
    """Reopen the day after a fresh check-in reports no red flag.

    A stop is not a prison. If the user re-checks in and the red flag is gone,
    they may move again; the history of the earlier stop remains in the notes.
    """
    checkin.stopped_at = None
    checkin.rested_at = None


def rest_for_today(checkin: Checkin, now: datetime) -> Checkin:
    """Close the day as rested without touching completions or block statuses."""
    if checkin.stopped_at is None:
        checkin.stopped_at = now
    checkin.rested_at = now
    return checkin


def add_note(
    session: Session,
    user: User,
    checkin: Checkin | None,
    note: str,
    now: datetime,
) -> SymptomNote:
    cleaned = _clean_note(note)
    if not cleaned:
        raise StopError("Write a note before saving it.")
    if len(cleaned) > MAX_SYMPTOM_NOTE:
        raise StopError(f"Keep the note to {MAX_SYMPTOM_NOTE} characters.")

    saved = SymptomNote(
        user_id=user.id,
        checkin_id=checkin.id if checkin is not None else None,
        note=cleaned,
        recorded_at=now,
    )
    session.add(saved)
    session.flush()
    return saved


def stop_view(
    session: Session,
    user: User,
    profile: Profile,
    checkin: Checkin | None,
) -> StopView:
    contact = emergency_contact(profile)
    return StopView(
        checkin=checkin,
        active=(
            checkin is not None and checkin.stopped_at is not None and checkin.rested_at is None
        ),
        contact=contact,
        emergency_guidance=emergency_guidance(contact),
        notes=notes_for(session, user.id),
    )
