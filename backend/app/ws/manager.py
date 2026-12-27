"""Realtime WebSocket connection manager with atomic replay-to-live handoff."""

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from app.schemas.match import BallOut

logger = logging.getLogger(__name__)


def serialize_ball_event(ball: BallOut) -> dict[str, Any]:
    """Build canonical WebSocket ball event payload with type='ball' and increasing seq."""
    return {
        "type": "ball",
        "seq": ball.seq,
        "matchId": ball.match_id,
        "data": ball.model_dump(mode="json"),
    }


@dataclass(eq=False)
class ClientConnection:
    """State for a single connected WebSocket client."""

    match_id: str
    websocket: WebSocket
    last_sent_seq: int = 0
    mode: str = "buffering"  # "buffering" | "live" | "closed"
    buffer: list[dict[str, Any]] = field(default_factory=list)
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def send_json_safe(self, payload: dict[str, Any]) -> bool:
        """Send JSON safely under a per-client lock. Returns False on disconnect/error."""
        if self.mode == "closed":
            return False
        async with self.send_lock:
            if self.mode == "closed":
                return False
            try:
                await self.websocket.send_json(payload)
                return True
            except Exception:
                return False


class ConnectionManager:
    """Manages per-match WebSocket rooms, atomic replay handoff, and fan-out broadcast."""

    def __init__(self) -> None:
        self._rooms: dict[str, set[ClientConnection]] = {}
        self._lock = asyncio.Lock()

    async def register_buffering(
        self,
        match_id: str,
        websocket: WebSocket,
        since: int = 0,
    ) -> ClientConnection:
        """Register a client in buffering mode BEFORE reading historical DB balls."""
        client = ClientConnection(
            match_id=match_id,
            websocket=websocket,
            last_sent_seq=max(0, since),
            mode="buffering",
        )
        async with self._lock:
            self._rooms.setdefault(match_id, set()).add(client)
        return client

    async def disconnect(self, client: ClientConnection) -> None:
        """Remove client from its room and prune empty rooms."""
        client.mode = "closed"
        async with self._lock:
            room = self._rooms.get(client.match_id)
            if room is not None:
                room.discard(client)
                if not room:
                    del self._rooms[client.match_id]

    async def count_clients(self, match_id: str | None = None) -> int:
        """Return number of connected clients (optionally scoped to a match)."""
        async with self._lock:
            if match_id is not None:
                return len(self._rooms.get(match_id, ()))
            return sum(len(room) for room in self._rooms.values())

    async def replay_and_go_live(
        self,
        client: ClientConnection,
        historical_events: list[dict[str, Any]],
    ) -> bool:
        """Perform atomic replay-to-live handoff for a buffering client.

        1. Send historical DB events in ascending `seq` order, skipping already-seen seqs.
        2. Drain buffered live events in ascending `seq` order, deduplicating by `seq`.
        3. Switch client to `live` mode atomically under the manager lock once buffer is empty.
        """
        # Step 1: Send historical balls strictly ascending and deduplicated.
        ordered_history = sorted(historical_events, key=lambda e: int(e["seq"]))
        for event in ordered_history:
            seq = int(event["seq"])
            if seq <= client.last_sent_seq:
                continue
            ok = await client.send_json_safe(event)
            if not ok:
                await self.disconnect(client)
                return False
            client.last_sent_seq = seq

        # Step 2 & 3: Drain buffer & atomically transition to live mode.
        while True:
            async with self._lock:
                if client.mode == "closed":
                    return False
                if not client.buffer:
                    client.mode = "live"
                    return True
                # Snapshot, dedup, and sort buffered events while holding the lock.
                pending_by_seq: dict[int, dict[str, Any]] = {}
                non_ball_events: list[dict[str, Any]] = []
                for evt in client.buffer:
                    if evt.get("type") == "ball" and "seq" in evt:
                        evt_seq = int(evt["seq"])
                        if evt_seq > client.last_sent_seq and evt_seq not in pending_by_seq:
                            pending_by_seq[evt_seq] = evt
                    else:
                        non_ball_events.append(evt)
                client.buffer.clear()
                to_send = [pending_by_seq[s] for s in sorted(pending_by_seq.keys())] + non_ball_events

            for event in to_send:
                if event.get("type") == "ball" and "seq" in event:
                    seq = int(event["seq"])
                    if seq <= client.last_sent_seq:
                        continue
                    ok = await client.send_json_safe(event)
                    if not ok:
                        await self.disconnect(client)
                        return False
                    client.last_sent_seq = seq
                else:
                    ok = await client.send_json_safe(event)
                    if not ok:
                        await self.disconnect(client)
                        return False

    async def broadcast_event(self, match_id: str, event: dict[str, Any]) -> int:
        """Broadcast a committed event to all clients in a match room.

        - Buffering clients receive the event in their ordered buffer (no gap/race).
        - Live clients receive the event concurrently, deduplicated by `seq`.
        Returns the count of live clients successfully delivered to.
        """
        event_seq = int(event["seq"]) if event.get("type") == "ball" and "seq" in event else None
        live_targets: list[ClientConnection] = []

        async with self._lock:
            room = self._rooms.get(match_id)
            if not room:
                return 0
            for client in list(room):
                if client.mode == "buffering":
                    client.buffer.append(event)
                elif client.mode == "live":
                    if event_seq is None or event_seq > client.last_sent_seq:
                        live_targets.append(client)

        if not live_targets:
            return 0

        async def _deliver(target: ClientConnection) -> tuple[ClientConnection, bool]:
            ok = await target.send_json_safe(event)
            if ok and event_seq is not None and event_seq > target.last_sent_seq:
                target.last_sent_seq = event_seq
            return target, ok

        results = await asyncio.gather(*(_deliver(t) for t in live_targets))
        delivered = 0
        for target, ok in results:
            if ok:
                delivered += 1
            else:
                await self.disconnect(target)
        return delivered

    async def send_heartbeat(self, client: ClientConnection) -> bool:
        """Send a lightweight heartbeat ping frame."""
        return await client.send_json_safe({"type": "ping", "ts": int(time.time() * 1000)})


ws_manager = ConnectionManager()
