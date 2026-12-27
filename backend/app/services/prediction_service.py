"""Over prediction submission, locking, auto-scoring, and leaderboard service."""

from datetime import datetime, timezone

from sqlalchemy import and_, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.models.ball import Ball
from app.models.innings import Innings
from app.models.match import Match
from app.models.prediction import Prediction
from app.models.prediction_score import PredictionScore
from app.models.user import User
from app.schemas.prediction import (
    LeaderboardEntry,
    LeaderboardResponse,
    PredictionCreateRequest,
    PredictionResponse,
)
from app.services.scoring_service import is_legal_extra_type

PREDICTION_TYPE_OVER_RUNS = "over_runs"
BUCKET_ORDER = ("0-5", "6-10", "11+")
BUCKET_INDEX = {bucket: idx for idx, bucket in enumerate(BUCKET_ORDER)}


def make_over_target_ref(innings_number: int, over: int) -> str:
    """Canonical unique target key for (innings, 1-indexed over)."""
    return f"inn:{innings_number}:over:{over}"


def parse_over_target_ref(target_ref: str) -> tuple[int, int]:
    """Parse 'inn:{i}:over:{o}' back to (innings_number, over)."""
    parts = target_ref.split(":")
    if len(parts) != 4 or parts[0] != "inn" or parts[2] != "over":
        raise ValueError(f"Invalid over target_ref: {target_ref}")
    return int(parts[1]), int(parts[3])


def runs_to_bucket(runs: int) -> str:
    """Map actual over runs (including extras) to its scoring bucket."""
    if runs <= 5:
        return "0-5"
    if runs <= 10:
        return "6-10"
    return "11+"


def calculate_bucket_points(predicted_bucket: str, actual_bucket: str) -> int:
    """Award 10 for exact bucket, 3 for adjacent bucket, 0 otherwise."""
    distance = abs(BUCKET_INDEX[predicted_bucket] - BUCKET_INDEX[actual_bucket])
    if distance == 0:
        return 10
    if distance == 1:
        return 3
    return 0


def _to_prediction_response(pred: Prediction) -> PredictionResponse:
    innings_num, over_num = parse_over_target_ref(pred.target_ref)
    return PredictionResponse(
        id=pred.id,
        match_id=pred.match_id,
        user_id=pred.user_id,
        innings=innings_num,
        over=over_num,
        bucket=pred.predicted_value,  # type: ignore[arg-type]
        is_resolved=pred.is_resolved,
        is_correct=pred.is_correct,
        points_awarded=pred.points_awarded,
        created_at=pred.created_at,
        resolved_at=pred.resolved_at,
    )


def _is_over_started(db: Session, match_id: str, innings: Innings | None, zero_based_over: int) -> bool:
    """Check if the first delivery of the target over has already been bowled."""
    if innings is None:
        return False
    if innings.is_completed:
        return True
    first_ball = db.scalar(
        select(Ball.id)
        .where(
            Ball.match_id == match_id,
            Ball.innings_id == innings.id,
            Ball.over_number == zero_based_over,
        )
        .limit(1)
    )
    return first_ball is not None


