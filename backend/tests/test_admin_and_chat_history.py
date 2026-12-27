"""Tests for GET /chat history and admin-only simulator endpoints."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.models import ChatMessage, User
from app.services.auth_service import ensure_admin_user
from app.services.match_simulator import ensure_demo_match


@pytest.fixture()
def env_setup(monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_NAME", "Ops Admin")
    monkeypatch.setattr(settings, "ADMIN_EMAIL", "ops@krikbuzz.live")
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "OpsAdminSecret123!")
    monkeypatch.setattr(
        settings,
        "JWT_SECRET_KEY",
        "test-secret-key-with-at-least-32-bytes-length!",
    )

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with SessionLocal() as db:
        ensure_admin_user(db)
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
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _login(client: TestClient, email: str, password: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.json()["token"]


def _signup_fan(client: TestClient, name: str, email: str) -> tuple[str, str]:
    resp = client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": "FanPassword123!"},
    )
    assert resp.status_code == 201
    data = resp.json()
    return data["token"], data["user"]["id"]


def test_chat_history_returns_only_visible_messages_in_order(env_setup):
    client, session_factory = env_setup
    _, user_id = _signup_fan(client, "Aarav", "aarav@example.com")

    with session_factory() as db:
        db.add_all(
            [
                ChatMessage(match_id="demo", user_id=user_id, content="First!", is_hidden=False),
                ChatMessage(match_id="demo", user_id=user_id, content="Hidden!", is_hidden=True),
                ChatMessage(match_id="demo", user_id=user_id, content="Second!", is_hidden=False),
            ]
        )
        db.commit()

    resp = client.get("/api/matches/demo/chat?limit=10")
    assert resp.status_code == 200
    body = resp.json()
    assert [m["text"] for m in body] == ["First!", "Second!"]
    assert all(m["user_name"] == "Aarav" for m in body)

    missing = client.get("/api/matches/unknown/chat")
    assert missing.status_code == 404


def test_admin_simulator_endpoints_enforce_roles(env_setup):
    client, _ = env_setup
    fan_token, _ = _signup_fan(client, "FanUser", "fanuser@example.com")
    admin_token = _login(client, "ops@krikbuzz.live", "OpsAdminSecret123!")

    # Unauthenticated blocked
    assert client.get("/api/matches/demo/simulator").status_code == 401
    assert client.post("/api/matches/demo/simulate").status_code == 401

    # Fan blocked (403)
    fan_headers = {"Authorization": f"Bearer {fan_token}"}
    assert client.get("/api/matches/demo/simulator", headers=fan_headers).status_code == 403
    assert client.post("/api/matches/demo/simulate", headers=fan_headers).status_code == 403

    # Admin allowed
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    status_before = client.get("/api/matches/demo/simulator", headers=admin_headers)
    assert status_before.status_code == 200
    assert status_before.json()["match_id"] == "demo"
    assert status_before.json()["latest_seq"] == 0

    sim1 = client.post("/api/matches/demo/simulate", headers=admin_headers)
    sim2 = client.post("/api/matches/demo/simulate", headers=admin_headers)
    assert sim1.status_code == 201
    assert sim2.status_code == 201
    assert sim1.json()["seq"] == 1
    assert sim2.json()["seq"] == 2

    status_after = client.get("/api/matches/demo/simulator", headers=admin_headers)
    assert status_after.status_code == 200
    assert status_after.json()["latest_seq"] == 2
