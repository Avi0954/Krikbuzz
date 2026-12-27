"""Realtime fan chat endpoint with rate limiting and Gemini moderation."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.db.session import get_db
from app.models.chat_message import ChatMessage
from app.models.match import Match
from app.models.user import User
from app.schemas.chat import ChatCreateRequest, ChatMessageResponse
from app.services.chat_moderation import (
    ModerationUnavailableError,
    chat_rate_limiter,
    moderate_chat_message,
)
from app.ws.manager import ws_manager

router = APIRouter(prefix="/matches", tags=["chat"])


@router.get(
    "/{match_id}/chat",
    response_model=list[ChatMessageResponse],
    status_code=status.HTTP_200_OK,
)
def get_chat_history(
    match_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[ChatMessageResponse]:
    """Return recent accepted chat messages in chronological order."""
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Match '{match_id}' not found",
        )

    rows = db.execute(
        select(ChatMessage, User.name)
        .join(User, ChatMessage.user_id == User.id)
        .where(
            ChatMessage.match_id == match_id,
            ChatMessage.is_hidden.is_(False),
        )
        .order_by(ChatMessage.created_at.desc())
        .limit(limit)
    ).all()

    return [
        ChatMessageResponse(
            id=msg.id,
            match_id=msg.match_id,
            user_id=msg.user_id,
            user_name=user_name,
            text=msg.content,
            created_at=msg.created_at,
        )
        for msg, user_name in reversed(rows)
    ]


@router.post(
    "/{match_id}/chat",
    response_model=ChatMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def post_chat_message(
    match_id: str,
    payload: ChatCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChatMessageResponse:
    """Validate, rate-limit, moderate (Gemini), persist, and broadcast a fan chat message."""
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Match '{match_id}' not found",
        )

    # Rate limit: 5 messages per user per 10 seconds.
    if not chat_rate_limiter.allow(current_user.id):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded: maximum 5 messages per 10 seconds",
        )

    # Gemini API moderation (skipped cleanly when AI_ENABLED=false).
    if settings.AI_ENABLED:
        try:
            decision = await moderate_chat_message(payload.text)
        except ModerationUnavailableError:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Chat moderation service is currently unavailable",
            )

        if not decision.allowed:
            reason = decision.reason or "Message violates community guidelines"
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Message blocked by moderation: {reason}",
            )

    # Persist accepted message before broadcasting.
    created_at = datetime.now(timezone.utc)
    msg = ChatMessage(
        match_id=match_id,
        user_id=current_user.id,
        content=payload.text,
        is_flagged=False,
        is_hidden=False,
        moderation_reason=None,
        created_at=created_at,
    )
    db.add(msg)
    db.commit()

    response = ChatMessageResponse(
        id=msg.id,
        match_id=match_id,
        user_id=current_user.id,
        user_name=current_user.name,
        text=payload.text,
        created_at=created_at,
    )

    # Broadcast with distinct type='chat' to separate from type='ball' events.
    await ws_manager.broadcast_event(
        match_id,
        {
            "type": "chat",
            "matchId": match_id,
            "data": response.model_dump(mode="json"),
        },
    )
    return response
