from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.core.config import Settings, get_settings
from app.core.errors import register_error_handlers
from app.core.logging import configure_logging
from app.core.security_headers import RequestContextMiddleware
from app.db.session import create_engine_and_sessionmaker
from app.modules.analytics.internal_router import router as internal_router
from app.modules.analytics.router import router as analytics_router
from app.modules.auth.router import router as auth_router
from app.modules.links.redirect_router import router as redirect_router
from app.modules.links.router import router as links_router
from app.services.redis_client import create_redis_client

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()
    configure_logging(cfg.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Both SQLAlchemy async engine and Redis client connect lazily on first use,
        # so startup finishes immediately and /api/v1/ping never blocks on DB/Redis.
        engine, session_factory = create_engine_and_sessionmaker(cfg)
        redis = create_redis_client(cfg.effective_redis_url)
        app.state.settings = cfg
        app.state.engine = engine
        app.state.session_factory = session_factory
        app.state.redis = redis
        logger.info("Application started", extra={"code": "startup"})
        try:
            yield
        finally:
            await redis.aclose()
            await engine.dispose()
            logger.info("Application stopped", extra={"code": "shutdown"})

    app = FastAPI(
        title="Snip API",
        version="0.1.0",
        description=(
            "Full-stack URL shortener with Redis caching, rate limiting, and click analytics."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(RequestContextMiddleware)
    if cfg.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cfg.cors_origin_list,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    register_error_handlers(app)

    @app.get("/health", tags=["system"])
    async def health(request: Request) -> JSONResponse:
        db_status = "ok"
        redis_status = "ok"

        try:
            async with request.app.state.session_factory() as session:
                await session.execute(text("SELECT 1"))
        except Exception:
            logger.exception("Health check database failure")
            db_status = "error"

        try:
            pong = await request.app.state.redis.ping()
            if not pong:
                redis_status = "error"
        except Exception:
            logger.exception("Health check redis failure")
            redis_status = "error"

        healthy = db_status == "ok" and redis_status == "ok"
        payload: dict[str, Any] = {
            "status": "ok" if healthy else "degraded",
            "database": db_status,
            "redis": redis_status,
        }
        return JSONResponse(status_code=200 if healthy else 503, content=payload)

    api_v1 = APIRouter(prefix="/api/v1")

    @api_v1.get("/ping", tags=["system"])
    async def ping() -> dict[str, str]:
        return {"status": "ok"}

    api_v1.include_router(auth_router)
    api_v1.include_router(links_router)
    api_v1.include_router(analytics_router)
    api_v1.include_router(internal_router)

    app.include_router(api_v1)

    _mount_frontend(app, cfg)
    # Catch-all redirect route must be registered LAST so API and SPA routes win.
    app.include_router(redirect_router)
    return app


def _mount_frontend(app: FastAPI, cfg: Settings) -> None:
    dist_path = Path(cfg.frontend_dist_dir)
    if not dist_path.is_absolute():
        dist_path = (Path(__file__).resolve().parent.parent / dist_path).resolve()
    index_file = dist_path / "index.html"
    if not index_file.is_file():
        return

    assets_dir = dist_path / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    for static_name in ("favicon.svg", "favicon.ico", "robots.txt"):
        static_file = dist_path / static_name
        if static_file.is_file():

            def _make_static_route(path: Path) -> Any:
                async def _serve_static() -> FileResponse:
                    return FileResponse(path)

                return _serve_static

            app.add_api_route(
                f"/{static_name}",
                _make_static_route(static_file),
                methods=["GET"],
                include_in_schema=False,
            )

    async def _serve_spa() -> FileResponse:
        return FileResponse(index_file)

    for spa_path in (
        "/",
        "/login",
        "/register",
        "/dashboard",
        "/dashboard/{rest:path}",
        "/links/{rest:path}",
        "/not-found",
        "/expired",
    ):
        app.add_api_route(
            spa_path,
            _serve_spa,
            methods=["GET"],
            include_in_schema=False,
        )


app = create_app()
