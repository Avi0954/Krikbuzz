"""Initial schema for Krikbuzz Live.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-27 18:15:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_index("ix_users_role", "users", ["role"], unique=False)

    op.create_table(
        "matches",
        sa.Column("id", sa.String(length=64), primary_key=True, nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("team_a", sa.String(length=100), nullable=False),
        sa.Column("team_b", sa.String(length=100), nullable=False),
        sa.Column("format", sa.String(length=20), nullable=False),
        sa.Column("total_overs", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("venue", sa.String(length=200), nullable=True),
        sa.Column("winner", sa.String(length=100), nullable=True),
        sa.Column("current_innings_number", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_matches_status", "matches", ["status"], unique=False)

    op.create_table(
        "innings",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("match_id", sa.String(length=64), sa.ForeignKey("matches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("innings_number", sa.Integer(), nullable=False),
        sa.Column("batting_team", sa.String(length=100), nullable=False),
        sa.Column("bowling_team", sa.String(length=100), nullable=False),
        sa.Column("total_runs", sa.Integer(), nullable=False),
        sa.Column("wickets", sa.Integer(), nullable=False),
        sa.Column("legal_balls", sa.Integer(), nullable=False),
        sa.Column("extras", sa.Integer(), nullable=False),
        sa.Column("target_runs", sa.Integer(), nullable=True),
        sa.Column("is_completed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("match_id", "innings_number", name="uq_innings_match_number"),
    )
    op.create_index("ix_innings_match_id", "innings", ["match_id"], unique=False)

    op.create_table(
        "balls",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("match_id", sa.String(length=64), sa.ForeignKey("matches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("innings_id", sa.String(length=36), sa.ForeignKey("innings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sequence_number", sa.Integer(), nullable=False),
        sa.Column("over_number", sa.Integer(), nullable=False),
        sa.Column("ball_in_over", sa.Integer(), nullable=False),
        sa.Column("batter", sa.String(length=120), nullable=False),
        sa.Column("bowler", sa.String(length=120), nullable=False),
        sa.Column("runs_off_bat", sa.Integer(), nullable=False),
        sa.Column("extra_runs", sa.Integer(), nullable=False),
        sa.Column("total_runs", sa.Integer(), nullable=False),
        sa.Column("extra_type", sa.String(length=20), nullable=True),
        sa.Column("is_legal_delivery", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_wicket", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("wicket_type", sa.String(length=40), nullable=True),
        sa.Column("dismissed_player", sa.String(length=120), nullable=True),
        sa.Column("event_label", sa.String(length=32), nullable=True),
        sa.Column("commentary", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("match_id", "sequence_number", name="uq_balls_match_sequence"),
    )
    op.create_index("ix_balls_match_id", "balls", ["match_id"], unique=False)
    op.create_index("ix_balls_innings_id", "balls", ["innings_id"], unique=False)
    op.create_index("ix_balls_match_sequence", "balls", ["match_id", "sequence_number"], unique=False)

    op.create_table(
        "predictions",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("match_id", sa.String(length=64), sa.ForeignKey("matches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("prediction_type", sa.String(length=40), nullable=False),
        sa.Column("target_ref", sa.String(length=64), nullable=False),
        sa.Column("predicted_value", sa.String(length=100), nullable=False),
        sa.Column("is_resolved", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_correct", sa.Boolean(), nullable=True),
        sa.Column("points_awarded", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("match_id", "user_id", "prediction_type", "target_ref", name="uq_prediction_user_target"),
    )
    op.create_index("ix_predictions_match_id", "predictions", ["match_id"], unique=False)
    op.create_index("ix_predictions_user_id", "predictions", ["user_id"], unique=False)
    op.create_index("ix_predictions_is_resolved", "predictions", ["is_resolved"], unique=False)

    op.create_table(
        "prediction_scores",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("match_id", sa.String(length=64), sa.ForeignKey("matches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("total_points", sa.Integer(), nullable=False),
        sa.Column("total_predictions", sa.Integer(), nullable=False),
        sa.Column("correct_predictions", sa.Integer(), nullable=False),
        sa.Column("current_streak", sa.Integer(), nullable=False),
        sa.Column("best_streak", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("match_id", "user_id", name="uq_prediction_score_match_user"),
    )
    op.create_index("ix_prediction_scores_match_id", "prediction_scores", ["match_id"], unique=False)
    op.create_index("ix_prediction_scores_user_id", "prediction_scores", ["user_id"], unique=False)
    op.create_index("ix_prediction_scores_total_points", "prediction_scores", ["total_points"], unique=False)

    op.create_table(
        "chat_messages",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("match_id", sa.String(length=64), sa.ForeignKey("matches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("is_flagged", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("moderation_reason", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_chat_messages_match_id", "chat_messages", ["match_id"], unique=False)
    op.create_index("ix_chat_messages_user_id", "chat_messages", ["user_id"], unique=False)
    op.create_index("ix_chat_messages_match_created", "chat_messages", ["match_id", "created_at"], unique=False)

    op.create_table(
        "ai_commentary",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("match_id", sa.String(length=64), sa.ForeignKey("matches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ball_id", sa.String(length=36), sa.ForeignKey("balls.id", ondelete="CASCADE"), nullable=True, unique=True),
        sa.Column("ball_sequence", sa.Integer(), nullable=False),
        sa.Column("commentary_text", sa.Text(), nullable=False),
        sa.Column("model_name", sa.String(length=80), nullable=False),
        sa.Column("sentiment", sa.String(length=32), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("match_id", "ball_sequence", name="uq_ai_commentary_match_seq"),
    )
    op.create_index("ix_ai_commentary_match_id", "ai_commentary", ["match_id"], unique=False)
    op.create_index("ix_ai_commentary_ball_sequence", "ai_commentary", ["ball_sequence"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_ai_commentary_ball_sequence", table_name="ai_commentary")
    op.drop_index("ix_ai_commentary_match_id", table_name="ai_commentary")
    op.drop_table("ai_commentary")

    op.drop_index("ix_chat_messages_match_created", table_name="chat_messages")
    op.drop_index("ix_chat_messages_user_id", table_name="chat_messages")
    op.drop_index("ix_chat_messages_match_id", table_name="chat_messages")
    op.drop_table("chat_messages")

    op.drop_index("ix_prediction_scores_total_points", table_name="prediction_scores")
    op.drop_index("ix_prediction_scores_user_id", table_name="prediction_scores")
    op.drop_index("ix_prediction_scores_match_id", table_name="prediction_scores")
    op.drop_table("prediction_scores")

    op.drop_index("ix_predictions_is_resolved", table_name="predictions")
    op.drop_index("ix_predictions_user_id", table_name="predictions")
    op.drop_index("ix_predictions_match_id", table_name="predictions")
    op.drop_table("predictions")

    op.drop_index("ix_balls_match_sequence", table_name="balls")
    op.drop_index("ix_balls_innings_id", table_name="balls")
    op.drop_index("ix_balls_match_id", table_name="balls")
    op.drop_table("balls")

    op.drop_index("ix_innings_match_id", table_name="innings")
    op.drop_table("innings")

    op.drop_index("ix_matches_status", table_name="matches")
    op.drop_table("matches")

    op.drop_index("ix_users_role", table_name="users")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
