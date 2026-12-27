"""Tests for database schema, Alembic migrations, JWT/bcrypt auth, and role enforcement."""

from datetime import timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user, require_admin
from app.core.config import settings
from app.core.security import create_access_token, verify_password
from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.models import User, UserRole
from app.services.auth_service import ensure_admin_user


EXPECTED_TABLES = {
    "users",
    "matches",
    "innings",
    "balls",
    "predictions",
    "prediction_scores",
    "chat_messages",
    "ai_commentary",
}


@pytest.fixture()
def db_session_factory():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    try:
        yield engine, TestingSessionLocal
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


@pytest.fixture()
def client(db_session_factory):
    _, TestingSessionLocal = db_session_factory
    app = create_app()

    # Test-only routes to verify Bearer auth and server-side role enforcement.
    @app.get("/api/_test/me")
    def _me(user: User = Depends(get_current_user)):
        return {"id": user.id, "role": user.role}

    @app.get("/api/_test/admin")
    def _admin(user: User = Depends(require_admin)):
        return {"id": user.id, "role": user.role}

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client, TestingSessionLocal


def test_all_expected_tables_exist(db_session_factory):
    engine, _ = db_session_factory
    inspector = inspect(engine)
    assert EXPECTED_TABLES.issubset(set(inspector.get_table_names()))


def test_alembic_upgrade_and_downgrade_roundtrip(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "alembic_test.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    monkeypatch.setattr(settings, "DATABASE_URL", db_url)

    backend_dir = Path(__file__).resolve().parent.parent
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    command.upgrade(alembic_cfg, "head")
    engine = create_engine(db_url)
    tables_after_upgrade = set(inspect(engine).get_table_names())
    assert EXPECTED_TABLES.issubset(tables_after_upgrade)

    command.downgrade(alembic_cfg, "base")
    tables_after_downgrade = set(inspect(engine).get_table_names())
    assert EXPECTED_TABLES.isdisjoint(tables_after_downgrade)
    engine.dispose()


def test_signup_success_and_no_secret_leak(client):
    test_client, session_factory = client
    resp = test_client.post(
        "/api/auth/signup",
        json={
            "name": "Virat Fan",
            "email": "Fan@Example.com",
            "password": "StrongPassword123!",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert set(data.keys()) == {"token", "user"}
    assert set(data["user"].keys()) == {"id", "name", "email", "role"}
    assert data["user"]["email"] == "fan@example.com"
    assert data["user"]["role"] == "fan"
    assert "password" not in data["user"]
    assert "password_hash" not in data["user"]

    # Confirm password is stored as a bcrypt hash, never plaintext.
    with session_factory() as db:
        user = db.get(User, data["user"]["id"])
        assert user is not None
        assert user.password_hash != "StrongPassword123!"
        assert user.password_hash.startswith("$2")
        assert verify_password("StrongPassword123!", user.password_hash)


def test_signup_duplicate_email_prevented(client):
    test_client, _ = client
    payload = {
        "name": "Rohit Fan",
        "email": "rohit@example.com",
        "password": "StrongPassword123!",
    }
    first = test_client.post("/api/auth/signup", json=payload)
    assert first.status_code == 201

    dup = test_client.post(
        "/api/auth/signup",
        json={**payload, "email": "ROHIT@EXAMPLE.COM"},
    )
    assert dup.status_code == 409


def test_login_success_and_invalid_password(client):
    test_client, _ = client
    test_client.post(
        "/api/auth/signup",
        json={
            "name": "Dhoni Fan",
            "email": "dhoni@example.com",
            "password": "CorrectPassword123!",
        },
    )

    ok = test_client.post(
        "/api/auth/login",
        json={"email": "dhoni@example.com", "password": "CorrectPassword123!"},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert set(body.keys()) == {"token", "user"}
    assert set(body["user"].keys()) == {"id", "name", "email", "role"}
    assert body["user"]["role"] == "fan"

    bad_pw = test_client.post(
        "/api/auth/login",
        json={"email": "dhoni@example.com", "password": "WrongPassword!"},
    )
    assert bad_pw.status_code == 401

    bad_email = test_client.post(
        "/api/auth/login",
        json={"email": "missing@example.com", "password": "CorrectPassword123!"},
    )
    assert bad_email.status_code == 401


def test_expired_and_invalid_tokens_rejected(client):
    test_client, _ = client
    signup_resp = test_client.post(
        "/api/auth/signup",
        json={
            "name": "Token User",
            "email": "token@example.com",
            "password": "StrongPassword123!",
        },
    )
    user_id = signup_resp.json()["user"]["id"]

    expired_token = create_access_token(
        subject=user_id,
        role=UserRole.FAN.value,
        expires_delta=timedelta(seconds=-10),
    )
    resp_expired = test_client.get(
        "/api/_test/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert resp_expired.status_code == 401

    resp_invalid = test_client.get(
        "/api/_test/me",
        headers={"Authorization": "Bearer not-a-valid-jwt"},
    )
    assert resp_invalid.status_code == 401

    resp_missing = test_client.get("/api/_test/me")
    assert resp_missing.status_code == 401


def test_admin_bootstrap_and_role_authorization(client, monkeypatch):
    test_client, session_factory = client
    monkeypatch.setattr(settings, "ADMIN_NAME", "Match Admin")
    monkeypatch.setattr(settings, "ADMIN_EMAIL", "admin@krikbuzz.live")
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "AdminSecret123!")

    # Bootstrap twice to verify idempotency.
    with session_factory() as db:
        admin1 = ensure_admin_user(db)
        admin2 = ensure_admin_user(db)
        assert admin1 is not None and admin2 is not None
        assert admin1.id == admin2.id
        assert admin1.role == UserRole.ADMIN.value

    # Fan cannot access admin route.
    fan_signup = test_client.post(
        "/api/auth/signup",
        json={
            "name": "Regular Fan",
            "email": "regular@example.com",
            "password": "StrongPassword123!",
        },
    )
    fan_token = fan_signup.json()["token"]
    assert test_client.get("/api/_test/me", headers={"Authorization": f"Bearer {fan_token}"}).status_code == 200
    assert test_client.get("/api/_test/admin", headers={"Authorization": f"Bearer {fan_token}"}).status_code == 403

    # Admin can access admin route.
    admin_login = test_client.post(
        "/api/auth/login",
        json={"email": "admin@krikbuzz.live", "password": "AdminSecret123!"},
    )
    assert admin_login.status_code == 200
    assert admin_login.json()["user"]["role"] == "admin"
    admin_token = admin_login.json()["token"]
    assert test_client.get("/api/_test/admin", headers={"Authorization": f"Bearer {admin_token}"}).status_code == 200
