"""The full journey, in one run, through the public API.

Each step asserts on what the person would see, not on internal bookkeeping:
the plan exists, a session finished, re-planning kept it, the wrap-up locked the
day, and progress counted only real movement.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from fastapi.testclient import TestClient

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


class StubProvider:
    def __init__(self, *payloads: str) -> None:
        self.payloads = list(payloads)

    def complete(self, prompt: str, *, max_tokens: int, timeout: float) -> CompletionResponse:
        return CompletionResponse(content=self.payloads.pop(0))


def block(title: str, start: str, end: str) -> dict:
    sh, sm = (int(part) for part in start.split(":"))
    eh, em = (int(part) for part in end.split(":"))
    return {
        "title": title,
        "intensity": "low",
        "duration_minutes": (eh * 60 + em) - (sh * 60 + sm),
        "start": start,
        "end": end,
        "tags": ["walking"],
        "linked_interest": "Walking in nature",
    }


def test_full_journey_from_signup_to_progress(db_client: TestClient) -> None:
    db_client.app.state.clock = lambda: NOW

    assert db_client.post("/api/auth/signup", json=SIGNUP).status_code == 201
    assert db_client.put("/api/onboarding/steps/1", json=HEALTH).status_code == 200
    assert db_client.put("/api/onboarding/steps/2", json=INTERESTS).status_code == 200
    assert db_client.put("/api/onboarding/steps/3", json=ROUTINE).status_code == 200
    assert db_client.post("/api/onboarding/consent", json={"accepted": True}).status_code == 200

    checkin = db_client.put(
        "/api/checkin",
        json={"energy": "steady", "symptoms": [], "notes": None, "commitments": []},
        params={"utc_offset_minutes": 0},
    )
    assert checkin.status_code == 200

    db_client.app.state.plan_service = PlanService(
        StubProvider(
            json.dumps(
                {
                    "blocks": [
                        block("Afternoon walk", "14:00", "14:10"),
                        block("Evening walk", "15:00", "15:10"),
                    ]
                }
            ),
            json.dumps({"blocks": [block("Later walk", "16:00", "16:10")]}),
        )
    )
    built = db_client.post("/api/plan", params={"utc_offset_minutes": 0})
    assert built.status_code == 200, built.text
    plan = built.json()
    assert plan["state"] == "ready"
    assert len(plan["blocks"]) == 2
    completed_id = plan["blocks"][0]["id"]

    finished = db_client.post(
        f"/api/sessions/{completed_id}/complete",
        json={"elapsed_seconds": 600},
        params={"utc_offset_minutes": 0},
    )
    assert finished.status_code == 200
    assert finished.json()["status"] == "done"

    replanned = db_client.post(
        "/api/plan",
        params={"utc_offset_minutes": 0},
        json={"reason": "energy_dropped"},
    )
    assert replanned.status_code == 200, replanned.text
    after = replanned.json()
    assert completed_id in [item["id"] for item in after["blocks"]]
    assert any(item["title"] == "Later walk" for item in after["blocks"])

    remaining = [item["id"] for item in after["blocks"] if item["id"] != completed_id]
    wrapped = db_client.post(
        "/api/wrapup",
        params={"utc_offset_minutes": 0},
        json={
            "outcomes": [
                {"block_id": block_id, "outcome": "skipped", "reason": "chose_rest"}
                for block_id in remaining
            ],
            "felt_rating": "just_right",
        },
    )
    assert wrapped.status_code == 200, wrapped.text
    summary = wrapped.json()
    assert summary["done_count"] == 1
    assert summary["locked"] is True

    progress = db_client.get("/api/progress", params={"utc_offset_minutes": 0})
    assert progress.status_code == 200
    body = progress.json()
    assert body["active_minutes"] == 10
    assert body["completed_sessions"] == 1
    assert body["pacing_rate"] == 50
    assert sum(item["percent"] for item in body["breakdown"]) == 100
    assert body["insight"] is None
