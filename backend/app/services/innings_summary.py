"""G2: Non-blocking AI innings summary with 3 grounded highlights when an innings ends."""

import json
import logging

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import SessionLocal
from app.models.ball import Ball
from app.models.innings import Innings
from app.services.scoring_service import compute_innings_totals, is_legal_extra_type
from app.ws.manager import ws_manager

logger = logging.getLogger(__name__)


def _build_innings_snapshot(db: Session, innings: Innings) -> dict:
    balls = db.scalars(
        select(Ball)
        .where(Ball.innings_id == innings.id)
        .order_by(Ball.sequence_number.asc())
    ).all()
    totals = compute_innings_totals(balls)

    batters: dict[str, dict] = {}
    bowlers: dict[str, dict] = {}
    for b in balls:
        bt = batters.setdefault(b.batter, {"player": b.batter, "runs": 0, "balls": 0})
        bt["runs"] += b.runs_off_bat
        if b.is_legal_delivery and is_legal_extra_type(b.extra_type):
            bt["balls"] += 1

        bw = bowlers.setdefault(b.bowler, {"player": b.bowler, "wickets": 0, "runs": 0})
        bw["runs"] += b.runs_off_bat + b.extra_runs
        if b.is_wicket:
            bw["wickets"] += 1

    top_batter = max(batters.values(), key=lambda x: x["runs"], default=None)
    top_bowler = max(bowlers.values(), key=lambda x: x["wickets"], default=None)

    return {
        "innings_number": innings.innings_number,
        "batting_team": innings.batting_team,
        "bowling_team": innings.bowling_team,
        **totals,
        "top_batter": top_batter,
        "top_bowler": top_bowler if top_bowler and top_bowler["wickets"] > 0 else None,
        "boundaries": sum(1 for b in balls if b.runs_off_bat == 4),
        "sixes": sum(1 for b in balls if b.runs_off_bat == 6),
    }


def _fallback_highlights(snapshot: dict) -> list[str]:
    highlights = [
        f"{snapshot['batting_team']} finished on {snapshot['total_runs']}/{snapshot['wickets']} in {snapshot['overs']} overs (RR {snapshot['run_rate']})."
    ]
    if snapshot["top_batter"]:
        tb = snapshot["top_batter"]
        highlights.append(f"Top scorer: {tb['player']} with {tb['runs']} runs ({tb['balls']} balls).")
    else:
        highlights.append(f"Boundaries hit: {snapshot['boundaries']} fours and {snapshot['sixes']} sixes.")
    if snapshot["top_bowler"]:
        bw = snapshot["top_bowler"]
        highlights.append(f"Best bowler: {bw['player']} took {bw['wickets']} wickets for {bw['runs']} runs.")
    else:
        highlights.append(f"Extras conceded: {snapshot['extras']}.")
    return highlights[:3]


async def _call_gemini_highlights(snapshot: dict) -> list[str]:
    api_key = settings.GEMINI_API_KEY.strip()
    if not api_key:
        return _fallback_highlights(snapshot)

    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent"
    )
    prompt = (
        "Summarize this completed cricket innings with EXACTLY 3 short bullet highlights. "
        "Use ONLY facts and numbers from the JSON below. Do not invent any statistics.\n"
        'Return strictly valid JSON: {"highlights": ["...", "...", "..."]}\n\n'
        f"Innings JSON: {json.dumps(snapshot)}"
    )
    try:
        async with httpx.AsyncClient(timeout=settings.GEMINI_TIMEOUT_SECONDS) as client:
            resp = await client.post(
                endpoint,
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"temperature": 0.2, "maxOutputTokens": 160},
                },
            )
        if resp.status_code != 200:
            return _fallback_highlights(snapshot)
        text = resp.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
        start = text.find("{")
        end = text.rfind("}")
        if start == -1 or end == -1:
            return _fallback_highlights(snapshot)
        parsed = json.loads(text[start : end + 1])
        items = parsed.get("highlights")
        if isinstance(items, list) and len(items) == 3 and all(isinstance(i, str) for i in items):
            return [i.strip()[:200] for i in items]
    except Exception as exc:
        logger.warning("Innings summary Gemini fallback used: %s", type(exc).__name__)
    return _fallback_highlights(snapshot)


async def generate_and_broadcast_innings_summary(
    match_id: str,
    innings_id: str,
    session_factory=SessionLocal,
) -> dict | None:
    """Build grounded 3-highlight summary and broadcast as type='innings_summary'."""
    try:
        with session_factory() as db:
            innings = db.get(Innings, innings_id)
            if innings is None:
                return None
            snapshot = _build_innings_snapshot(db, innings)

        highlights = await _call_gemini_highlights(snapshot)
        payload = {
            "type": "innings_summary",
            "matchId": match_id,
            "data": {
                "innings_number": snapshot["innings_number"],
                "batting_team": snapshot["batting_team"],
                "total_runs": snapshot["total_runs"],
                "wickets": snapshot["wickets"],
                "overs": snapshot["overs"],
                "highlights": highlights,
            },
        }
        await ws_manager.broadcast_event(match_id, payload)
        return payload
    except Exception as exc:
        logger.warning("Innings summary task failed: %s", type(exc).__name__)
        return None
