"""Tests for over prediction locking, scoring, duplicate prevention, and leaderboard ranking."""

import random

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.models import Ball, Innings, Prediction
from app.services.match_simulator import ensure_demo_match, generate_next_ball
from app.services.prediction_service import (
    calculate_bucket_points,
    resolve_completed_over_predictions,
    runs_to_bucket,
)


@pytest.fixture()
def env_setup():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with SessionLocal() as db:
        ensure_demo_match(db, match_id="demo", total_overs=20)

    app = create_app()

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, SessionLocal
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _signup_fan(client: TestClient, name: str, email: str) -> str:
    resp = client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": "StrongPassword123!"},
    )
    assert resp.status_code == 201
    return resp.json()["token"]


def test_bucket_mapping_and_points():
    assert runs_to_bucket(0) == "0-5"
    assert runs_to_bucket(5) == "0-5"
    assert runs_to_bucket(6) == "6-10"
    assert runs_to_bucket(10) == "6-10"
    assert runs_to_bucket(11) == "11+"

    assert calculate_bucket_points("6-10", "6-10") == 10
    assert calculate_bucket_points("0-5", "6-10") == 3
    assert calculate_bucket_points("11+", "6-10") == 3
    assert calculate_bucket_points("0-5", "11+") == 0
    assert calculate_bucket_points("11+", "0-5") == 0


def test_prediction_auth_duplicate_and_invalid_bucket(env_setup):
    client, _ = env_setup
    # Auth required
    unauth = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "6-10"},
    )
    assert unauth.status_code == 401

    token = _signup_fan(client, "Alice", "alice@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # Invalid bucket rejected
    bad_bucket = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "20+"},
        headers=headers,
    )
    assert bad_bucket.status_code == 422

    # Valid submission
    ok = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "6-10"},
        headers=headers,
    )
    assert ok.status_code == 201
    data = ok.json()
    assert data["innings"] == 1
    assert data["over"] == 1
    assert data["bucket"] == "6-10"
    assert data["is_resolved"] is False
    assert data["points_awarded"] == 0

    # Duplicate submission blocked
    dup = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "11+"},
        headers=headers,
    )
    assert dup.status_code == 409


def test_locking_extras_scoring_no_double_score_and_leaderboard(env_setup):
    client, session_factory = env_setup

    alice_token = _signup_fan(client, "Alice", "alice@example.com")
    bob_token = _signup_fan(client, "Bob", "bob@example.com")
    carol_token = _signup_fan(client, "Carol", "carol@example.com")

    # All 3 fans submit before over 1 starts.
    assert client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "6-10"},
        headers={"Authorization": f"Bearer {alice_token}"},
    ).status_code == 201
    assert client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "0-5"},
        headers={"Authorization": f"Bearer {bob_token}"},
    ).status_code == 201
    assert client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "11+"},
        headers={"Authorization": f"Bearer {carol_token}"},
    ).status_code == 201

    # Bowl 1 legal dot ball (total 0) + 1 wide (+1 extra) => over 1 has STARTED.
    with session_factory() as db:
        innings = db.scalar(select(Innings).where(Innings.match_id == "demo", Innings.innings_number == 1))
        db.add_all([
            Ball(match_id="demo", innings_id=innings.id, sequence_number=1, over_number=0, ball_in_over=1, batter="A", bowler="B", runs_off_bat=0, extra_runs=0, total_runs=0, is_legal_delivery=True),
            Ball(match_id="demo", innings_id=innings.id, sequence_number=2, over_number=0, ball_in_over=1, batter="A", bowler="B", runs_off_bat=0, extra_runs=1, total_runs=1, extra_type="wide", is_legal_delivery=False),
        ])
        db.commit()

        # Over is NOT complete yet -> must NOT score yet.
        assert resolve_completed_over_predictions(db, "demo", innings, commit=True) == 0

    # Late submission for over 1 must be rejected.
    late_token = _signup_fan(client, "Late", "late@example.com")
    late = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "0-5"},
        headers={"Authorization": f"Bearer {late_token}"},
    )
    assert late.status_code == 409

    # Complete over 1: add 5 more legal balls (total bat runs = 4, plus 1 wide extra = 5 total runs -> bucket "0-5").
    with session_factory() as db:
        innings = db.scalar(select(Innings).where(Innings.match_id == "demo", Innings.innings_number == 1))
        db.add_all([
            Ball(match_id="demo", innings_id=innings.id, sequence_number=3, over_number=0, ball_in_over=2, batter="A", bowler="B", runs_off_bat=1, extra_runs=0, total_runs=1, is_legal_delivery=True),
            Ball(match_id="demo", innings_id=innings.id, sequence_number=4, over_number=0, ball_in_over=3, batter="A", bowler="B", runs_off_bat=1, extra_runs=0, total_runs=1, is_legal_delivery=True),
            Ball(match_id="demo", innings_id=innings.id, sequence_number=5, over_number=0, ball_in_over=4, batter="A", bowler="B", runs_off_bat=2, extra_runs=0, total_runs=2, is_legal_delivery=True),
            Ball(match_id="demo", innings_id=innings.id, sequence_number=6, over_number=0, ball_in_over=5, batter="A", bowler="B", runs_off_bat=0, extra_runs=0, total_runs=0, is_legal_delivery=True),
            Ball(match_id="demo", innings_id=innings.id, sequence_number=7, over_number=0, ball_in_over=6, batter="A", bowler="B", runs_off_bat=0, extra_runs=0, total_runs=0, is_legal_delivery=True),
        ])
        db.commit()

        # First scoring pass resolves all 3 predictions.
        assert resolve_completed_over_predictions(db, "demo", innings, commit=True) == 3
        # Second scoring pass must NOT double-score.
        assert resolve_completed_over_predictions(db, "demo", innings, commit=True) == 0

    lb_resp = client.get("/api/matches/demo/leaderboard")
    assert lb_resp.status_code == 200
    entries = lb_resp.json()["entries"]
    assert len(entries) == 3
    # Bob predicted "0-5" (exact: 10), Alice predicted "6-10" (adjacent: 3), Carol predicted "11+" (0).
    assert entries[0]["name"] == "Bob"
    assert entries[0]["rank"] == 1
    assert entries[0]["total_points"] == 10
    assert entries[0]["correct_predictions"] == 1
    assert entries[1]["name"] == "Alice"
    assert entries[1]["rank"] == 2
    assert entries[1]["total_points"] == 3
    assert entries[2]["name"] == "Carol"
    assert entries[2]["rank"] == 3
    assert entries[2]["total_points"] == 0


def test_simulator_auto_scores_completed_over_predictions(env_setup):
    client, session_factory = env_setup
    token = _signup_fan(client, "SimFan", "simfan@example.com")
    assert client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "6-10"},
        headers={"Authorization": f"Bearer {token}"},
    ).status_code == 201

    rng = random.Random(12)
    with session_factory() as db:
        # Bowl deliveries until over 1 has 6 legal deliveries.
        for _ in range(15):
            generate_next_ball(db, match_id="demo", rng=rng)
            pred = db.scalar(select(Prediction).where(Prediction.match_id == "demo"))
            if pred and pred.is_resolved:
                break

        pred = db.scalar(select(Prediction).where(Prediction.match_id == "demo"))
        assert pred is not None
        assert pred.is_resolved is True
        assert pred.points_awarded in (0, 3, 10)

    lb = client.get("/api/matches/demo/leaderboard").json()["entries"]
    assert len(lb) == 1
    assert lb[0]["name"] == "SimFan"
    assert lb[0]["total_predictions"] == 1
