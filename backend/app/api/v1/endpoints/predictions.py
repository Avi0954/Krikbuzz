"""Over prediction and leaderboard endpoints."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.prediction import (
    LeaderboardResponse,
    PredictionCreateRequest,
    PredictionResponse,
)
from app.services.prediction_service import (
    get_match_leaderboard,
    submit_over_prediction,
)

router = APIRouter(prefix="/matches", tags=["predictions"])


@router.post(
    "/{match_id}/predictions",
    response_model=PredictionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_over_prediction(
    match_id: str,
    payload: PredictionCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PredictionResponse:
    """Submit a fan prediction for an upcoming over's runs bucket."""
    return submit_over_prediction(db, match_id=match_id, user=current_user, payload=payload)


@router.get(
    "/{match_id}/leaderboard",
    response_model=LeaderboardResponse,
    status_code=status.HTTP_200_OK,
)
def match_leaderboard(
    match_id: str,
    db: Session = Depends(get_db),
) -> LeaderboardResponse:
    """Return match prediction leaderboard ordered by total points."""
    return get_match_leaderboard(db, match_id=match_id)
