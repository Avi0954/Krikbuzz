"""WebSocket endpoint: /ws?matchId=demo&since=100."""

import asyncio
import logging

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import SessionLocal
from app.models.match import Match
from app.services.scoring_service import get_balls_since
from app.ws.manager import serialize_ball_event, ws_manager

logger = logging.getLogger(__name__)

router = APIRouter()


def _load_match_and_missed_balls(match_id: str, since: int, session_factory) -> tuple[bool, list[dict]]:
    """Read match existence and historical missed balls strictly from the database."""
    db: Session = session_factory()
    try:
        match = db.get(Match, match_id)
        if match is None:
            return False, []
        balls = get_balls_since(db, match_id=match_id, since=since)
        return True, [serialize_ball_event(b) for b in balls]
    finally:
        db.close()


async def _heartbeat_loop(websocket: WebSocket, client, interval: float) -> None:
    """Periodically send heartbeat ping frames; stops when client disconnects."""
    try:
        while client.mode != "closed":
            await asyncio.sleep(interval)
            if client.mode == "closed":
                break
            ok = await ws_manager.send_heartbeat(client)
            if not ok:
                break
    except asyncio.CancelledError:
        pass


@router.websocket("/ws")
async def websocket_match_stream(
    websocket: WebSocket,
    match_id: str = Query(default=settings.DEMO_MATCH_ID, alias="matchId"),
    since: int = Query(default=0, ge=0),
) -> None:
    """Stream live cricket deliveries with atomic replay-to-live handoff."""
    await websocket.accept()

    # CRITICAL: Register client in buffering mode BEFORE reading missed balls from DB.
    client = await ws_manager.register_buffering(
        match_id=match_id,
        websocket=websocket,
        since=since,
    )

    heartbeat_task: asyncio.Task | None = None
    try:
        session_factory = getattr(websocket.app.state, "session_factory", SessionLocal)
        exists, historical_events = await asyncio.to_thread(
            _load_match_and_missed_balls,
            match_id,
            since,
            session_factory,
        )
        if not exists:
            await client.send_json_safe(
                {"type": "error", "detail": f"Match '{match_id}' not found"}
            )
            await websocket.close(code=1008)
            return

        ready = await ws_manager.replay_and_go_live(client, historical_events)
        if not ready:
            return

        heartbeat_task = asyncio.create_task(
            _heartbeat_loop(websocket, client, settings.WS_HEARTBEAT_INTERVAL_SECONDS)
        )

        # Keep listening for client pings/pongs/messages or disconnect.
        while True:
            try:
                message = await websocket.receive_json()
                if isinstance(message, dict) and message.get("type") == "ping":
                    await client.send_json_safe({"type": "pong"})
            except ValueError:
                # Ignore malformed non-JSON frames without dropping connection.
                continue
    except WebSocketDisconnect:
        logger.debug("WebSocket client disconnected from match '%s'.", match_id)
    except Exception as exc:
        logger.debug("WebSocket closed for match '%s': %s", match_id, exc)
    finally:
        if heartbeat_task is not None:
            heartbeat_task.cancel()
            try:
                await heartbeat_task
            except asyncio.CancelledError:
                pass
        await ws_manager.disconnect(client)
