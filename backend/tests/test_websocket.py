"""Integration tests for WebSocket fan-out, atomic replay-to-live handoff, and latency."""

import asyncio
import random
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.main import create_app
from app.services.match_simulator import generate_next_ball
from app.ws.manager import ConnectionManager


class FakeWebSocket:
    """Async mock WebSocket recording received payloads and timestamps."""

    def __init__(self, fail_after: int | None = None) -> None:
        self.received: list[dict] = []
        self.timestamps_ns: list[int] = []
        self.fail_after = fail_after

    async def send_json(self, payload: dict) -> None:
        if self.fail_after is not None and len(self.received) >= self.fail_after:
            raise RuntimeError("Simulated client disconnect")
        self.received.append(payload)
        self.timestamps_ns.append(time.perf_counter_ns())


@pytest.fixture()
def db_factory():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    try:
        yield SessionLocal
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _make_event(seq: int, match_id: str = "demo") -> dict:
    return {"type": "ball", "seq": seq, "matchId": match_id, "data": {"seq": seq}}


def test_50_concurrent_clients_ordering_no_loss_and_latency():
    manager = ConnectionManager()

    async def _run():
        clients = []
        sockets = []
        for _ in range(50):
            ws = FakeWebSocket()
            client = await manager.register_buffering("demo", ws, since=0)
            ok = await manager.replay_and_go_live(client, [])
            assert ok is True
            clients.append(client)
            sockets.append(ws)

        assert await manager.count_clients("demo") == 50

        latencies_ms: list[float] = []
        for seq in range(1, 21):
            t0 = time.perf_counter_ns()
            delivered = await manager.broadcast_event("demo", _make_event(seq))
            t1 = time.perf_counter_ns()
            assert delivered == 50
            latencies_ms.append((t1 - t0) / 1_000_000.0)

        for ws in sockets:
            seqs = [msg["seq"] for msg in ws.received]
            assert seqs == list(range(1, 21))
            assert all(msg["type"] == "ball" for msg in ws.received)

        avg_ms = sum(latencies_ms) / len(latencies_ms)
        max_ms = max(latencies_ms)
        p95_ms = sorted(latencies_ms)[int(0.95 * (len(latencies_ms) - 1))]
        print(
            f"\n[WS LATENCY] 50 clients x 20 broadcasts: "
            f"avg={avg_ms:.3f}ms p95={p95_ms:.3f}ms max={max_ms:.3f}ms"
        )
        assert max_ms < 250.0

    asyncio.run(_run())


def test_client_disconnect_cleanup_does_not_affect_others():
    manager = ConnectionManager()

    async def _run():
        healthy_ws = FakeWebSocket()
        dropping_ws = FakeWebSocket(fail_after=1)

        c1 = await manager.register_buffering("demo", healthy_ws, since=0)
        c2 = await manager.register_buffering("demo", dropping_ws, since=0)
        await manager.replay_and_go_live(c1, [])
        await manager.replay_and_go_live(c2, [])
        assert await manager.count_clients("demo") == 2

        d1 = await manager.broadcast_event("demo", _make_event(1))
        assert d1 == 2

        # Second send fails for dropping_ws and triggers automatic cleanup.
        d2 = await manager.broadcast_event("demo", _make_event(2))
        assert d2 == 1
        assert await manager.count_clients("demo") == 1

        d3 = await manager.broadcast_event("demo", _make_event(3))
        assert d3 == 1
        assert [m["seq"] for m in healthy_ws.received] == [1, 2, 3]

    asyncio.run(_run())


def test_atomic_replay_handoff_with_concurrent_and_duplicate_events():
    manager = ConnectionManager()

    async def _run():
        ws = FakeWebSocket()
        # Client reconnects after seq=0 and registers in buffering mode BEFORE DB read.
        client = await manager.register_buffering("demo", ws, since=0)
        assert client.mode == "buffering"

        # Simulate live events arriving DURING replay, including duplicate seq=3
        # and out-of-order seq=6 before seq=5.
        await manager.broadcast_event("demo", _make_event(3))
        await manager.broadcast_event("demo", _make_event(4))
        await manager.broadcast_event("demo", _make_event(6))
        await manager.broadcast_event("demo", _make_event(5))

        historical = [_make_event(1), _make_event(2), _make_event(3)]
        ok = await manager.replay_and_go_live(client, historical)
        assert ok is True
        assert client.mode == "live"

        # Subsequent live event arrives after handoff.
        await manager.broadcast_event("demo", _make_event(7))
        # Duplicate of already-delivered live event must be ignored.
        await manager.broadcast_event("demo", _make_event(7))

        seqs = [m["seq"] for m in ws.received]
        assert seqs == [1, 2, 3, 4, 5, 6, 7]

    asyncio.run(_run())


def test_websocket_endpoint_reconnect_from_since_seq(db_factory):
    rng = random.Random(99)
    with db_factory() as db:
        for _ in range(6):
            generate_next_ball(db, match_id="demo", rng=rng)

    app = create_app()
    app.state.session_factory = db_factory

    with TestClient(app) as client:
        with client.websocket_connect("/ws?matchId=demo&since=3") as ws:
            received = [ws.receive_json() for _ in range(3)]
            assert [m["type"] for m in received] == ["ball", "ball", "ball"]
            assert [m["seq"] for m in received] == [4, 5, 6]
            assert all(m["matchId"] == "demo" for m in received)

        # Unknown match returns error frame and closes cleanly.
        with client.websocket_connect("/ws?matchId=missing&since=0") as ws_missing:
            err = ws_missing.receive_json()
            assert err["type"] == "error"
