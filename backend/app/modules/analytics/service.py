from __future__ import annotations

import csv
import io
from datetime import UTC, datetime, timedelta

from sqlalchemy import desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.modules.analytics.models import Click
from app.modules.analytics.schemas import (
    AnalyticsInterval,
    AnalyticsSummaryResponse,
    BreakdownItem,
    LinkAnalyticsResponse,
    TimeSeriesPoint,
    TopLinkItem,
)
from app.modules.auth.models import User
from app.modules.links.models import Link

MAX_DAY_RANGE_DAYS = 365
MAX_HOUR_RANGE_DAYS = 14


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _truncate_bucket(dt: datetime, interval: AnalyticsInterval) -> datetime:
    utc = _ensure_utc(dt)
    if interval == "hour":
        return utc.replace(minute=0, second=0, microsecond=0)
    return utc.replace(hour=0, minute=0, second=0, microsecond=0)


def _to_breakdowns(rows: list[tuple[str, int]], total: int) -> list[BreakdownItem]:
    if total <= 0:
        return []
    return [
        BreakdownItem(
            label=label,
            count=count,
            percentage=round((count / total) * 100.0, 1),
        )
        for label, count in rows
    ]


async def get_link_analytics(
    session: AsyncSession,
    *,
    link: Link,
    from_at: datetime | None = None,
    to_at: datetime | None = None,
    interval: AnalyticsInterval = "day",
    now: datetime | None = None,
) -> LinkAnalyticsResponse:
    current = _ensure_utc(now or datetime.now(UTC))
    end_dt = _ensure_utc(to_at) if to_at is not None else current
    if from_at is not None:
        start_dt = _ensure_utc(from_at)
    elif interval == "hour":
        start_dt = end_dt - timedelta(hours=47)
    else:
        start_dt = end_dt - timedelta(days=29)

    if start_dt > end_dt:
        raise AppError(
            status_code=422,
            code="INVALID_DATE_RANGE",
            message="'from' date must be earlier than or equal to 'to' date.",
        )

    max_days = MAX_HOUR_RANGE_DAYS if interval == "hour" else MAX_DAY_RANGE_DAYS
    if (end_dt - start_dt) > timedelta(days=max_days):
        raise AppError(
            status_code=422,
            code="DATE_RANGE_TOO_LARGE",
            message=f"Date range for '{interval}' interval cannot exceed {max_days} days.",
        )

    start_bucket = _truncate_bucket(start_dt, interval)
    end_bucket = _truncate_bucket(end_dt, interval)
    step = "1 hour" if interval == "hour" else "1 day"

    # Zero-filled time-series using PostgreSQL generate_series + date_trunc in UTC.
    # Safe literal selection for interval/step (validated via AnalyticsInterval Literal).
    series_sql = text(
        f"""
        WITH buckets AS (
            SELECT generate_series(
                CAST(:start_bucket AS timestamptz),
                CAST(:end_bucket AS timestamptz),
                INTERVAL '{step}'
            ) AS bucket
        ),
        counts AS (
            SELECT
                date_trunc('{interval}', clicked_at AT TIME ZONE 'UTC')
                    AT TIME ZONE 'UTC' AS bucket,
                COUNT(*)::bigint AS clicks
            FROM clicks
            WHERE link_id = :link_id
              AND clicked_at >= :start_dt
              AND clicked_at <= :end_dt
            GROUP BY 1
        )
        SELECT b.bucket, COALESCE(c.clicks, 0)::bigint AS clicks
        FROM buckets b
        LEFT JOIN counts c ON c.bucket = b.bucket
        ORDER BY b.bucket ASC
        """
    )
    series_rows = (
        await session.execute(
            series_sql,
            {
                "start_bucket": start_bucket,
                "end_bucket": end_bucket,
                "link_id": link.id,
                "start_dt": start_dt,
                "end_dt": end_dt,
            },
        )
    ).all()
    series = [
        TimeSeriesPoint(bucket=_ensure_utc(row[0]), clicks=int(row[1])) for row in series_rows
    ]

    totals_stmt = select(
        func.count(Click.id),
        func.count(func.distinct(Click.ip_hash)),
    ).where(
        Click.link_id == link.id,
        Click.clicked_at >= start_dt,
        Click.clicked_at <= end_dt,
    )
    totals_row = (await session.execute(totals_stmt)).one()
    total_clicks = int(totals_row[0] or 0)
    unique_visitors = int(totals_row[1] or 0)

    range_filter = (
        Click.link_id == link.id,
        Click.clicked_at >= start_dt,
        Click.clicked_at <= end_dt,
    )

    ref_col = func.coalesce(Click.referrer, "Direct")
    ref_rows = (
        await session.execute(
            select(ref_col.label("label"), func.count(Click.id).label("cnt"))
            .where(*range_filter)
            .group_by(ref_col)
            .order_by(desc("cnt"), ref_col.asc())
            .limit(10)
        )
    ).all()

    browser_rows = (
        await session.execute(
            select(Click.browser, func.count(Click.id).label("cnt"))
            .where(*range_filter)
            .group_by(Click.browser)
            .order_by(desc("cnt"), Click.browser.asc())
            .limit(10)
        )
    ).all()

    os_rows = (
        await session.execute(
            select(Click.os, func.count(Click.id).label("cnt"))
            .where(*range_filter)
            .group_by(Click.os)
            .order_by(desc("cnt"), Click.os.asc())
            .limit(10)
        )
    ).all()

    device_rows = (
        await session.execute(
            select(Click.device_type, func.count(Click.id).label("cnt"))
            .where(*range_filter)
            .group_by(Click.device_type)
            .order_by(desc("cnt"), Click.device_type.asc())
        )
    ).all()

    country_rows = (
        await session.execute(
            select(Click.country, func.count(Click.id).label("cnt"))
            .where(*range_filter, Click.country.is_not(None))
            .group_by(Click.country)
            .order_by(desc("cnt"), Click.country.asc())
            .limit(10)
        )
    ).all()
    country_total = sum(int(r[1]) for r in country_rows)

    return LinkAnalyticsResponse(
        code=link.code,
        from_at=start_dt,
        to_at=end_dt,
        interval=interval,
        total_clicks=total_clicks,
        all_time_clicks=link.click_count,
        unique_visitors=unique_visitors,
        series=series,
        referrers=_to_breakdowns([(str(r[0]), int(r[1])) for r in ref_rows], total_clicks),
        browsers=_to_breakdowns([(str(r[0]), int(r[1])) for r in browser_rows], total_clicks),
        operating_systems=_to_breakdowns([(str(r[0]), int(r[1])) for r in os_rows], total_clicks),
        devices=_to_breakdowns([(str(r[0]), int(r[1])) for r in device_rows], total_clicks),
        countries=_to_breakdowns([(str(r[0]), int(r[1])) for r in country_rows], country_total),
    )


