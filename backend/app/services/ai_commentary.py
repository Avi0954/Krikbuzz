"""Non-blocking asynchronous ball-by-ball AI commentary via Gemini API."""

import json
import logging

import httpx
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import SessionLocal
from app.models.ai_commentary import AICommentary
from app.ws.manager import ws_manager

logger = logging.getLogger(__name__)


async def _call_gemini_commentary(structured_ball: dict) -> str | None:
    """Generate one short commentary line strictly from structured ball fields."""
    api_key = settings.GEMINI_API_KEY.strip()
    if not api_key:
        logger.debug("AI commentary skipped: GEMINI_API_KEY not configured.")
        return None

    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent"
    )
    safe_facts = {
        "seq": structured_ball.get("seq"),
        "over": structured_ball.get("over_number"),
        "ball_in_over": structured_ball.get("ball_in_over"),
        "batter": structured_ball.get("batter"),
        "bowler": structured_ball.get("bowler"),
        "runs_off_bat": structured_ball.get("runs_off_bat"),
        "extra_runs": structured_ball.get("extra_runs"),
        "extra_type": structured_ball.get("extra_type"),
        "total_runs": structured_ball.get("total_runs"),
        "is_legal_delivery": structured_ball.get("is_legal_delivery"),
        "is_wicket": structured_ball.get("is_wicket"),
        "wicket_type": structured_ball.get("wicket_type"),
        "event_label": structured_ball.get("event_label"),
    }
    prompt = (
        "You are a concise cricket commentator. Write exactly ONE short, exciting commentary "
        "sentence (max 25 words) describing ONLY the delivery given in JSON below. "
        "Do NOT invent any match totals, player career stats, crowd reactions, or extra events "
        "not present in the JSON.\n\n"
        f"Delivery JSON: {json.dumps(safe_facts)}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 60},
    }

    try:
        async with httpx.AsyncClient(timeout=settings.GEMINI_TIMEOUT_SECONDS) as client:
            response = await client.post(
                endpoint,
                headers={
                    "x-goog-api-key": api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
            )
    except httpx.HTTPError as exc:
        logger.warning("AI commentary request failed: %s", type(exc).__name__)
        return None

    if response.status_code != 200:
        logger.warning("AI commentary Gemini returned HTTP %s", response.status_code)
        return None

    try:
        body = response.json()
        text = body["candidates"][0]["content"]["parts"][0]["text"].strip()
        # Keep strictly a single short line.
        single_line = " ".join(text.splitlines()).strip()
        return single_line[:280] if single_line else None
    except (KeyError, IndexError, TypeError, ValueError):
        logger.warning("AI commentary response could not be parsed.")
        return None


def _commentary_exists(db: Session, match_id: str, ball_seq: int) -> bool:
    existing = db.scalar(
        select(AICommentary.id).where(
            AICommentary.match_id == match_id,
            AICommentary.ball_sequence == ball_seq,
        )
    )
    return existing is not None


async def generate_and_broadcast_commentary(
    match_id: str,
    ball_id: str,
    ball_seq: int,
    structured_ball: dict,
    session_factory=SessionLocal,
) -> AICommentary | None:
    """Generate, persist (deduplicated by match_id + seq), and broadcast AI commentary.

    Safe to run as a fire-and-forget asyncio task: never raises to callers.
    """
    try:
        with session_factory() as db:
            if _commentary_exists(db, match_id, ball_seq):
                logger.debug("Skipping duplicate AI commentary for match=%s seq=%s", match_id, ball_seq)
                return None

        text = await _call_gemini_commentary(structured_ball)
        if not text:
            return None

        record = AICommentary(
            match_id=match_id,
            ball_id=ball_id,
            ball_sequence=ball_seq,
            commentary_text=text,
            model_name=settings.GEMINI_MODEL,
        )
        with session_factory() as db:
            db.add(record)
            try:
                db.commit()
            except IntegrityError:
                db.rollback()
                logger.debug(
                    "Duplicate AI commentary prevented by DB constraint match=%s seq=%s",
                    match_id,
                    ball_seq,
                )
                return None
            db.refresh(record)

        # Broadcast commentary separately with type='commentary' (never mixes with type='ball').
        await ws_manager.broadcast_event(
            match_id,
            {
                "type": "commentary",
                "matchId": match_id,
                "seq": ball_seq,
                "data": {
                    "id": record.id,
                    "match_id": match_id,
                    "ball_seq": ball_seq,
                    "text": record.commentary_text,
                    "model_name": record.model_name,
                    "created_at": record.created_at.isoformat(),
                },
            },
        )
        return record
    except Exception as exc:
        logger.warning("Unexpected error in AI commentary task: %s", type(exc).__name__)
        return None
