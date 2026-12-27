"""FastAPI application entry point."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.db.session import SessionLocal, check_database_connection
from app.services.auth_service import ensure_admin_user
from app.services.match_simulator import ensure_demo_match, simulator_manager
from app.ws.endpoint import router as ws_router

configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Log startup/shutdown events, bootstrap admin & demo match, and start simulator."""
    logger.info("Starting %s (%s)", settings.APP_NAME, settings.ENVIRONMENT)
    for warning in settings.validate_production_config():
        logger.warning("Config check: %s", warning)
    ok, error = check_database_connection()
    if ok:
        logger.info("Database connection verified.")
        db = SessionLocal()
        try:
            ensure_admin_user(db)
            ensure_demo_match(db)
        except Exception as exc:
            logger.warning("Startup bootstrap skipped due to database error: %s", exc)
        finally:
            db.close()

        if settings.SIMULATOR_ENABLED:
            await simulator_manager.start()
    else:
        logger.warning("Database connection check failed on startup: %s", error)

    yield

    await simulator_manager.stop()
    logger.info("Shutting down %s", settings.APP_NAME)


def create_app() -> FastAPI:
    """Application factory."""
    app = FastAPI(
        title=settings.APP_NAME,
        debug=settings.DEBUG,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)
    app.include_router(api_router, prefix=settings.API_V1_PREFIX)
    app.include_router(ws_router)
    return app


app = create_app()
