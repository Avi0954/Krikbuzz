"""Ask the Match AI endpoint."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.schemas.ai import AskMatchRequest, AskMatchResponse
from app.services.ask_match import (
    AskMatchUnavailableError,
    answer_match_question,
)

router = APIRouter(prefix="/matches", tags=["ai"])


@router.post(
    "/{match_id}/ask",
    response_model=AskMatchResponse,
    status_code=status.HTTP_200_OK,
)
async def ask_the_match(
    match_id: str,
    payload: AskMatchRequest,
    db: Session = Depends(get_db),
) -> AskMatchResponse:
    """Answer a question strictly using persisted match facts and Gemini validation."""
    if not settings.AI_ENABLED:
        return AskMatchResponse(answer="AI features are currently disabled.")
    try:
        answer = await answer_match_question(
            db, match_id=match_id, question=payload.question
        )
    except AskMatchUnavailableError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI question answering service is currently unavailable",
        )
    return AskMatchResponse(answer=answer)