async def get_user_analytics_summary(
    session: AsyncSession,
    *,
    user: User,
    base_url: str,
    now: datetime | None = None,
) -> AnalyticsSummaryResponse:
    current = _ensure_utc(now or datetime.now(UTC))
    seven_days_ago = current - timedelta(days=7)
    fourteen_days_ago = current - timedelta(days=14)

    link_stats = (
        await session.execute(
            select(
                func.count(Link.id),
                func.coalesce(func.sum(Link.click_count), 0),
            ).where(Link.user_id == user.id)
        )
    ).one()
    total_links = int(link_stats[0] or 0)
    total_clicks = int(link_stats[1] or 0)

    active_links = int(
        (
            await session.scalar(
                select(func.count(Link.id)).where(
                    Link.user_id == user.id,
                    Link.is_active.is_(True),
                    or_(Link.expires_at.is_(None), Link.expires_at > current),
                )
            )
        )
        or 0
    )

    clicks_last_7 = int(
        (
            await session.scalar(
                select(func.count(Click.id))
                .join(Link, Click.link_id == Link.id)
                .where(
                    Link.user_id == user.id,
                    Click.clicked_at >= seven_days_ago,
                    Click.clicked_at <= current,
                )
            )
        )
        or 0
    )

    clicks_prev_7 = int(
        (
            await session.scalar(
                select(func.count(Click.id))
                .join(Link, Click.link_id == Link.id)
                .where(
                    Link.user_id == user.id,
                    Click.clicked_at >= fourteen_days_ago,
                    Click.clicked_at < seven_days_ago,
                )
            )
        )
        or 0
    )

    change_pct: float | None
    if clicks_prev_7 > 0:
        change_pct = round(((clicks_last_7 - clicks_prev_7) / clicks_prev_7) * 100.0, 1)
    elif clicks_last_7 == 0:
        change_pct = 0.0
    else:
        change_pct = None

    top_rows = (
        await session.scalars(
            select(Link)
            .where(Link.user_id == user.id)
            .order_by(desc(Link.click_count), desc(Link.created_at))
            .limit(5)
        )
    ).all()

    base = base_url.rstrip("/")
    top_links = [
        TopLinkItem(
            code=link.code,
            short_url=f"{base}/{link.code}",
            title=link.title,
            target_url=link.target_url,
            click_count=link.click_count,
        )
        for link in top_rows
    ]

    return AnalyticsSummaryResponse(
        total_links=total_links,
        active_links=active_links,
        total_clicks=total_clicks,
        clicks_last_7_days=clicks_last_7,
        clicks_prev_7_days=clicks_prev_7,
        change_pct=change_pct,
        top_links=top_links,
    )


def _csv_safe(value: str | None) -> str:
    if not value:
        return ""
    if value[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{value}"
    return value


async def export_link_clicks_csv(
    session: AsyncSession,
    *,
    link: Link,
    from_at: datetime | None = None,
    to_at: datetime | None = None,
) -> str:
    conditions = [Click.link_id == link.id]
    if from_at is not None:
        conditions.append(Click.clicked_at >= _ensure_utc(from_at))
    if to_at is not None:
        conditions.append(Click.clicked_at <= _ensure_utc(to_at))

    rows = (
        await session.execute(
            select(
                Click.clicked_at,
                Click.referrer,
                Click.browser,
                Click.os,
                Click.device_type,
                Click.country,
            )
            .where(*conditions)
            .order_by(desc(Click.clicked_at))
            .limit(50_000)
        )
    ).all()

    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["clicked_at", "referrer", "browser", "os", "device_type", "country"])
    for clicked_at, referrer, browser, os_name, device_type, country in rows:
        writer.writerow(
            [
                _ensure_utc(clicked_at).isoformat(),
                _csv_safe(referrer) or "Direct",
                _csv_safe(browser),
                _csv_safe(os_name),
                _csv_safe(device_type),
                _csv_safe(country),
            ]
        )
    return buf.getvalue()
