from __future__ import annotations

from datetime import UTC, datetime
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import select

from app.modules.analytics.models import Click
from app.modules.links.models import Link
from app.services.click_pipeline import (
    CLICK_STREAM_KEY,
    flush_clicks,
    persist_click_rows,
)


@pytest.mark.asyncio
async def test_redirect_enqueues_click_and_flush_persists_batch_and_counter(
    client: AsyncClient, app: FastAPI
) -> None:
    created = await client.post("/api/v1/links", json={"target_url": "https://python.org"})
    assert created.status_code == 201
    code = created.json()["code"]
    link_id = created.json()["id"]

    ua = (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    )
    for _ in range(3):
        res = await client.get(
            f"/{code}",
            headers={
                "User-Agent": ua,
                "Referer": "https://github.com/ziad7000",
                "X-Vercel-IP-Country": "DE",
            },
            follow_redirects=False,
        )
        assert res.status_code == 302

    # All 3 events should be in the Redis Stream before flush.
    stream_len = await app.state.redis.xlen(CLICK_STREAM_KEY)
    assert stream_len == 3

    flushed = await flush_clicks(app.state.redis, app.state.session_factory)
    assert flushed == 3

    # Verify clicks rows and denormalized counter in Postgres.
    async with app.state.session_factory() as session:
        clicks = (await session.scalars(select(Click).where(Click.link_id == link_id))).all()
        assert len(clicks) == 3
        assert clicks[0].browser == "Chrome"
        assert clicks[0].os == "Mac OS X"
        assert clicks[0].device_type == "Desktop"
        assert clicks[0].referrer == "github.com"
        assert clicks[0].country == "DE"
        assert len(clicks[0].ip_hash) == 64

        link = await session.scalar(select(Link).where(Link.id == link_id))
        assert link is not None
        assert link.click_count == 3


@pytest.mark.asyncio
async def test_persist_click_rows_is_idempotent_on_duplicate_event_id(
    client: AsyncClient, app: FastAPI
) -> None:
    created = await client.post("/api/v1/links", json={"target_url": "https://example.org"})
    link_id = created.json()["id"]

    row = {
        "event_id": "1700000000000-0",
        "link_id": link_id,
        "clicked_at": datetime.now(UTC),
        "referrer": "example.com",
        "user_agent": "curl/8.7.1",
        "browser": "curl",
        "os": "Unknown",
        "device_type": "Bot",
        "country": "US",
        "ip_hash": "a" * 64,
    }
    first = await persist_click_rows(app.state.session_factory, [row])
    second = await persist_click_rows(app.state.session_factory, [row])
    assert first == 1
    assert second == 0

    async with app.state.session_factory() as session:
        link = await session.scalar(select(Link).where(Link.id == link_id))
        assert link is not None
        assert link.click_count == 1


@pytest.mark.asyncio
async def test_click_recording_degrades_gracefully_when_redis_is_down(
    client: AsyncClient, app: FastAPI
) -> None:
    created = await client.post("/api/v1/links", json={"target_url": "https://react.dev"})
    code = created.json()["code"]
    link_id = created.json()["id"]

    original_redis = app.state.redis
    broken_redis = AsyncMock()
    broken_redis.get.side_effect = RedisConnectionError("Redis down")
    broken_redis.set.side_effect = RedisConnectionError("Redis down")
    broken_redis.xadd.side_effect = RedisConnectionError("Redis down")
    app.state.redis = broken_redis
    try:
        res = await client.get(f"/{code}", follow_redirects=False)
        assert res.status_code == 302
    finally:
        app.state.redis = original_redis

    # Direct fallback should have recorded the click in Postgres.
    async with app.state.session_factory() as session:
        link = await session.scalar(select(Link).where(Link.id == link_id))
        assert link is not None
        assert link.click_count == 1


@pytest.mark.asyncio
async def test_internal_flush_endpoint_requires_cron_secret(
    client: AsyncClient, app: FastAPI
) -> None:
    created = await client.post(
        "/api/v1/links", json={"target_url": "https://fastapi.tiangolo.com"}
    )
    code = created.json()["code"]
    await client.get(f"/{code}", follow_redirects=False)

    unauth = await client.post("/api/v1/internal/flush")
    assert unauth.status_code == 401

    wrong = await client.post(
        "/api/v1/internal/flush", headers={"Authorization": "Bearer wrong-secret"}
    )
    assert wrong.status_code == 401

    ok = await client.post(
        "/api/v1/internal/flush",
        headers={"Authorization": f"Bearer {app.state.settings.cron_secret}"},
    )
    assert ok.status_code == 200
    assert ok.json() == {"flushed": 1}
