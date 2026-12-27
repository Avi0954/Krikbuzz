"""Pydantic schemas for over predictions and match leaderboards."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

RunBucket = Literal["0-5", "6-10", "11+"]


class PredictionCreateRequest(BaseModel):
    """Request payload for POST /api/matches/{id}/predictions."""

    innings: int = Field(..., ge=1, description="1-indexed innings number")
    over: int = Field(..., ge=1, description="1-indexed over number (e.g. 1..20)")
    bucket: RunBucket


class PredictionResponse(BaseModel):
    """Response payload for a created or resolved over prediction."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    match_id: str
    user_id: str
    innings: int
    over: int
    bucket: RunBucket
    is_resolved: bool
    is_correct: bool | None = None
    points_awarded: int
    created_at: datetime
    resolved_at: datetime | None = None


class LeaderboardEntry(BaseModel):
    """Single ranked fan entry on GET /api/matches/{id}/leaderboard."""

    rank: int
    user_id: str
    name: str
    total_points: int
    total_predictions: int
    correct_predictions: int
    current_streak: int
    best_streak: int


class LeaderboardResponse(BaseModel):
    """Response payload for GET /api/matches/{id}/leaderboard."""

    match_id: str
    entries: list[LeaderboardEntry]
