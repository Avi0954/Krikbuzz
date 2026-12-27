"""Pydantic schemas for realtime fan chat."""

from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class ChatCreateRequest(BaseModel):
    """Request payload for POST /api/matches/{id}/chat."""

    text: str = Field(..., min_length=1, max_length=500)

    @field_validator("text")
    @classmethod
    def strip_and_require_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Chat message cannot be empty")
        return cleaned


class ChatMessageResponse(BaseModel):
    """Response payload for an accepted chat message."""

    id: str
    match_id: str
    user_id: str
    user_name: str
    text: str
    created_at: datetime
