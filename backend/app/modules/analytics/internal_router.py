from __future__ import annotations

import hmac

from fastapi import APIRouter, Request

from app.core.config import Settings
from app.core.errors import AppError
from app.services.click_pipeline import flush_clicks

router = APIRouter(prefix="/internal", tags=["internal"])


def _verify_cron_secret(request: Request) -> None:
    settings: Settings = request.app.state.settings
    auth = request.headers.get("authorization") or ""
    expected = f"Bearer {settings.cron_secret}"
    if not hmac.compare_digest(auth, expected):
        raise AppError(
            status_code=401,
            code="UNAUTHORIZED",
            message="Invalid cron authorization token.",
        )


@router.post("/flush")
@router.get("/flush", include_in_schema=False)
async def flush_clicks_endpoint(request: Request) -> dict[str, int]:
    """Drain queued click events from Redis into PostgreSQL (Vercel Cron safety net)."""
    _verify_cron_secret(request)
    flushed = await flush_clicks(
        request.app.state.redis,
        request.app.state.session_factory,
        consumer_name="cron-flusher",
    )
    return {"flushed": flushed}
