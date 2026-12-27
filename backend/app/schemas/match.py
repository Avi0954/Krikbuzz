"""Pydantic schemas for matches, derived scorecards, and ball-by-ball events."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class InningsScorecard(BaseModel):
    """Scorecard summary strictly derived from persisted Ball rows."""

    innings_id: str
    innings_number: int
    batting_team: str
    bowling_team: str
    total_runs: int
    wickets: int
    legal_balls: int
    overs: str
    extras: int
    run_rate: float
    target_runs: int | None = None
    is_completed: bool


class MatchSummary(BaseModel):
    """Match metadata paired with derived live scoreboard state."""

    id: str
    title: str
    team_a: str
    team_b: str
    format: str
    total_overs: int
    status: str
    venue: str | None = None
    winner: str | None = None
    current_innings_number: int
    latest_seq: int
    scorecard: InningsScorecard | None = None
    innings: list[InningsScorecard] = []


class BallOut(BaseModel):
    """Single delivery event returned by GET /api/matches/{id}/balls."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    match_id: str
    innings_id: str
    innings_number: int
    seq: int
    over_number: int
    ball_in_over: int
    batter: str
    bowler: str
    runs_off_bat: int
    extra_runs: int
    total_runs: int
    extra_type: str | None = None
    is_legal_delivery: bool
    is_wicket: bool
    wicket_type: str | None = None
    dismissed_player: str | None = None
    event_label: str | None = None
    commentary: str | None = None
    created_at: datetime


class BallsListResponse(BaseModel):
    """Envelope for GET /api/matches/{id}/balls?since={seq}."""

    match_id: str
    since: int
    latest_seq: int
    count: int
    balls: list[BallOut]
