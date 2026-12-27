"""ORM models package.

Import all SQLAlchemy models here so Alembic autogenerate detects them.
"""

from app.models.ai_commentary import AICommentary
from app.models.ball import Ball
from app.models.chat_message import ChatMessage
from app.models.innings import Innings
from app.models.match import Match, MatchStatus
from app.models.prediction import Prediction
from app.models.prediction_score import PredictionScore
from app.models.user import User, UserRole

__all__ = [
    "AICommentary",
    "Ball",
    "ChatMessage",
    "Innings",
    "Match",
    "MatchStatus",
    "Prediction",
    "PredictionScore",
    "User",
    "UserRole",
]
