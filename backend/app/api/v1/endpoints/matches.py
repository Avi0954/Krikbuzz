"""Match and ball-by-ball replay endpoints."""

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.config import settings
from app.db.session import get_db
from app.models.innings import Innings
from app.models.match import Match
from app.models.user import User
from app.schemas.match import BallOut, BallsListResponse, MatchSummary
from app.services.ai_commentary import generate_and_broadcast_commentary
from app.services.match_simulator import generate_next_ball, simulator_manager
from app.services.scoring_service import (
    get_balls_since,
    get_latest_sequence_number,
    list_matches_with_scorecards,
)
from app.ws.manager import serialize_ball_event, ws_manager

router = APIRouter(prefix="/matches", tags=["matches"])


@router.get("", response_model=list[MatchSummary])
def list_matches(db: Session = Depends(get_db)) -> list[MatchSummary]:
    """Return all matches with scorecards derived strictly from stored deliveries."""
    return list_matches_with_scorecards(db)


@router.get("/{match_id}/balls", response_model=BallsListResponse)
def list_match_balls(
    match_id: str,
    since: int = Query(default=0, ge=0, description="Return all deliveries with seq > since"),
    db: Session = Depends(get_db),
) -> BallsListResponse:
    """Return all balls after `since` in strictly ascending sequence order."""
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Match '{match_id}' not found",
        )

    balls = get_balls_since(db, match_id=match_id, since=since)
    latest_seq = get_latest_sequence_number(db, match_id=match_id)
    return BallsListResponse(
        match_id=match_id,
        since=since,
        latest_seq=latest_seq,
        count=len(balls),
        balls=balls,
    )


class SimulatorStatusResponse(BaseModel):
    match_id: str
    is_running: bool
    interval_seconds: float
    latest_seq: int
    match_status: str


@router.get("/{match_id}/simulator", response_model=SimulatorStatusResponse)
def get_simulator_status(
    match_id: str,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SimulatorStatusResponse:
    """Return current simulator health and latest sequence (admin only)."""
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Match '{match_id}' not found",
        )
    return SimulatorStatusResponse(
        match_id=match_id,
        is_running=simulator_manager.is_running,
        interval_seconds=settings.SIMULATOR_INTERVAL_SECONDS,
        latest_seq=get_latest_sequence_number(db, match_id=match_id),
        match_status=match.status,
    )


@router.post("/{match_id}/simulate", response_model=BallOut, status_code=status.HTTP_201_CREATED)
async def simulate_single_ball(
    match_id: str,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> BallOut:
    """Commit and broadcast a single simulated delivery (admin only)."""
    ball = generate_next_ball(db, match_id=match_id)
    innings = db.get(Innings, ball.innings_id)
    ball_out = BallOut(
        id=ball.id,
        match_id=ball.match_id,
        innings_id=ball.innings_id,
        innings_number=innings.innings_number if innings else 1,
        seq=ball.sequence_number,
        over_number=ball.over_number,
        ball_in_over=ball.ball_in_over,
        batter=ball.batter,
        bowler=ball.bowler,
        runs_off_bat=ball.runs_off_bat,
        extra_runs=ball.extra_runs,
        total_runs=ball.total_runs,
        extra_type=ball.extra_type,
        is_legal_delivery=ball.is_legal_delivery,
        is_wicket=ball.is_wicket,
        wicket_type=ball.wicket_type,
        dismissed_player=ball.dismissed_player,
        event_label=ball.event_label,
        commentary=ball.commentary,
        created_at=ball.created_at,
    )

    event = serialize_ball_event(ball_out)
    # Broadcast strictly after DB commit inside generate_next_ball.
    await ws_manager.broadcast_event(match_id, event)
    # Non-blocking AI commentary task (only when AI_ENABLED=true).
    if settings.AI_ENABLED:
        asyncio.create_task(
            generate_and_broadcast_commentary(
                match_id=match_id,
                ball_id=ball_out.id,
                ball_seq=ball_out.seq,
                structured_ball=event["data"],
            ),
            name=f"ai-commentary-{ball_out.seq}",
        )
    return ball_out
