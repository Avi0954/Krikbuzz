"""Ball-by-ball event ORM model."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Ball(Base):
    __tablename__ = "balls"
    __table_args__ = (
        UniqueConstraint("match_id", "sequence_number", name="uq_balls_match_sequence"),
        Index("ix_balls_match_sequence", "match_id", "sequence_number"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    match_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    innings_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("innings.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sequence_number: Mapped[int] = mapped_column(Integer, nullable=False)
    over_number: Mapped[int] = mapped_column(Integer, nullable=False)
    ball_in_over: Mapped[int] = mapped_column(Integer, nullable=False)
    batter: Mapped[str] = mapped_column(String(120), nullable=False)
    bowler: Mapped[str] = mapped_column(String(120), nullable=False)
    runs_off_bat: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extra_runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extra_type: Mapped[str | None] = mapped_column(String(20), nullable=True)  # wide, noball, bye, legbye
    is_legal_delivery: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_wicket: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    wicket_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    dismissed_player: Mapped[str | None] = mapped_column(String(120), nullable=True)
    event_label: Mapped[str | None] = mapped_column(String(32), nullable=True)  # e.g. "0", "4", "6", "W", "WD"
    commentary: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )

    match = relationship("Match", back_populates="balls")
    innings = relationship("Innings", back_populates="balls")
    ai_commentary = relationship("AICommentary", back_populates="ball", uselist=False, cascade="all, delete-orphan")
