"""Authentication and admin initialization services."""

import logging

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import AppError
from app.core.security import create_access_token, hash_password, verify_password
from app.models.user import User, UserRole
from app.schemas.auth import AuthResponse, LoginRequest, SignupRequest, UserPublic

logger = logging.getLogger(__name__)


def _normalize_email(email: str) -> str:
    return email.strip().lower()


def _build_auth_response(user: User) -> AuthResponse:
    token = create_access_token(subject=user.id, role=user.role)
    return AuthResponse(
        token=token,
        user=UserPublic.model_validate(user),
    )


def register_fan(db: Session, payload: SignupRequest) -> AuthResponse:
    """Create a new fan account. Public signup always assigns role='fan'."""
    email = _normalize_email(str(payload.email))
    name = payload.name.strip()
    if not name:
        raise AppError("Name cannot be empty", status_code=422)

    existing = db.scalar(select(User).where(func.lower(User.email) == email))
    if existing is not None:
        raise AppError("An account with this email already exists", status_code=409)

    user = User(
        name=name,
        email=email,
        password_hash=hash_password(payload.password),
        role=UserRole.FAN.value,
        is_active=True,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError("An account with this email already exists", status_code=409)

    db.refresh(user)
    return _build_auth_response(user)


def authenticate_user(db: Session, payload: LoginRequest) -> AuthResponse:
    """Authenticate an existing user by email and password."""
    email = _normalize_email(str(payload.email))
    user = db.scalar(select(User).where(func.lower(User.email) == email))

    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError("Invalid email or password", status_code=401)

    if not user.is_active:
        raise AppError("User account is inactive", status_code=403)

    return _build_auth_response(user)


def ensure_admin_user(db: Session) -> User | None:
    """Idempotently initialize the admin account from environment variables."""
    admin_email = _normalize_email(settings.ADMIN_EMAIL)
    admin_password = settings.ADMIN_PASSWORD
    admin_name = settings.ADMIN_NAME.strip() or "Krikbuzz Admin"

    if not admin_email or not admin_password:
        logger.info("Admin bootstrap skipped: ADMIN_EMAIL or ADMIN_PASSWORD not configured.")
        return None

    existing = db.scalar(select(User).where(func.lower(User.email) == admin_email))
    if existing is not None:
        if existing.role != UserRole.ADMIN.value:
            existing.role = UserRole.ADMIN.value
            db.commit()
            db.refresh(existing)
            logger.info("Existing account %s promoted to admin role.", admin_email)
        return existing

    admin_user = User(
        name=admin_name,
        email=admin_email,
        password_hash=hash_password(admin_password),
        role=UserRole.ADMIN.value,
        is_active=True,
    )
    db.add(admin_user)
    db.commit()
    db.refresh(admin_user)
    logger.info("Initial admin account created for %s.", admin_email)
    return admin_user
