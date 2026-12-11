from __future__ import annotations

import pytest
from httpx import AsyncClient

from app.core.config import Settings
from app.scripts.seed_demo import DEMO_EMAIL, DEMO_PASSWORD


@pytest.mark.asyncio
async def test_daily_maintenance_requires_secret(client: AsyncClient) -> None:
    res = await client.post("/api/v1/internal/daily-maintenance")
    assert res.status_code == 401

    bad = await client.post(
        "/api/v1/internal/daily-maintenance",
        headers={"Authorization": "Bearer wrong-secret"},
    )
    assert bad.status_code == 401


@pytest.mark.asyncio
async def test_daily_maintenance_seeds_demo_idempotently(
    client: AsyncClient, test_settings: Settings
) -> None:
    headers = {"Authorization": f"Bearer {test_settings.cron_secret}"}

    first = await client.post("/api/v1/internal/daily-maintenance", headers=headers)
    assert first.status_code == 200
    body1 = first.json()
    assert body1["demo_links"] == 8
    assert body1["demo_clicks"] > 1000

    # Running a second time resets cleanly to the exact deterministic dataset.
    second = await client.post("/api/v1/internal/daily-maintenance", headers=headers)
    assert second.status_code == 200
    body2 = second.json()
    assert body2["demo_links"] == 8
    assert body2["demo_clicks"] == body1["demo_clicks"]

    # Demo user can sign in and inspect seeded links + summary.
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]
    auth = {"Authorization": f"Bearer {token}"}

    links = await client.get("/api/v1/links", headers=auth)
    assert links.status_code == 200
    assert links.json()["total"] == 8

    summary = await client.get("/api/v1/analytics/summary", headers=auth)
    assert summary.status_code == 200
    assert summary.json()["total_clicks"] == body2["demo_clicks"]
    assert summary.json()["clicks_last_7_days"] > 0
