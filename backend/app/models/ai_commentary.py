"""AICommentary ORM model."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class AICommentary(Base):
    __tablename__ = "ai_commentary"
    __table_args__ = (
        UniqueConstraint("match_id", "ball_sequence", name="uq_ai_commentary_match_seq"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    match_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    ball_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("balls.id", ondelete="CASCADE"), nullable=True, unique=True
    )
    ball_sequence: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    commentary_text: Mapped[str] = mapped_column(Text, nullable=False)
    model_name: Mapped[str] = mapped_column(String(80), nullable=False, default="gemini")
    sentiment: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )

    match = relationship("Match", back_populates="ai_commentaries")
    ball = relationship("Ball", back_populates="ai_commentary")
