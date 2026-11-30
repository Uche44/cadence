"""Red-flag stop endpoints.

The stop screen is the highest-stakes screen in the product, so its state is
read from one place and written through one service. There is deliberately no
endpoint that returns an exercise alongside a stop.
"""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session, sessionmaker

from app.auth.dependencies import require_same_origin
from app.checkin.catalog import MAX_NOTES, MAX_UTC_OFFSET, MIN_UTC_OFFSET
from app.checkin.service import canonicalize_symptoms, get_checkin, local_today
from app.db import Checkin, User
from app.deps import app_now, app_registry, app_session_factory
from app.onboarding.dependencies import require_current_consent
from app.onboarding.service import snapshot
from app.safety.models import EffectiveRules
from app.safety.registry import PackRegistry
from app.safety.validation import STOP_GUIDANCE, red_flag_stop
from app.stop.contacts import EmergencyContact
from app.stop.service import (
    MAX_SYMPTOM_NOTE,
    StopError,
    add_note,
    mark_stopped,
    rest_for_today,
    stop_view,
)

router = APIRouter(
    prefix="/stop",
    tags=["stop"],
    dependencies=[Depends(require_same_origin)],
)


# ------------------------------------------------------------------- requests


class StopRequest(BaseModel):
    symptoms: list[str] = Field(default_factory=list)
    note: str | None = Field(default=None, max_length=MAX_NOTES)

    @field_validator("symptoms")
    @classmethod
    def _symptoms_are_usable(cls, value: list[str]) -> list[str]:
        return canonicalize_symptoms(value)


class NoteRequest(BaseModel):
    note: str = Field(min_length=1, max_length=MAX_SYMPTOM_NOTE)

    @field_validator("note")
    @classmethod
    def _note_is_usable(cls, value: str) -> str:
        cleaned = " ".join(value.split()).strip()
        if not cleaned:
            raise ValueError("Write a note before saving it.")
        return cleaned


# ------------------------------------------------------------------ responses


class EmergencyContactOut(BaseModel):
    name: str
    relationship: str | None
    phone: str
    tel: str


class SymptomNoteOut(BaseModel):
    id: str
    note: str
    recorded_at: datetime


class StopStateOut(BaseModel):
    date: date
    active: bool
    rested: bool
    stopped_at: datetime | None
    rested_at: datetime | None
    checkin_id: str | None
    red_flag_symptoms: list[str]
    matched: list[str]
    guidance: str
    emergency_contact: EmergencyContactOut | None
    emergency_guidance: str
    notes: list[SymptomNoteOut]


# ------------------------------------------------------------------- assembly


def _unique(values: list[str]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for value in values:
        key = value.casefold()
        if key in seen:
            continue
        seen.add(key)
        ordered.append(value)
    return ordered


def _contact_out(contact: EmergencyContact | None) -> EmergencyContactOut | None:
    if contact is None:
        return None
    return EmergencyContactOut(
        name=contact.name,
        relationship=contact.relationship,
        phone=contact.phone,
        tel=contact.tel,
    )


def _matched(checkin: Checkin | None, rules: EffectiveRules) -> list[str]:
    if checkin is None:
        return []
    signal = red_flag_stop(list(checkin.symptoms), rules)
    return list(signal.matched) if signal is not None else []


def _state(
    session: Session,
    user: User,
    registry: PackRegistry,
    now: datetime,
    utc_offset_minutes: int,
) -> StopStateOut:
    found = snapshot(session, user, registry)
    day = local_today(now, utc_offset_minutes)
    checkin = get_checkin(session, user.id, day)
    view = stop_view(session, user, found.profile, checkin)

    return StopStateOut(
        date=day,
        active=view.active,
        rested=checkin is not None and checkin.rested_at is not None,
        stopped_at=checkin.stopped_at if checkin is not None else None,
        rested_at=checkin.rested_at if checkin is not None else None,
        checkin_id=checkin.id if checkin is not None else None,
        red_flag_symptoms=_unique(list(found.rules.red_flags)),
        matched=_matched(checkin, found.rules),
        guidance=STOP_GUIDANCE,
        emergency_contact=_contact_out(view.contact),
        emergency_guidance=view.emergency_guidance,
        notes=[
            SymptomNoteOut(id=note.id, note=note.note, recorded_at=note.recorded_at)
            for note in view.notes
        ],
    )


def _checkin_for(
    session: Session, user: User, now: datetime, offset: int
) -> tuple[Checkin | None, date]:
    day = local_today(now, offset)
    return get_checkin(session, user.id, day), day


# --------------------------------------------------------------------- routes


@router.get("", response_model=StopStateOut)
def read_stop(
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    registry: PackRegistry = Depends(app_registry),
    now: datetime = Depends(app_now),
) -> StopStateOut:
    session = factory()
    try:
        return _state(session, user, registry, now, utc_offset_minutes)
    finally:
        session.close()


@router.post("", response_model=StopStateOut)
def trigger_stop(
    payload: StopRequest,
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    registry: PackRegistry = Depends(app_registry),
    now: datetime = Depends(app_now),
) -> StopStateOut:
    """Stop the day from a later session, not only from the morning check-in."""
    session = factory()
    try:
        checkin, _ = _checkin_for(session, user, now, utc_offset_minutes)
        if checkin is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Check in first so today has a record to stop.",
            )

        if payload.symptoms:
            existing = {value.casefold() for value in checkin.symptoms}
            merged = list(checkin.symptoms)
            for symptom in payload.symptoms:
                if symptom.casefold() not in existing:
                    existing.add(symptom.casefold())
                    merged.append(symptom)
            checkin.symptoms = merged

        # The automatic note names only the symptoms that actually matched a
        # red flag. Other symptoms stay on the check-in record; calling them
        # red flags would make the saved note lie.
        signal = red_flag_stop(list(checkin.symptoms), snapshot(session, user, registry).rules)
        mark_stopped(
            session,
            user,
            checkin,
            symptoms=list(signal.matched) if signal is not None else [],
            note=payload.note,
            now=now,
        )
        session.commit()
        return _state(session, user, registry, now, utc_offset_minutes)
    finally:
        session.close()


@router.post("/rest", response_model=StopStateOut)
def rest(
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    registry: PackRegistry = Depends(app_registry),
    now: datetime = Depends(app_now),
) -> StopStateOut:
    """Close the day as rested, with no completion or skip attached."""
    session = factory()
    try:
        checkin, _ = _checkin_for(session, user, now, utc_offset_minutes)
        if checkin is None or checkin.stopped_at is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="There is no stop to close for today.",
            )

        if checkin.rested_at is None:
            rest_for_today(checkin, now)
            session.commit()

        return _state(session, user, registry, now, utc_offset_minutes)
    finally:
        session.close()


@router.post("/notes", response_model=StopStateOut)
def save_note(
    payload: NoteRequest,
    utc_offset_minutes: int = Query(0, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET),
    user: User = Depends(require_current_consent),
    factory: sessionmaker[Session] = Depends(app_session_factory),
    registry: PackRegistry = Depends(app_registry),
    now: datetime = Depends(app_now),
) -> StopStateOut:
    session = factory()
    try:
        checkin, _ = _checkin_for(session, user, now, utc_offset_minutes)
        try:
            add_note(session, user, checkin, payload.note, now)
        except StopError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)
            ) from error
        session.commit()
        return _state(session, user, registry, now, utc_offset_minutes)
    finally:
        session.close()
