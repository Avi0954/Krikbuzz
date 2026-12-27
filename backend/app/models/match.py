"""Match ORM model."""

import enum
from datetime import datetime, timezone

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class MatchStatus(str, enum.Enum):
    SCHEDULED = "scheduled"
    LIVE = "live"
    PAUSED = "paused"
    COMPLETED = "completed"


class Match(Base):
    __tablename__ = "matches"

    # String ID allows human-readable identifiers such as "demo".
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    team_a: Mapped[str] = mapped_column(String(100), nullable=False)
    team_b: Mapped[str] = mapped_column(String(100), nullable=False)
    format: Mapped[str] = mapped_column(String(20), nullable=False, default="T20")
    total_overs: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=MatchStatus.SCHEDULED.value, index=True
    )
    venue: Mapped[str | None] = mapped_column(String(200), nullable=True)
    winner: Mapped[str | None] = mapped_column(String(100), nullable=True)
    current_innings_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    innings = relationship("Innings", back_populates="match", cascade="all, delete-orphan")
    balls = relationship("Ball", back_populates="match", cascade="all, delete-orphan")
    predictions = relationship("Prediction", back_populates="match", cascade="all, delete-orphan")
    prediction_scores = relationship("PredictionScore", back_populates="match", cascade="all, delete-orphan")
    chat_messages = relationship("ChatMessage", back_populates="match", cascade="all, delete-orphan")
    ai_commentaries = relationship("AICommentary", back_populates="match", cascade="all, delete-orphan")