def submit_over_prediction(
    db: Session,
    match_id: str,
    user: User,
    payload: PredictionCreateRequest,
) -> PredictionResponse:
    """Validate, lock-check, and persist a fan's over runs prediction."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppError(f"Match '{match_id}' not found", status_code=404)

    if payload.over > match.total_overs:
        raise AppError(
            f"Over must be between 1 and {match.total_overs} for this match",
            status_code=422,
        )

    innings = db.scalar(
        select(Innings).where(
            Innings.match_id == match_id,
            Innings.innings_number == payload.innings,
        )
    )

    # Lock check: reject if innings already completed or first ball of this over started.
    zero_based_over = payload.over - 1
    if _is_over_started(db, match_id, innings, zero_based_over):
        raise AppError(
            f"Predictions are locked: over {payload.over} of innings {payload.innings} has already begun or completed",
            status_code=409,
        )

    target_ref = make_over_target_ref(payload.innings, payload.over)
    existing = db.scalar(
        select(Prediction.id).where(
            Prediction.match_id == match_id,
            Prediction.user_id == user.id,
            Prediction.prediction_type == PREDICTION_TYPE_OVER_RUNS,
            Prediction.target_ref == target_ref,
        )
    )
    if existing is not None:
        raise AppError(
            f"You have already submitted a prediction for innings {payload.innings}, over {payload.over}",
            status_code=409,
        )

    prediction = Prediction(
        match_id=match_id,
        user_id=user.id,
        prediction_type=PREDICTION_TYPE_OVER_RUNS,
        target_ref=target_ref,
        predicted_value=payload.bucket,
        is_resolved=False,
        is_correct=None,
        points_awarded=0,
    )
    db.add(prediction)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            f"You have already submitted a prediction for innings {payload.innings}, over {payload.over}",
            status_code=409,
        )

    db.refresh(prediction)
    return _to_prediction_response(prediction)


def _get_or_create_score(db: Session, match_id: str, user_id: str) -> PredictionScore:
    score = db.scalar(
        select(PredictionScore).where(
            PredictionScore.match_id == match_id,
            PredictionScore.user_id == user_id,
        )
    )
    if score is not None:
        return score
    score = PredictionScore(
        match_id=match_id,
        user_id=user_id,
        total_points=0,
        total_predictions=0,
        correct_predictions=0,
        current_streak=0,
        best_streak=0,
    )
    db.add(score)
    db.flush()
    return score


def resolve_completed_over_predictions(
    db: Session,
    match_id: str,
    innings: Innings,
    commit: bool = False,
) -> int:
    """Score all unresolved predictions for completed overs in `innings`.

    Uses conditional UPDATE (`is_resolved = False`) to guarantee double-scoring
    cannot happen even under concurrent callers.
    Returns number of predictions scored in this call.
    """
    pending = db.scalars(
        select(Prediction).where(
            Prediction.match_id == match_id,
            Prediction.prediction_type == PREDICTION_TYPE_OVER_RUNS,
            Prediction.is_resolved.is_(False),
            Prediction.target_ref.like(f"inn:{innings.innings_number}:over:%"),
        )
    ).all()
    if not pending:
        return 0

    balls = db.scalars(
        select(Ball)
        .where(Ball.match_id == match_id, Ball.innings_id == innings.id)
        .order_by(Ball.sequence_number.asc())
    ).all()

    runs_by_over: dict[int, int] = {}
    legal_by_over: dict[int, int] = {}
    for ball in balls:
        over_idx = ball.over_number
        runs_by_over[over_idx] = runs_by_over.get(over_idx, 0) + ball.runs_off_bat + ball.extra_runs
        if ball.is_legal_delivery and is_legal_extra_type(ball.extra_type):
            legal_by_over[over_idx] = legal_by_over.get(over_idx, 0) + 1

    now = datetime.now(timezone.utc)
    scored_count = 0

    for pred in pending:
        _, one_based_over = parse_over_target_ref(pred.target_ref)
        over_idx = one_based_over - 1
        legal_count = legal_by_over.get(over_idx, 0)

        # Only score once the over has completed (6 legal deliveries) or innings ended.
        over_complete = legal_count >= 6 or (innings.is_completed and over_idx in runs_by_over)
        if not over_complete:
            continue

        actual_runs = runs_by_over.get(over_idx, 0)
        actual_bucket = runs_to_bucket(actual_runs)
        points = calculate_bucket_points(pred.predicted_value, actual_bucket)
        is_exact = points == 10

        # Atomic conditional update prevents double scoring.
        result = db.execute(
            update(Prediction)
            .where(
                and_(
                    Prediction.id == pred.id,
                    Prediction.is_resolved.is_(False),
                )
            )
            .values(
                is_resolved=True,
                is_correct=is_exact,
                points_awarded=points,
                resolved_at=now,
            )
        )
        if result.rowcount != 1:
            continue

        score = _get_or_create_score(db, match_id=match_id, user_id=pred.user_id)
        score.total_points += points
        score.total_predictions += 1
        if is_exact:
            score.correct_predictions += 1
            score.current_streak += 1
            if score.current_streak > score.best_streak:
                score.best_streak = score.current_streak
        else:
            score.current_streak = 0
        score.updated_at = now
        scored_count += 1

    if commit and scored_count > 0:
        db.commit()

    return scored_count


def get_match_leaderboard(db: Session, match_id: str) -> LeaderboardResponse:
    """Return match leaderboard ranked by total_points DESC, correct_predictions DESC."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppError(f"Match '{match_id}' not found", status_code=404)

    rows = db.execute(
        select(PredictionScore, User.name)
        .join(User, PredictionScore.user_id == User.id)
        .where(PredictionScore.match_id == match_id)
        .order_by(
            PredictionScore.total_points.desc(),
            PredictionScore.correct_predictions.desc(),
            PredictionScore.updated_at.asc(),
        )
    ).all()

    entries = [
        LeaderboardEntry(
            rank=rank,
            user_id=score.user_id,
            name=name,
            total_points=score.total_points,
            total_predictions=score.total_predictions,
            correct_predictions=score.correct_predictions,
            current_streak=score.current_streak,
            best_streak=score.best_streak,
        )
        for rank, (score, name) in enumerate(rows, start=1)
    ]
    return LeaderboardResponse(match_id=match_id, entries=entries)
