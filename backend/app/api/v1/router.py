"""Central API router."""

from fastapi import APIRouter

from app.api.v1.endpoints.ask import router as ask_router
from app.api.v1.endpoints.auth import router as auth_router
from app.api.v1.endpoints.chat import router as chat_router
from app.api.v1.endpoints.health import router as health_router
from app.api.v1.endpoints.matches import router as matches_router
from app.api.v1.endpoints.predictions import router as predictions_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(ask_router)
api_router.include_router(chat_router)
api_router.include_router(matches_router)
api_router.include_router(predictions_router)
