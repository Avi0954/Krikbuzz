"""Health endpoint schema."""

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Response payload for GET /api/health."""

    status: str = "ok"
