"""Pydantic schemas for Ask the Match and AI commentary."""

from pydantic import BaseModel, Field, field_validator


class AskMatchRequest(BaseModel):
    """Request payload for POST /api/matches/{id}/ask."""

    question: str = Field(..., min_length=1, max_length=300)

    @field_validator("question")
    @classmethod
    def clean_question(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Question cannot be empty")
        return cleaned


class AskMatchResponse(BaseModel):
    """Response payload for POST /api/matches/{id}/ask."""

    answer: str
