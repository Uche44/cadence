"""Re-plan and wrap-up: future-only changes, honest counts, and a lock."""

from __future__ import annotations

import json
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import BlockStatus, Completion, Plan, PlanBlock
from app.llm import PlanService
from app.llm.models import CompletionResponse

SIGNUP = {
    "display_name": "Ada Lovelace",
    "email": "ada@example.com",
    "password": "correct horse battery",
}
HEALTH = {"conditions": ["Type 2 diabetes"], "doctor_clearance": True}
INTERESTS = {"interests": ["Music & dancing", "Walking in nature", "Gardening"]}
ROUTINE = {"wake_minute": 390, "bed_minute": 1335, "equipment": ["bodyweight"]}
NOW = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)


def block(title: str, start: str, end: str, intensity: str = "low") -> dict:
    sh, sm = (int(part) for part in start.split(":"))
    eh, em = (int(part) for part in end.split(":"))
    return {
        "title": title,
        "intensity": intensity,
        "duration_minutes": (eh * 60 + em) - (sh * 60 + sm),
        "start": start,
        "end": end,
        "tags": ["walking"],
        "linked_interest": "Walking in nature",
    }


class StubProvider:
    def __init__(self, *payloads: str) -> None:
        self.payloads = list(payloads)

    def complete(self, prompt: str, *, max_tokens: int, timeout: float) -> CompletionResponse:
        return CompletionResponse(content=self.payloads.pop(0))


def onboard(client: TestClient) -> None:
    client.app.state.clock = lambda: NOW
    assert client.post("/api/auth/signup", json=SIGNUP).status_code == 201
    assert client.put("/api/onboarding/steps/1", json=HEALTH).status_code == 200
    assert client.put("/api/onboarding/steps/2", json=INTERESTS).status_code == 200
    assert client.put("/api/onboarding/steps/3", json=ROUTINE).status_code == 200
    assert client.post("/api/onboarding/consent", json={"accepted": True}).status_code == 200
    assert (
        client.put(
            "/api/checkin",
            json={"energy": "steady", "symptoms": [], "notes": None, "commitments": []},
            params={"utc_offset_minutes": 0},
        ).status_code
        == 200
    )


def build(client: TestClient, *payloads: str, reason: str | None = None) -> dict:
    client.app.state.plan_service = PlanService(StubProvider(*payloads))
    response = client.post(
        "/api/plan",
        params={"utc_offset_minutes": 0},
        json={"reason": reason} if reason else None,
    )
    assert response.status_code == 200, response.text
    return response.json()


def mark_done(client: TestClient, title: str) -> None:
    with client.app.state.session_factory() as session:
        block = session.execute(select(PlanBlock).where(PlanBlock.title == title)).scalar_one()
        block.status = BlockStatus.DONE
        session.commit()


def test_replan_uses_only_future_windows_and_keeps_completed_blocks(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    first = json.dumps(
        {
            "blocks": [
                block("Morning walk", "08:00", "08:10"),
                block("Afternoon walk", "14:00", "14:10"),
            ]
        }
    )
    plan = build(db_client, first)
    morning_id = next(item["id"] for item in plan["blocks"] if item["title"] == "Morning walk")
    mark_done(db_client, "Morning walk")

    replanned = build(
        db_client,
        json.dumps({"blocks": [block("Late walk", "13:00", "13:10")]}),
        reason="energy_dropped",
    )

    starts = [item["start_minute"] for item in replanned["blocks"]]
    assert starts == [480, 780]
    assert morning_id in [item["id"] for item in replanned["blocks"]]
    assert replanned["state"] == "ready"


def test_five_minutes_replan_never_creates_more_than_five_minutes(
    db_client: TestClient,
) -> None:
    onboard(db_client)
    build(db_client, json.dumps({"blocks": [block("Morning walk", "08:00", "08:10")]}))

    replanned = build(
        db_client,
        json.dumps({"blocks": [block("Quick stretch", "13:00", "13:05")]}),
        reason="five_minutes",
    )

    assert replanned["summary"]["total_minutes"] <= 5
    assert all(item["duration_minutes"] <= 5 for item in replanned["blocks"])


def test_wrapup_counts_skip_reasons_locks_and_reopens(db_client: TestClient) -> None:
    onboard(db_client)
    plan = build(
        db_client,
        json.dumps(
            {
                "blocks": [
                    block("One", "08:00", "08:10"),
                    block("Two", "09:00", "09:10"),
                    block("Three", "10:00", "10:10"),
                ]
            }
        ),
    )
    ids = {item["title"]: item["id"] for item in plan["blocks"]}
    mark_done(db_client, "One")

    response = db_client.post(
        "/api/wrapup",
        params={"utc_offset_minutes": 0},
        json={
            "outcomes": [
                {"block_id": ids["Two"], "outcome": "done"},
                {"block_id": ids["Three"], "outcome": "skipped", "reason": "too_tired"},
            ],
            "felt_rating": "just_right",
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["done_count"] == 2
    assert body["skipped_count"] == 1
    assert body["percent_complete"] == 67
    assert body["locked"] is True

    with db_client.app.state.session_factory() as session:
        skipped = session.get(PlanBlock, ids["Three"])
        assert skipped is not None
        assert skipped.status is BlockStatus.SKIPPED
        completion = session.execute(
            select(Completion).where(Completion.block_id == ids["Three"])
        ).scalar_one()
        assert completion.reason == "too_tired"

    locked_replan = db_client.post(
        "/api/plan", params={"utc_offset_minutes": 0}, json={"reason": "energy_dropped"}
    )
    assert locked_replan.status_code == 409

    reopened = db_client.post("/api/wrapup/reopen", params={"utc_offset_minutes": 0})
    assert reopened.status_code == 200
    assert reopened.json()["locked"] is False

    with db_client.app.state.session_factory() as session:
        stored = session.execute(select(Plan)).scalar_one()
        assert stored is not None
