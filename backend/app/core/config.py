"""Application environment configuration."""

from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed settings loaded from environment variables and .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    APP_NAME: str = "Krikbuzz Live API"
    ENVIRONMENT: str = "development"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api"

    HOST: str = "0.0.0.0"
    PORT: int = 8000

    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/krikbuzz"
    CORS_ORIGINS: str = (
        "https://frontend-delta-plum-31.vercel.app,"
        "http://localhost:5173,"
        "http://127.0.0.1:5173"
    )

    LOG_LEVEL: str = "INFO"

    JWT_SECRET_KEY: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    ADMIN_NAME: str = "Krikbuzz Admin"
    ADMIN_EMAIL: str = ""
    ADMIN_PASSWORD: str = ""

    DEMO_MATCH_ID: str = "demo"
    DEMO_TOTAL_OVERS: int = 20
    SIMULATOR_ENABLED: bool = True
    SIMULATOR_INTERVAL_SECONDS: float = 2.5
    WS_HEARTBEAT_INTERVAL_SECONDS: float = 25.0

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.0-flash"
    GEMINI_TIMEOUT_SECONDS: float = 8.0
    AI_ENABLED: bool = False

    CHAT_RATE_LIMIT_MAX: int = 5
    CHAT_RATE_LIMIT_WINDOW_SECONDS: float = 10.0
    CHAT_MAX_LENGTH: int = 500

    @property
    def normalized_database_url(self) -> str:
        """Ensure Neon/Render postgres:// or postgresql:// URLs use psycopg3."""
        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://"):
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def cors_origins_list(self) -> List[str]:
        origins = [
            origin.strip().rstrip("/")
            for origin in self.CORS_ORIGINS.split(",")
            if origin.strip()
        ]
        # Always allow the deployed production Vercel origin even if omitted in env.
        prod_origin = "https://frontend-delta-plum-31.vercel.app"
        if prod_origin not in origins:
            origins.append(prod_origin)
        return origins

    def validate_production_config(self) -> list[str]:
        """Return safe, secret-free warnings for missing/weak production settings."""
        warnings: list[str] = []
        if self.JWT_SECRET_KEY == "change-me-in-production" or len(self.JWT_SECRET_KEY) < 32:
            warnings.append("JWT_SECRET_KEY should be a random secret of at least 32 bytes.")
        if self.AI_ENABLED and not self.GEMINI_API_KEY.strip():
            warnings.append("GEMINI_API_KEY is not set; chat moderation will return 503 and AI features are inactive.")
        if not self.ADMIN_EMAIL.strip() or not self.ADMIN_PASSWORD:
            warnings.append("ADMIN_EMAIL / ADMIN_PASSWORD not set; initial admin bootstrap skipped.")
        return warnings


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
