"""Session completion: done and skipped are recorded, early exit is not."""

from __future__ import annotations

import json
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import BlockStatus, Completion, PlanBlock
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
    def __init__(self, content: str) -> None:
        self.content = content

    def complete(self, prompt: str, *, max_tokens: int, timeout: float) -> CompletionResponse:
        return CompletionResponse(content=self.content)


def ready_client(client: TestClient) -> dict:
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
    plan = json.dumps(
        {
            "blocks": [
                {
                    "title": "Gentle walk",
                    "intensity": "low",
                    "duration_minutes": 10,
                    "start": "08:00",
                    "end": "08:10",
                    "tags": ["walking"],
                    "linked_interest": "Walking in nature",
                }
            ]
        }
    )
    client.app.state.plan_service = PlanService(StubProvider(plan))
    response = client.post("/api/plan", params={"utc_offset_minutes": 0})
    assert response.status_code == 200, response.text
    return response.json()


def test_completing_a_session_marks_the_block_done_with_actual_elapsed_time(
    db_client: TestClient,
) -> None:
    body = ready_client(db_client)
    block_id = body["blocks"][0]["id"]

    response = db_client.post(
        f"/api/sessions/{block_id}/complete",
        json={"elapsed_seconds": 420},
        params={"utc_offset_minutes": 0},
    )

    assert response.status_code == 200, response.text
    assert response.json() == {"block_id": block_id, "status": "done", "elapsed_seconds": 420}

    with db_client.app.state.session_factory() as session:
        block = session.get(PlanBlock, block_id)
        assert block is not None
        assert block.status is BlockStatus.DONE
        completion = session.execute(
            select(Completion).where(Completion.block_id == block_id)
        ).scalar_one()
        assert completion.elapsed_seconds == 420


def test_skipping_a_session_records_a_skip_without_elapsed_time(db_client: TestClient) -> None:
    body = ready_client(db_client)
    block_id = body["blocks"][0]["id"]

    response = db_client.post(f"/api/sessions/{block_id}/skip", params={"utc_offset_minutes": 0})

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "skipped"

    with db_client.app.state.session_factory() as session:
        block = session.get(PlanBlock, block_id)
        assert block is not None
        assert block.status is BlockStatus.SKIPPED
        completion = session.execute(
            select(Completion).where(Completion.block_id == block_id)
        ).scalar_one()
        assert completion.elapsed_seconds is None


def test_a_block_from_another_day_is_not_found(db_client: TestClient) -> None:
    ready_client(db_client)

    response = db_client.post(
        "/api/sessions/not-a-real-block/complete",
        json={"elapsed_seconds": 60},
        params={"utc_offset_minutes": 0},
    )

    assert response.status_code == 404
