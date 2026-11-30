"""The red-flag stop path: stop, rest, contact, and notes.

These tests are deliberately strict about the promises made on the stop screen:
the day is preserved, nothing is recommended, the contact link dials, and rest
is never recorded as a failure.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.db import (
    Checkin,
    Completion,
    CompletionOutcome,
    Plan,
    PlanBlock,
    PlanStatus,
    SymptomNote,
)
from app.safety.models import Intensity

PASSWORD = "correct horse battery"
SIGNUP = {
    "display_name": "Ada Lovelace",
    "email": "ada@example.com",
    "password": PASSWORD,
}

HEALTH = {"conditions": ["Type 2 diabetes"], "doctor_clearance": True}
INTERESTS = {"interests": ["Music & dancing", "Walking in nature", "Gardening"]}
ROUTINE = {"wake_minute": 390, "bed_minute": 1335, "equipment": ["bodyweight"]}


def onboard(client: TestClient, health: dict | None = None) -> TestClient:
    response = client.post("/api/auth/signup", json=SIGNUP)
    assert response.status_code == 201, response.text
    assert client.put("/api/onboarding/steps/1", json=health or HEALTH).status_code == 200
    assert client.put("/api/onboarding/steps/2", json=INTERESTS).status_code == 200
    assert client.put("/api/onboarding/steps/3", json=ROUTINE).status_code == 200
    assert client.post("/api/onboarding/consent", json={"accepted": True}).status_code == 200
    return client


def checkin_payload(**overrides: object) -> dict:
    payload: dict = {
        "energy": "steady",
        "symptoms": [],
        "notes": None,
        "commitments": [],
    }
    payload.update(overrides)
    return payload


def save(client: TestClient, payload: dict | None = None, offset: int = 0):
    return client.put(
        "/api/checkin",
        json=payload or checkin_payload(),
        params={"utc_offset_minutes": offset},
    )


def stop_state(client: TestClient, offset: int = 0) -> dict:
    response = client.get("/api/stop", params={"utc_offset_minutes": offset})
    assert response.status_code == 200, response.text
    return response.json()


def set_contact(
    client: TestClient,
    *,
    name: str | None = "David Jenkins",
    phone: str | None = "(555) 019-2834",
    relationship: str | None = "Spouse",
):
    return client.put(
        "/api/profile",
        json={
            "emergency_contact_name": name,
            "emergency_contact_phone": phone,
            "emergency_contact_relationship": relationship,
        },
    )


def only_checkin(client: TestClient) -> Checkin:
    with client.app.state.session_factory() as session:
        return session.execute(select(Checkin)).scalar_one()


def make_plan(client: TestClient) -> tuple[str, str]:
    """Create a plan with one block and one completion for preservation tests."""
    with client.app.state.session_factory() as session:
        checkin = session.execute(select(Checkin)).scalar_one()
        plan = Plan(checkin_id=checkin.id, pack_ids=["baseline"], rules_fingerprint="rules-1")
        session.add(plan)
        session.flush()
        block = PlanBlock(
            plan_id=plan.id,
            position=0,
            title="Gentle walk",
            intensity=Intensity.LOW,
            start_minute=600,
            end_minute=630,
            tags=["walking"],
        )
        session.add(block)
        session.flush()
        session.add(
            Completion(
                block_id=block.id,
                outcome=CompletionOutcome.DONE,
                felt_rating=None,
            )
        )
        session.commit()
        return plan.id, block.id


# ------------------------------------------------------------------- triggers


def test_a_red_flag_checkin_stops_the_day_and_keeps_the_record(
    db_client: TestClient,
) -> None:
    onboard(db_client)

    saved = save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))
    assert saved.status_code == 200, saved.text

    state = stop_state(db_client)

    assert state["active"] is True
    assert state["stopped_at"] is not None
    assert state["checkin_id"] == only_checkin(db_client).id
    assert state["matched"]
    assert "chest pain, pressure or tightness" in state["matched"]

    # The day is stopped, not deleted.
    assert db_client.get("/api/checkin").json()["exists"] is True
    assert db_client.get("/api/checkin").json()["symptoms"] == ["Chest pain or pressure"]


def test_the_stop_can_be_triggered_from_a_later_session(db_client: TestClient) -> None:
    onboard(db_client)
    assert save(db_client, checkin_payload()).status_code == 200

    response = db_client.post(
        "/api/stop",
        json={"symptoms": ["Chest pain or pressure"], "note": "Felt it during the walk."},
    )

    assert response.status_code == 200, response.text
    state = response.json()
    assert state["active"] is True
    assert "chest pain, pressure or tightness" in state["matched"]
    assert any("Felt it during the walk." in note["note"] for note in state["notes"])


def test_a_session_stop_needs_a_checkin_first(db_client: TestClient) -> None:
    onboard(db_client)

    response = db_client.post("/api/stop", json={"symptoms": []})

    assert response.status_code == 409
    assert "check in" in response.text.lower()


# ---------------------------------------------------------------- no advice


def test_the_stop_state_contains_no_exercise_recommendation(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    body = stop_state(db_client)
    text = json.dumps(body).lower()

    assert body["guidance"]
    assert body["emergency_guidance"]
    assert "try this instead" not in text
    assert "exercise" not in text
    assert "workout" not in text
    assert "recommended" not in text
    assert "duration" not in text


def test_stop_copy_avoids_diagnosis_dosage_and_treatment_language(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    body = stop_state(db_client)
    copy = f"{body['guidance']} {body['emergency_guidance']}".lower()

    for forbidden in ("diagnos", "dosage", "dose", "prescri", "treat", "medicat", " mg"):
        assert forbidden not in copy


# ------------------------------------------------------------- emergency contact


def test_an_emergency_contact_renders_with_a_dialable_tel_link(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    assert set_contact(db_client).status_code == 200
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    contact = stop_state(db_client)["emergency_contact"]

    assert contact is not None
    assert contact["name"] == "David Jenkins"
    assert contact["relationship"] == "Spouse"
    assert contact["phone"] == "(555) 019-2834"
    assert contact["tel"] == "tel:5550192834"


def test_a_country_code_is_preserved_in_the_tel_link(db_client: TestClient) -> None:
    onboard(db_client)
    assert (
        set_contact(
            db_client,
            name="Mum",
            phone="+44 (0)20 7946 0958",
            relationship="Mother",
        ).status_code
        == 200
    )
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    contact = stop_state(db_client)["emergency_contact"]

    assert contact is not None
    assert contact["tel"] == "tel:+4402079460958"


def test_without_a_contact_the_screen_falls_back_to_local_emergency_services(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    body = stop_state(db_client)

    assert body["emergency_contact"] is None
    assert body["emergency_guidance"]
    assert "local emergency services" in body["emergency_guidance"].lower()


def test_a_phone_number_that_cannot_be_dialled_is_rejected(db_client: TestClient) -> None:
    onboard(db_client)

    response = set_contact(db_client, phone="--")

    assert response.status_code == 422
    assert "phone" in response.text


# --------------------------------------------------------------------- rest


def test_resting_closes_the_day_without_completions_or_skips(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    save(db_client, checkin_payload())
    plan_id, block_id = make_plan(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    response = db_client.post("/api/stop/rest")

    assert response.status_code == 200, response.text
    state = response.json()
    assert state["active"] is False
    assert state["rested"] is True
    assert state["rested_at"] is not None

    with db_client.app.state.session_factory() as session:
        plan = session.get(Plan, plan_id)
        block = session.get(PlanBlock, block_id)
        completions = session.execute(select(func.count(Completion.id))).scalar_one()

    assert plan is not None and plan.status == PlanStatus.STOPPED
    assert block is not None and block.status.value == "planned"
    # The one completion was created by the test; resting added no other.
    assert completions == 1


def test_rest_requires_an_active_stop(db_client: TestClient) -> None:
    onboard(db_client)

    response = db_client.post("/api/stop/rest")

    assert response.status_code == 409


def test_resting_twice_is_idempotent(db_client: TestClient) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    first = db_client.post("/api/stop/rest")
    second = db_client.post("/api/stop/rest")

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["rested_at"] == second.json()["rested_at"]


# --------------------------------------------------------------------- notes


def test_symptom_notes_persist_with_a_timestamp_and_are_retrievable(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    response = db_client.post(
        "/api/stop/notes",
        json={"note": "Woke with chest tightness at 6am."},
    )

    assert response.status_code == 200, response.text
    saved = next(note for note in response.json()["notes"] if "chest tightness" in note["note"])
    assert saved["recorded_at"]
    assert datetime.fromisoformat(saved["recorded_at"].replace("Z", "+00:00")).tzinfo is not None

    # A later read returns the same note; the record outlives the request.
    later = stop_state(db_client)
    assert any(note["id"] == saved["id"] for note in later["notes"])


def test_the_automatic_stop_note_is_not_duplicated(db_client: TestClient) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    with db_client.app.state.session_factory() as session:
        automatic = session.execute(
            select(func.count(SymptomNote.id)).where(SymptomNote.note.like("Reported red flags:%"))
        ).scalar_one()

    assert automatic == 1


def test_the_automatic_note_names_only_matched_red_flags(db_client: TestClient) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure", "Slept badly"]))

    with db_client.app.state.session_factory() as session:
        automatic = session.execute(
            select(SymptomNote).where(SymptomNote.note.like("Reported red flags:%"))
        ).scalar_one()

    assert "chest pain, pressure or tightness" in automatic.note
    assert "Slept badly" not in automatic.note


# --------------------------------------------------------- stop is not a trap


def test_a_fresh_checkin_without_a_red_flag_clears_the_stop(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))
    assert stop_state(db_client)["active"] is True

    save(db_client, checkin_payload(symptoms=["Slept badly"]))

    state = stop_state(db_client)
    assert state["active"] is False
    assert state["stopped_at"] is None
    # The note written at the stop remains as history.
    assert any("Reported red flags" in note["note"] for note in state["notes"])


# ----------------------------------------------------------------- red flags


def test_listed_red_flags_are_the_union_of_the_active_packs(
    db_client: TestClient,
) -> None:
    onboard(
        db_client,
        health={
            "conditions": ["Type 2 diabetes", "Hypertension"],
            "doctor_clearance": True,
        },
    )

    rules = db_client.get("/api/onboarding").json()["rules"]["red_flags"]
    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]))

    listed = stop_state(db_client)["red_flag_symptoms"]

    assert set(listed) == set(rules)
    assert len(listed) == len(set(item.casefold() for item in listed))


# -------------------------------------------------------------------- access


def test_stop_state_requires_consent(db_client: TestClient) -> None:
    assert db_client.post("/api/auth/signup", json=SIGNUP).status_code == 201

    assert db_client.get("/api/stop").status_code == 403
    assert db_client.post("/api/stop/rest").status_code == 403
    assert db_client.post("/api/stop/notes", json={"note": "hello"}).status_code == 403


def test_the_stop_uses_the_users_local_day(db_client: TestClient) -> None:
    onboard(db_client)
    db_client.app.state.clock = lambda: datetime(2026, 11, 28, 0, 30, tzinfo=UTC)

    save(db_client, checkin_payload(symptoms=["Chest pain or pressure"]), offset=-180)

    local = stop_state(db_client, offset=-180)
    utc = stop_state(db_client, offset=0)

    assert local["date"] == "2026-11-27"
    assert local["active"] is True
    assert utc["date"] == "2026-11-28"
    assert utc["active"] is False
