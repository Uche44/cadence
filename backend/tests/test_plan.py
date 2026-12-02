"""Plan generation: gates, regeneration, strict rejection, and the timeline contract.

The provider in every test is a fake. That is deliberate: the product promise is
that correctness does not depend on the model behaving, so the suite should be
able to make it misbehave on demand.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import (
    BlockStatus,
    Checkin,
    Completion,
    CompletionOutcome,
    Plan,
    PlanBlock,
    PlanStatus,
)
from app.llm import PlanService
from app.llm.models import CompletionResponse
from app.plan import AI_FAILURE_MESSAGES, EMPTY_MESSAGES, FALLBACK_MESSAGES
from app.safety.models import Intensity

PASSWORD = "correct horse battery"
SIGNUP = {
    "display_name": "Ada Lovelace",
    "email": "ada@example.com",
    "password": PASSWORD,
}

HEALTH = {"conditions": ["Type 2 diabetes"], "doctor_clearance": True}
NO_CLEARANCE_HEALTH = {"conditions": ["Type 2 diabetes"], "doctor_clearance": False}
INTERESTS = {"interests": ["Music & dancing", "Walking in nature", "Gardening"]}
ROUTINE = {"wake_minute": 390, "bed_minute": 1335, "equipment": ["bodyweight"]}

FIXED_NOW = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)

VALID_BLOCK = {
    "title": "Gentle walk",
    "intensity": "low",
    "duration_minutes": 10,
    "start": "08:00",
    "end": "08:10",
    "tags": ["walking"],
    "linked_interest": "Walking in nature",
}


def block(
    *,
    title: str = "Gentle walk",
    intensity: str = "low",
    start: str = "08:00",
    end: str = "08:10",
    tags: list[str] | None = None,
    linked_interest: str | None = "Walking in nature",
) -> dict:
    hours, minutes = (int(part) for part in start.split(":"))
    end_hours, end_minutes = (int(part) for part in end.split(":"))
    duration = (end_hours * 60 + end_minutes) - (hours * 60 + minutes)
    return {
        "title": title,
        "intensity": intensity,
        "duration_minutes": duration,
        "start": start,
        "end": end,
        "tags": ["walking"] if tags is None else tags,
        "linked_interest": linked_interest,
    }


def plan_json(*blocks: dict) -> str:
    return json.dumps({"blocks": list(blocks)})


class StubProvider:
    """A completion provider that returns queued text, or raises queued errors."""

    def __init__(self, outcomes: list[object]) -> None:
        self.outcomes = list(outcomes)
        self.calls: list[dict[str, object]] = []

    def complete(
        self,
        prompt: str,
        *,
        max_tokens: int,
        timeout: float,
    ) -> CompletionResponse:
        self.calls.append({"prompt": prompt, "max_tokens": max_tokens, "timeout": timeout})
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return CompletionResponse(content=str(outcome))


def install_provider(client: TestClient, outcomes: list[object]) -> StubProvider:
    provider = StubProvider(outcomes)
    client.app.state.plan_service = PlanService(provider, sleep=lambda _seconds: None)
    return provider


def freeze(client: TestClient, moment: datetime = FIXED_NOW) -> None:
    client.app.state.clock = lambda: moment


def onboard(client: TestClient, health: dict | None = None) -> TestClient:
    response = client.post("/api/auth/signup", json=SIGNUP)
    assert response.status_code == 201, response.text
    assert client.put("/api/onboarding/steps/1", json=health or HEALTH).status_code == 200
    assert client.put("/api/onboarding/steps/2", json=INTERESTS).status_code == 200
    assert client.put("/api/onboarding/steps/3", json=ROUTINE).status_code == 200
    assert client.post("/api/onboarding/consent", json={"accepted": True}).status_code == 200
    return client


def save_checkin(client: TestClient, **overrides: object) -> dict:
    payload: dict = {
        "energy": "steady",
        "symptoms": [],
        "notes": None,
        "commitments": [],
    }
    payload.update(overrides)
    response = client.put("/api/checkin", json=payload, params={"utc_offset_minutes": 0})
    assert response.status_code == 200, response.text
    return response.json()


def build(client: TestClient) -> dict:
    response = client.post("/api/plan", params={"utc_offset_minutes": 0})
    assert response.status_code == 200, response.text
    return response.json()


def build_failure(client: TestClient) -> dict:
    response = client.post("/api/plan", params={"utc_offset_minutes": 0})
    assert response.status_code == 502, response.text
    return response.json()


def read(client: TestClient) -> dict:
    response = client.get("/api/plan", params={"utc_offset_minutes": 0})
    assert response.status_code == 200, response.text
    return response.json()


def stored_plan(client: TestClient) -> Plan:
    with client.app.state.session_factory() as session:
        return session.execute(select(Plan)).scalar_one()


def stored_blocks(client: TestClient) -> list[PlanBlock]:
    with client.app.state.session_factory() as session:
        return list(session.execute(select(PlanBlock).order_by(PlanBlock.position)).scalars().all())


# ------------------------------------------------------------------- happy path


def test_a_valid_plan_persists_and_every_block_sits_inside_a_free_window(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(
        db_client,
        commitments=[{"label": "Work", "start_minute": 540, "end_minute": 600}],
    )
    provider = install_provider(db_client, [plan_json(VALID_BLOCK)])

    body = build(db_client)

    assert body["state"] == "ready"
    assert body["fallback"] is None
    assert body["summary"]["block_count"] == 1
    assert body["summary"]["total_minutes"] == 10
    assert body["blocks"][0]["title"] == "Gentle walk"
    assert body["blocks"][0]["start_minute"] == 480
    assert body["blocks"][0]["end_minute"] == 490
    assert body["blocks"][0]["status"] == "planned"
    assert len(provider.calls) == 1

    windows = body["windows"]
    assert any(window["start_minute"] <= 480 and window["end_minute"] >= 490 for window in windows)

    plan = stored_plan(db_client)
    assert plan.status is PlanStatus.PLANNED
    assert len(stored_blocks(db_client)) == 1


def test_a_legacy_fallback_plan_is_not_shown_and_is_replaced_by_ai(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)

    with db_client.app.state.session_factory() as session:
        checkin = session.execute(select(Checkin)).scalar_one()
        plan = Plan(
            checkin_id=checkin.id,
            status=PlanStatus.PLANNED,
            pack_ids=[],
            rules_fingerprint="legacy",
            fallback_reason="provider_error",
            generated_at=FIXED_NOW,
        )
        session.add(plan)
        session.flush()
        session.add(
            PlanBlock(
                plan_id=plan.id,
                position=0,
                title="Gentle walk",
                intensity=Intensity.LOW,
                start_minute=480,
                end_minute=490,
                tags=["walking"],
                linked_interest=None,
                status=BlockStatus.PLANNED,
            )
        )
        session.commit()

    before = read(db_client)
    assert before["state"] == "empty"
    assert before["empty_reason"] == "not_generated"
    assert before["blocks"] == []

    provider = install_provider(db_client, [plan_json(VALID_BLOCK)])
    after = build(db_client)

    assert len(provider.calls) == 1
    assert after["state"] == "ready"
    assert after["fallback"] is None
    assert after["blocks"][0]["title"] == "Gentle walk"


# --------------------------------------------------------------- regeneration


def test_an_intensity_violation_regenerates_once_then_is_rejected(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    too_hard = block(intensity="vigorous")
    provider = install_provider(db_client, [plan_json(too_hard), plan_json(too_hard)])

    body = build_failure(db_client)

    assert len(provider.calls) == 2
    assert "intensity limit" in body["detail"].lower()
    assert stored_blocks(db_client) == []


def test_a_blocked_tag_regenerates_once_then_is_rejected(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    blocked = block(tags=["high_impact"])
    provider = install_provider(db_client, [plan_json(blocked), plan_json(blocked)])

    body = build_failure(db_client)

    assert len(provider.calls) == 2
    assert "outside today's plan" in body["detail"].lower()
    assert stored_blocks(db_client) == []


def test_zero_blocks_is_rejected_not_replaced(db_client: TestClient) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    provider = install_provider(db_client, [plan_json(), plan_json()])

    body = build_failure(db_client)

    assert len(provider.calls) == 2
    assert "did not return any sessions" in body["detail"].lower()
    assert stored_blocks(db_client) == []


def test_malformed_output_is_rejected_after_the_documented_retry(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    provider = install_provider(db_client, ["this is not json", "still not json"])

    body = build_failure(db_client)

    assert len(provider.calls) == 2
    assert "could not read" in body["detail"].lower()
    assert stored_blocks(db_client) == []


# --------------------------------------------------------------------- gates


def test_no_free_windows_is_a_distinct_empty_state_with_zero_provider_calls(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(
        db_client,
        commitments=[{"label": "All day", "start_minute": 390, "end_minute": 1335}],
    )
    provider = install_provider(db_client, [])

    body = build(db_client)

    assert provider.calls == []
    assert body["state"] == "empty"
    assert body["empty_reason"] == "no_free_windows"
    assert body["message"]
    assert body["blocks"] == []
    assert body["can_generate"] is False

    again = read(db_client)
    assert again["state"] == "empty"
    assert again["empty_reason"] == "no_free_windows"
    assert provider.calls == []


def test_missing_doctor_clearance_blocks_with_zero_provider_calls(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client, health=NO_CLEARANCE_HEALTH)
    save_checkin(db_client)
    provider = install_provider(db_client, [])

    body = build(db_client)

    assert provider.calls == []
    assert body["state"] == "blocked"
    assert "doctor has not cleared you" in body["message"]
    assert body["blocks"] == []


def test_a_red_flag_reaches_the_stop_state_before_any_provider_call(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client, symptoms=["Chest pain or pressure"])
    provider = install_provider(db_client, [])

    body = build(db_client)

    assert provider.calls == []
    assert body["state"] == "stopped"
    assert body["blocks"] == []
    assert "rest" in body["message"].lower()


def test_before_the_first_plan_the_day_is_an_empty_state_not_a_provider_call(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    provider = install_provider(db_client, [])

    body = read(db_client)

    assert provider.calls == []
    assert body["state"] == "empty"
    assert body["empty_reason"] == "not_generated"
    assert body["blocks"] == []
    assert body["summary"]["block_count"] == 0
    assert body["can_generate"] is True


# ---------------------------------------------------------------- regeneration


def test_regeneration_preserves_completed_blocks_and_replaces_unfinished_ones(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    first = block(title="Morning walk", start="08:00", end="08:10")
    unfinished = block(title="Midday stretch", start="10:00", end="10:10")
    install_provider(db_client, [plan_json(first, unfinished)])

    body = build(db_client)
    assert body["state"] == "ready"

    with db_client.app.state.session_factory() as session:
        plan = session.execute(select(Plan)).scalar_one()
        morning = session.execute(
            select(PlanBlock).where(PlanBlock.title == "Morning walk")
        ).scalar_one()
        midday = session.execute(
            select(PlanBlock).where(PlanBlock.title == "Midday stretch")
        ).scalar_one()
        morning.status = BlockStatus.DONE
        session.add(Completion(block_id=morning.id, outcome=CompletionOutcome.DONE))
        session.commit()
        done_id = morning.id
        unfinished_id = midday.id
        plan_id = plan.id

    install_provider(
        db_client, [plan_json(block(title="Afternoon walk", start="12:00", end="12:10"))]
    )
    regenerated = build(db_client)

    assert regenerated["state"] == "ready"
    assert regenerated["fallback"] is None
    assert [item["start_minute"] for item in regenerated["blocks"]] == [480, 720]

    with db_client.app.state.session_factory() as session:
        plan = session.get(Plan, plan_id)
        assert plan is not None
        rows = {row.id: row for row in plan.blocks}

        assert done_id in rows
        assert rows[done_id].status is BlockStatus.DONE
        assert rows[done_id].completion is not None

        assert unfinished_id not in rows
        assert any(row.title == "Afternoon walk" for row in rows.values())
        assert len(rows) == 2


# -------------------------------------------------------------------- summary


def test_home_summary_is_derived_from_the_persisted_plan(db_client: TestClient) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    install_provider(
        db_client,
        [
            plan_json(
                block(title="Walk", start="08:00", end="08:10"),
                block(title="Stretch", start="11:00", end="11:15"),
            )
        ],
    )

    body = build(db_client)
    assert body["summary"]["block_count"] == 2

    home = db_client.get("/api/home").json()
    assert home["plan"]["block_count"] == 2
    assert home["plan"]["total_minutes"] == 25
    assert home["plan"]["completed_count"] == 0

    # Change the persisted row, not the response, and the summary must follow.
    with db_client.app.state.session_factory() as session:
        walk = session.execute(select(PlanBlock).where(PlanBlock.title == "Walk")).scalar_one()
        walk.end_minute = 500
        walk.status = BlockStatus.DONE
        session.commit()

    changed = db_client.get("/api/home").json()
    assert changed["plan"]["block_count"] == 2
    assert changed["plan"]["total_minutes"] == 35
    assert changed["plan"]["completed_count"] == 1


# ------------------------------------------------------------------- timeline


def test_timeline_orders_blocks_and_keeps_commitments_as_non_actionable_context(
    db_client: TestClient,
) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(
        db_client,
        commitments=[{"label": "Work", "start_minute": 540, "end_minute": 600}],
    )
    install_provider(
        db_client,
        [
            plan_json(
                block(title="Lunch walk", start="12:00", end="12:10"),
                block(title="Morning walk", start="08:00", end="08:10"),
            )
        ],
    )

    body = build(db_client)

    assert [item["start_minute"] for item in body["blocks"]] == [480, 720]
    assert [item["start_minute"] for item in body["commitments"]] == [540]
    assert body["commitments"][0]["label"] == "Work"
    assert "can_start" not in body["commitments"][0]
    assert "status" not in body["commitments"][0]


def test_a_past_block_never_offers_a_start_action(db_client: TestClient) -> None:
    freeze(db_client)
    onboard(db_client)
    save_checkin(db_client)
    install_provider(
        db_client,
        [
            plan_json(
                block(title="Morning walk", start="08:00", end="08:10"),
                block(title="Afternoon walk", start="13:00", end="13:10"),
            )
        ],
    )

    body = build(db_client)

    by_title = {item["title"]: item for item in body["blocks"]}
    assert by_title["Morning walk"]["can_start"] is False
    assert by_title["Afternoon walk"]["can_start"] is True

    with db_client.app.state.session_factory() as session:
        morning = session.execute(
            select(PlanBlock).where(PlanBlock.title == "Morning walk")
        ).scalar_one()
        morning.status = BlockStatus.DONE
        session.commit()

    after = read(db_client)
    done = next(item for item in after["blocks"] if item["title"] == "Morning walk")
    assert done["can_start"] is False


# ---------------------------------------------------------------------- copy


def test_state_and_fallback_copy_has_no_persona_or_clinical_language() -> None:
    banned = (
        "diagnos",
        "prescrib",
        "dosage",
        "treatment",
        "patient",
        "syndrome",
        "you have",
        "sandra",
    )
    copy = (
        list(FALLBACK_MESSAGES.values())
        + list(AI_FAILURE_MESSAGES.values())
        + list(EMPTY_MESSAGES.values())
    )

    for sentence in copy:
        lowered = sentence.lower()
        for word in banned:
            assert word not in lowered, f"{word!r} leaked into {sentence!r}"
