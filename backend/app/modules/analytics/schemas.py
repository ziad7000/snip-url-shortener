from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

AnalyticsInterval = Literal["day", "hour"]


class TimeSeriesPoint(BaseModel):
    bucket: datetime
    clicks: int


class BreakdownItem(BaseModel):
    label: str
    count: int
    percentage: float


class LinkAnalyticsResponse(BaseModel):
    code: str
    from_at: datetime
    to_at: datetime
    interval: AnalyticsInterval
    total_clicks: int
    all_time_clicks: int
    unique_visitors: int
    series: list[TimeSeriesPoint]
    referrers: list[BreakdownItem]
    browsers: list[BreakdownItem]
    operating_systems: list[BreakdownItem]
    devices: list[BreakdownItem]
    countries: list[BreakdownItem]


class TopLinkItem(BaseModel):
    code: str
    short_url: str
    title: str | None
    target_url: str
    click_count: int


class AnalyticsSummaryResponse(BaseModel):
    total_links: int
    active_links: int
    total_clicks: int
    clicks_last_7_days: int
    clicks_prev_7_days: int
    change_pct: float | None
    top_links: list[TopLinkItem]
