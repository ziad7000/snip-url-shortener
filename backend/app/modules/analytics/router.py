from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.db.session import get_db_session
from app.modules.analytics.schemas import (
    AnalyticsInterval,
    AnalyticsSummaryResponse,
    LinkAnalyticsResponse,
)
from app.modules.analytics.service import (
    export_link_clicks_csv,
    get_link_analytics,
    get_user_analytics_summary,
)
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.links.service import get_owned_link
from app.services.click_pipeline import flush_clicks

router = APIRouter(tags=["analytics"])


@router.get("/links/{code}/analytics", response_model=LinkAnalyticsResponse)
async def link_analytics_endpoint(
    code: str,
    request: Request,
    from_at: datetime | None = Query(default=None, alias="from"),
    to_at: datetime | None = Query(default=None, alias="to"),
    interval: AnalyticsInterval = Query(default="day"),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> LinkAnalyticsResponse:
    # Drain pending queued clicks first so the owner sees freshly recorded clicks immediately.
    await flush_clicks(
        request.app.state.redis,
        request.app.state.session_factory,
        consumer_name="analytics-read",
        max_batches=3,
    )
    link = await get_owned_link(session, code=code, user=user)
    return await get_link_analytics(
        session,
        link=link,
        from_at=from_at,
        to_at=to_at,
        interval=interval,
    )


@router.get("/links/{code}/analytics.csv")
async def link_analytics_csv_endpoint(
    code: str,
    request: Request,
    from_at: datetime | None = Query(default=None, alias="from"),
    to_at: datetime | None = Query(default=None, alias="to"),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    await flush_clicks(
        request.app.state.redis,
        request.app.state.session_factory,
        consumer_name="analytics-export",
        max_batches=3,
    )
    link = await get_owned_link(session, code=code, user=user)
    csv_text = await export_link_clicks_csv(
        session,
        link=link,
        from_at=from_at,
        to_at=to_at,
    )
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="snip-{link.code}-analytics.csv"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/analytics/summary", response_model=AnalyticsSummaryResponse)
async def analytics_summary_endpoint(
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> AnalyticsSummaryResponse:
    await flush_clicks(
        request.app.state.redis,
        request.app.state.session_factory,
        consumer_name="analytics-read",
        max_batches=3,
    )
    settings: Settings = request.app.state.settings
    return await get_user_analytics_summary(session, user=user, base_url=settings.base_url)
