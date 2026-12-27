"""Unit and API tests for cricket scoring rules and continuous match simulator."""

import asyncio
import random

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.models import Ball, Innings, Match
from app.services.match_simulator import (
    MatchSimulatorManager,
    ensure_demo_match,
    generate_next_ball,
)
from app.services.scoring_service import (
    build_innings_scorecard,
    calculate_run_rate,
    compute_innings_totals,
    format_overs,
)


@pytest.fixture()
def db_factory():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    try:
        yield SessionLocal
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def test_format_overs_and_run_rate():
    assert format_overs(0) == "0.0"
    assert format_overs(1) == "0.1"
    assert format_overs(5) == "0.5"
    assert format_overs(6) == "1.0"
    assert format_overs(14) == "2.2"

    assert calculate_run_rate(10, 0) == 0.0
    assert calculate_run_rate(12, 6) == 12.0
    assert calculate_run_rate(15, 12) == 7.5


def test_wides_noballs_and_extras_scoring_rules(db_factory):
    with db_factory() as db:
        match = Match(
            id="scoring-test",
            title="Scoring Test",
            team_a="India",
            team_b="Australia",
            format="T20",
            total_overs=20,
            status="live",
        )
        db.add(match)
        db.flush()
        innings = Innings(
            match_id=match.id,
            innings_number=1,
            batting_team="India",
            bowling_team="Australia",
        )
        db.add(innings)
        db.flush()

        deliveries = [
            # 1 legal dot
            Ball(match_id=match.id, innings_id=innings.id, sequence_number=1, over_number=0, ball_in_over=1, batter="A", bowler="B", runs_off_bat=0, extra_runs=0, total_runs=0, is_legal_delivery=True),
            # 1 wide (NOT legal, +1 extra)
            Ball(match_id=match.id, innings_id=innings.id, sequence_number=2, over_number=0, ball_in_over=1, batter="A", bowler="B", runs_off_bat=0, extra_runs=1, total_runs=1, extra_type="wide", is_legal_delivery=False),
            # 1 no-ball with 4 off the bat (NOT legal, +1 extra, +4 bat = +5 total)
            Ball(match_id=match.id, innings_id=innings.id, sequence_number=3, over_number=0, ball_in_over=1, batter="A", bowler="B", runs_off_bat=4, extra_runs=1, total_runs=5, extra_type="noball", is_legal_delivery=False),
            # 1 legal six
            Ball(match_id=match.id, innings_id=innings.id, sequence_number=4, over_number=0, ball_in_over=2, batter="A", bowler="B", runs_off_bat=6, extra_runs=0, total_runs=6, is_legal_delivery=True),
            # 1 legal wicket
            Ball(match_id=match.id, innings_id=innings.id, sequence_number=5, over_number=0, ball_in_over=3, batter="A", bowler="B", runs_off_bat=0, extra_runs=0, total_runs=0, is_legal_delivery=True, is_wicket=True, wicket_type="bowled"),
        ]
        db.add_all(deliveries)
        db.commit()

        totals = compute_innings_totals(deliveries)
        assert totals["total_runs"] == 12
        assert totals["extras"] == 2
        assert totals["wickets"] == 1
        assert totals["legal_balls"] == 3
        assert totals["overs"] == "0.3"
        assert totals["run_rate"] == 24.0

        # Tamper cached Innings columns and prove scorecard still derives from balls.
        innings.total_runs = 999
        innings.wickets = 9
        db.commit()

        scorecard = build_innings_scorecard(db, innings)
        assert scorecard.total_runs == 12
        assert scorecard.extras == 2
        assert scorecard.wickets == 1
        assert scorecard.legal_balls == 3
        assert scorecard.overs == "0.3"


def test_simulator_creates_demo_generates_events_and_never_resets_seq(db_factory):
    rng = random.Random(42)
    with db_factory() as db:
        match, _ = ensure_demo_match(db, match_id="demo", total_overs=1)
        assert match.id == "demo"
        assert match.status == "live"

        # Generate enough balls to cross multiple innings transitions.
        balls = [generate_next_ball(db, match_id="demo", rng=rng, total_overs=1) for _ in range(40)]
        seqs = [b.sequence_number for b in balls]
        assert seqs == list(range(1, 41))

        innings_count = len(
            db.scalars(select(Innings).where(Innings.match_id == "demo")).all()
        )
        assert innings_count >= 2

        labels = {b.event_label for b in balls}
        assert "0" in labels
        assert "1" in labels

    # Simulate backend restart with a fresh session: state and seq continue seamlessly.
    with db_factory() as new_db:
        next_ball = generate_next_ball(new_db, match_id="demo", rng=rng, total_overs=1)
        assert next_ball.sequence_number == 41


def test_simulator_prevents_duplicate_instances(monkeypatch):
    manager = MatchSimulatorManager()
    monkeypatch.setattr(settings, "SIMULATOR_INTERVAL_SECONDS", 60.0)
    monkeypatch.setattr(manager, "_tick_once", lambda: None)

    async def _run():
        started_first = await manager.start()
        started_second = await manager.start()
        assert started_first is True
        assert started_second is False
        assert manager.is_running is True
        await manager.stop()
        assert manager.is_running is False

    asyncio.run(_run())


def test_matches_and_balls_since_endpoints(db_factory):
    rng = random.Random(7)
    with db_factory() as db:
        for _ in range(5):
            generate_next_ball(db, match_id="demo", rng=rng)

    app = create_app()

    def override_get_db():
        db = db_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        matches_resp = client.get("/api/matches")
        assert matches_resp.status_code == 200
        matches = matches_resp.json()
        assert len(matches) == 1
        assert matches[0]["id"] == "demo"
        assert matches[0]["latest_seq"] == 5
        assert matches[0]["scorecard"] is not None

        all_balls_resp = client.get("/api/matches/demo/balls?since=0")
        assert all_balls_resp.status_code == 200
        all_balls = all_balls_resp.json()
        assert all_balls["count"] == 5
        assert [b["seq"] for b in all_balls["balls"]] == [1, 2, 3, 4, 5]

        replay_resp = client.get("/api/matches/demo/balls?since=2")
        assert replay_resp.status_code == 200
        replay = replay_resp.json()
        assert replay["since"] == 2
        assert replay["latest_seq"] == 5
        assert replay["count"] == 3
        assert [b["seq"] for b in replay["balls"]] == [3, 4, 5]

        missing_resp = client.get("/api/matches/unknown/balls?since=0")
        assert missing_resp.status_code == 404
