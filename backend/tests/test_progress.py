"""Progress numbers must be true, and a week is the user's local week."""

from __future__ import annotations

from datetime import UTC, date, datetime

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import (
    BlockStatus,
    Checkin,
    Energy,
    Plan,
    PlanBlock,
    PlanStatus,
    User,
)
from app.safety.models import Intensity

SIGNUP = {
    "display_name": "Ada Lovelace",
    "email": "ada@example.com",
    "password": "correct horse battery",
}
HEALTH = {"conditions": ["Type 2 diabetes"], "doctor_clearance": True}
INTERESTS = {"interests": ["Music & dancing", "Walking in nature", "Gardening"]}
ROUTINE = {"wake_minute": 390, "bed_minute": 1335, "equipment": ["bodyweight"]}


def onboard(client: TestClient, now: datetime) -> None:
    client.app.state.clock = lambda: now
    assert client.post("/api/auth/signup", json=SIGNUP).status_code == 201
    assert client.put("/api/onboarding/steps/1", json=HEALTH).status_code == 200
    assert client.put("/api/onboarding/steps/2", json=INTERESTS).status_code == 200
    assert client.put("/api/onboarding/steps/3", json=ROUTINE).status_code == 200
    assert client.post("/api/onboarding/consent", json={"accepted": True}).status_code == 200


def add_day(
    client: TestClient,
    day: date,
    blocks: list[tuple[str, int, int, BlockStatus, str | None]],
    *,
    rested: bool = False,
    now: datetime | None = None,
) -> None:
    with client.app.state.session_factory() as session:
        user = session.execute(select(User)).scalar_one()
        checkin = Checkin(
            user_id=user.id,
            local_date=day,
            energy=Energy.STEADY,
            rested_at=now if rested else None,
        )
        session.add(checkin)
        session.flush()
        plan = Plan(checkin_id=checkin.id, status=PlanStatus.PLANNED)
        session.add(plan)
        session.flush()
        for position, (title, start, end, status, interest) in enumerate(blocks):
            session.add(
                PlanBlock(
                    plan_id=plan.id,
                    position=position,
                    title=title,
                    intensity=Intensity.LOW,
                    start_minute=start,
                    end_minute=end,
                    tags=[],
                    linked_interest=interest,
                    status=status,
                )
            )
        session.commit()


def progress(client: TestClient, offset: int = 0) -> dict:
    response = client.get("/api/progress", params={"utc_offset_minutes": offset})
    assert response.status_code == 200, response.text
    return response.json()


def test_active_minutes_use_only_completed_blocks_and_breakdown_sums_to_100(
    db_client: TestClient,
) -> None:
    now = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)  # Tuesday
    onboard(db_client, now)
    add_day(
        db_client,
        date(2026, 11, 30),
        [
            ("Morning walk", 480, 490, BlockStatus.DONE, "Walking in nature"),
            ("Dance break", 600, 610, BlockStatus.DONE, "Music & dancing"),
            ("Garden tidy", 660, 690, BlockStatus.SKIPPED, "Gardening"),
            ("Evening walk", 720, 740, BlockStatus.PLANNED, "Walking in nature"),
        ],
    )
    # Three one-minute completions make the shares round to 48/48/4, not 99%.
    add_day(
        db_client,
        date(2026, 12, 1),
        [
            ("Walk", 480, 481, BlockStatus.DONE, "Walking in nature"),
            ("Dance", 600, 601, BlockStatus.DONE, "Music & dancing"),
            ("Garden", 660, 661, BlockStatus.DONE, "Gardening"),
        ],
    )

    body = progress(db_client)

    assert body["active_minutes"] == 23
    assert body["completed_sessions"] == 5
    assert body["skipped_sessions"] == 1
    assert body["pacing_rate"] == 83
    assert sum(item["percent"] for item in body["breakdown"]) == 100
    assert body["insight"] is None


def test_a_rested_day_is_neutral_while_a_missed_day_resets_the_streak(
    db_client: TestClient,
) -> None:
    now = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)  # Wednesday
    onboard(db_client, now)
    done = BlockStatus.DONE
    add_day(db_client, date(2026, 11, 27), [("Friday", 480, 490, done, "Walking")])
    add_day(db_client, date(2026, 11, 29), [("Sunday", 480, 490, done, "Walking")])
    add_day(db_client, date(2026, 11, 30), [("Monday", 480, 490, done, "Walking")])
    add_day(db_client, date(2026, 12, 1), [], rested=True, now=now)
    add_day(db_client, date(2026, 12, 2), [("Wednesday", 480, 490, done, "Walking")])

    body = progress(db_client)

    # Wed + Mon + Sun count. Tuesday was rested (neutral); Saturday was missed,
    # so Friday cannot extend the run any further.
    assert body["streak_days"] == 3


def test_week_boundaries_follow_the_local_calendar_not_utc(db_client: TestClient) -> None:
    now = datetime(2026, 11, 30, 2, 0, tzinfo=UTC)  # Monday in UTC
    onboard(db_client, now)
    add_day(
        db_client,
        date(2026, 11, 29),  # Sunday in UTC, still Sunday at UTC-5
        [("Sunday walk", 480, 490, BlockStatus.DONE, "Walking in nature")],
    )

    local = progress(db_client, offset=-300)
    utc = progress(db_client, offset=0)

    assert local["today"] == "2026-11-29"
    assert local["week_start"] == "2026-11-23"
    assert local["active_minutes"] == 10

    assert utc["today"] == "2026-11-30"
    assert utc["week_start"] == "2026-11-30"
    assert utc["active_minutes"] == 0
    assert utc["pacing_rate"] == 0
