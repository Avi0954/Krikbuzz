"""Pure cricket scoring engine deriving all totals from persisted Ball records."""

from collections.abc import Iterable

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.ball import Ball
from app.models.innings import Innings
from app.models.match import Match
from app.schemas.match import BallOut, InningsScorecard, MatchSummary


def format_overs(legal_balls: int) -> str:
    """Format legal deliveries into standard cricket over notation (e.g. 14 -> '2.2')."""
    if legal_balls < 0:
        raise ValueError("legal_balls cannot be negative")
    return f"{legal_balls // 6}.{legal_balls % 6}"


def calculate_run_rate(total_runs: int, legal_balls: int) -> float:
    """Calculate run rate using legal deliveries only."""
    if legal_balls <= 0:
        return 0.0
    overs = legal_balls / 6.0
    return round(total_runs / overs, 2)


def is_legal_extra_type(extra_type: str | None) -> bool:
    """Wides and no-balls never count as legal deliveries."""
    if extra_type is None:
        return True
    return extra_type.lower() not in {"wide", "noball", "no_ball", "no-ball"}


def compute_innings_totals(balls: Iterable[Ball]) -> dict[str, int | float | str]:
    """Derive innings totals strictly from a sequence of Ball records.

    No cached or random values are used.
    """
    total_runs = 0
    wickets = 0
    legal_balls = 0
    extras = 0

    for ball in balls:
        ball_total = ball.runs_off_bat + ball.extra_runs
        total_runs += ball_total
        extras += ball.extra_runs
        if ball.is_wicket:
            wickets += 1
        # Enforce cricket rule even if caller inspects raw extra_type.
        if ball.is_legal_delivery and is_legal_extra_type(ball.extra_type):
            legal_balls += 1

    return {
        "total_runs": total_runs,
        "wickets": wickets,
        "legal_balls": legal_balls,
        "overs": format_overs(legal_balls),
        "extras": extras,
        "run_rate": calculate_run_rate(total_runs, legal_balls),
    }


def get_next_sequence_number(db: Session, match_id: str) -> int:
    """Return strictly increasing next sequence number for a match (never resets)."""
    max_seq = db.scalar(
        select(func.max(Ball.sequence_number)).where(Ball.match_id == match_id)
    )
    return int(max_seq or 0) + 1


def get_latest_sequence_number(db: Session, match_id: str) -> int:
    """Return highest persisted sequence number for a match, or 0 if none."""
    max_seq = db.scalar(
        select(func.max(Ball.sequence_number)).where(Ball.match_id == match_id)
    )
    return int(max_seq or 0)


def sync_innings_from_balls(db: Session, innings: Innings) -> dict[str, int | float | str]:
    """Recompute totals from persisted balls and update the Innings summary columns."""
    balls = db.scalars(
        select(Ball)
        .where(Ball.innings_id == innings.id)
        .order_by(Ball.sequence_number.asc())
    ).all()
    totals = compute_innings_totals(balls)
    innings.total_runs = int(totals["total_runs"])
    innings.wickets = int(totals["wickets"])
    innings.legal_balls = int(totals["legal_balls"])
    innings.extras = int(totals["extras"])
    return totals


def build_innings_scorecard(db: Session, innings: Innings) -> InningsScorecard:
    """Build an InningsScorecard strictly from persisted Ball records."""
    balls = db.scalars(
        select(Ball)
        .where(Ball.innings_id == innings.id)
        .order_by(Ball.sequence_number.asc())
    ).all()
    totals = compute_innings_totals(balls)
    return InningsScorecard(
        innings_id=innings.id,
        innings_number=innings.innings_number,
        batting_team=innings.batting_team,
        bowling_team=innings.bowling_team,
        total_runs=int(totals["total_runs"]),
        wickets=int(totals["wickets"]),
        legal_balls=int(totals["legal_balls"]),
        overs=str(totals["overs"]),
        extras=int(totals["extras"]),
        run_rate=float(totals["run_rate"]),
        target_runs=innings.target_runs,
        is_completed=innings.is_completed,
    )


def build_match_summary(db: Session, match: Match) -> MatchSummary:
    """Build MatchSummary with all innings scorecards derived from persisted balls."""
    innings_rows = db.scalars(
        select(Innings)
        .where(Innings.match_id == match.id)
        .order_by(Innings.innings_number.asc())
    ).all()
    scorecards = [build_innings_scorecard(db, inn) for inn in innings_rows]
    current_scorecard = next(
        (sc for sc in scorecards if sc.innings_number == match.current_innings_number),
        scorecards[-1] if scorecards else None,
    )
    latest_seq = get_latest_sequence_number(db, match.id)

    return MatchSummary(
        id=match.id,
        title=match.title,
        team_a=match.team_a,
        team_b=match.team_b,
        format=match.format,
        total_overs=match.total_overs,
        status=match.status,
        venue=match.venue,
        winner=match.winner,
        current_innings_number=match.current_innings_number,
        latest_seq=latest_seq,
        scorecard=current_scorecard,
        innings=scorecards,
    )


def list_matches_with_scorecards(db: Session) -> list[MatchSummary]:
    """Return all matches ordered by ID with derived live scorecards."""
    matches = db.scalars(select(Match).order_by(Match.created_at.asc())).all()
    return [build_match_summary(db, m) for m in matches]


def get_balls_since(db: Session, match_id: str, since: int = 0) -> list[BallOut]:
    """Return all balls for a match with sequence_number > since, ascending."""
    rows = db.execute(
        select(Ball, Innings.innings_number)
        .join(Innings, Ball.innings_id == Innings.id)
        .where(Ball.match_id == match_id, Ball.sequence_number > since)
        .order_by(Ball.sequence_number.asc())
    ).all()
    return [
        BallOut(
            id=ball.id,
            match_id=ball.match_id,
            innings_id=ball.innings_id,
            innings_number=innings_number,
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
        for ball, innings_number in rows
    ]
