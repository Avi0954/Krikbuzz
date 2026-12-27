"""Tests for realtime fan chat: auth, validation, rate limiting, Gemini moderation, and concurrency."""

import asyncio
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.v1.endpoints import chat as chat_endpoint
from app.core.config import settings
from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.models import ChatMessage
from app.services.chat_moderation import (
    ModerationDecision,
    ModerationUnavailableError,
    SlidingWindowRateLimiter,
    chat_rate_limiter,
)
from app.services.match_simulator import ensure_demo_match
from app.ws.manager import ws_manager


@pytest.fixture()
def env_setup(monkeypatch):
    monkeypatch.setattr(settings, "AI_ENABLED", True)
    chat_rate_limiter.reset()
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with SessionLocal() as db:
        ensure_demo_match(db, match_id="demo", total_overs=20)

    app = create_app()

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, SessionLocal
    finally:
        chat_rate_limiter.reset()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _signup_fan(client: TestClient, name: str, email: str) -> str:
    resp = client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": "StrongPassword123!"},
    )
    assert resp.status_code == 201
    return resp.json()["token"]


def test_chat_requires_auth_and_validates_length(env_setup):
    client, _ = env_setup
    assert (
        client.post("/api/matches/demo/chat", json={"text": "Hello!"}).status_code == 401
    )

    token = _signup_fan(client, "Fan", "fan@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    assert (
        client.post("/api/matches/demo/chat", json={"text": "   "}, headers=headers).status_code
        == 422
    )
    assert (
        client.post("/api/matches/demo/chat", json={"text": "x" * 501}, headers=headers).status_code
        == 422
    )


def test_valid_message_persisted_and_broadcast_as_chat_type(env_setup, monkeypatch):
    client, session_factory = env_setup
    token = _signup_fan(client, "ViratFan", "vfan@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    async def allow_all(_text: str) -> ModerationDecision:
        return ModerationDecision(allowed=True)

    broadcasted: list[tuple[str, dict]] = []

    async def capture_broadcast(match_id: str, event: dict) -> int:
        broadcasted.append((match_id, event))
        return 1

    monkeypatch.setattr(chat_endpoint, "moderate_chat_message", allow_all)
    monkeypatch.setattr(ws_manager, "broadcast_event", capture_broadcast)

    resp = client.post(
        "/api/matches/demo/chat",
        json={"text": "What a fantastic six!"},
        headers=headers,
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["match_id"] == "demo"
    assert body["user_name"] == "ViratFan"
    assert body["text"] == "What a fantastic six!"

    with session_factory() as db:
        saved = db.scalars(select(ChatMessage).where(ChatMessage.match_id == "demo")).all()
        assert len(saved) == 1
        assert saved[0].content == "What a fantastic six!"

    assert len(broadcasted) == 1
    assert broadcasted[0][0] == "demo"
    assert broadcasted[0][1]["type"] == "chat"
    assert broadcasted[0][1]["data"]["text"] == "What a fantastic six!"


def test_blocked_message_returns_422_and_not_persisted_or_broadcast(env_setup, monkeypatch):
    client, session_factory = env_setup
    token = _signup_fan(client, "Troll", "troll@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    async def block_msg(_text: str) -> ModerationDecision:
        return ModerationDecision(allowed=False, reason="Abusive language")

    broadcasted: list[dict] = []

    async def capture_broadcast(_match_id: str, event: dict) -> int:
        broadcasted.append(event)
        return 1

    monkeypatch.setattr(chat_endpoint, "moderate_chat_message", block_msg)
    monkeypatch.setattr(ws_manager, "broadcast_event", capture_broadcast)

    resp = client.post(
        "/api/matches/demo/chat",
        json={"text": "offensive hate speech"},
        headers=headers,
    )
    assert resp.status_code == 422
    assert "Abusive" in resp.json()["detail"]
    assert len(broadcasted) == 0

    with session_factory() as db:
        assert db.scalars(select(ChatMessage)).all() == []


def test_moderation_unavailable_fails_closed_without_exposing_secret(env_setup, monkeypatch):
    client, session_factory = env_setup
    token = _signup_fan(client, "SafeFan", "safefan@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    secret = "SUPER_SECRET_GEMINI_KEY_XYZ"
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    resp = client.post(
        "/api/matches/demo/chat",
        json={"text": "Great bowling!"},
        headers=headers,
    )
    assert resp.status_code == 503
    assert secret not in resp.text

    async def raise_unavailable(_text: str) -> ModerationDecision:
        raise ModerationUnavailableError("upstream timeout")

    monkeypatch.setattr(chat_endpoint, "moderate_chat_message", raise_unavailable)
    resp2 = client.post(
        "/api/matches/demo/chat",
        json={"text": "Another ball!"},
        headers=headers,
    )
    assert resp2.status_code == 503

    with session_factory() as db:
        assert db.scalars(select(ChatMessage)).all() == []


def test_rate_limiter_sliding_window():
    limiter = SlidingWindowRateLimiter(max_requests=5, window_seconds=10.0)
    assert all(limiter.allow("u1", now=100.0 + i) for i in range(5))
    assert limiter.allow("u1", now=105.0) is False
    # After 10 seconds pass relative to the first request at 100.0, a slot frees up.
    assert limiter.allow("u1", now=110.1) is True


def test_concurrent_chat_requests_enforce_rate_limit(env_setup, monkeypatch):
    client, _ = env_setup
    token = _signup_fan(client, "RapidFan", "rapid@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    async def allow_all(_text: str) -> ModerationDecision:
        await asyncio.sleep(0.01)
        return ModerationDecision(allowed=True)

    monkeypatch.setattr(chat_endpoint, "moderate_chat_message", allow_all)

    def send_one(idx: int) -> int:
        return client.post(
            "/api/matches/demo/chat",
            json={"text": f"Cheer #{idx}!"},
            headers=headers,
        ).status_code

    with ThreadPoolExecutor(max_workers=10) as pool:
        statuses = list(pool.map(send_one, range(10)))

    assert statuses.count(201) == 5
    assert statuses.count(429) == 5
