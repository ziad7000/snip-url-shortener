from __future__ import annotations

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import update

from app.modules.links.models import Link


async def _auth_headers(client: AsyncClient, email: str) -> dict[str, str]:
    res = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "strongpassword123"},
    )
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.mark.asyncio
async def test_redirect_cache_miss_then_hit_and_invalidation_on_patch_and_delete(
    client: AsyncClient, app: FastAPI
) -> None:
    headers = await _auth_headers(client, "cache@example.org")
    created = await client.post(
        "/api/v1/links",
        headers=headers,
        json={"target_url": "https://example.org/v1", "custom_alias": "cache-test"},
    )
    assert created.status_code == 201

    # First redirect is a cache MISS and populates Redis.
    first = await client.get("/cache-test", follow_redirects=False)
    assert first.status_code == 302
    assert first.headers["location"] == "https://example.org/v1"
    assert first.headers["x-cache"] == "MISS"
    assert first.headers["cache-control"] == "no-store"

    # Mutate Postgres directly to prove the next request is served from Redis.
    async with app.state.session_factory() as session:
        await session.execute(
            update(Link)
            .where(Link.code == "cache-test")
            .values(target_url="https://example.org/bypassed")
        )
        await session.commit()

    second = await client.get("/cache-test", follow_redirects=False)
    assert second.status_code == 302
    assert second.headers["x-cache"] == "HIT"
    assert second.headers["location"] == "https://example.org/v1"

    # PATCH invalidates Redis immediately so the updated target URL is served.
    patch_res = await client.patch(
        "/api/v1/links/cache-test",
        headers=headers,
        json={"target_url": "https://example.org/v2"},
    )
    assert patch_res.status_code == 200

    after_patch = await client.get("/cache-test", follow_redirects=False)
    assert after_patch.status_code == 302
    assert after_patch.headers["x-cache"] == "MISS"
    assert after_patch.headers["location"] == "https://example.org/v2"

    # Deactivating via PATCH invalidates Redis and returns 410 Gone.
    await client.patch(
        "/api/v1/links/cache-test",
        headers=headers,
        json={"is_active": False},
    )
    deactivated = await client.get("/cache-test", follow_redirects=False)
    assert deactivated.status_code == 410
    assert deactivated.json()["error"]["code"] == "LINK_EXPIRED"

    # Re-enable, warm cache, then DELETE -> must invalidate cache and return 404.
    await client.patch("/api/v1/links/cache-test", headers=headers, json={"is_active": True})
    assert (await client.get("/cache-test", follow_redirects=False)).status_code == 302

    del_res = await client.delete("/api/v1/links/cache-test", headers=headers)
    assert del_res.status_code == 204

    after_delete = await client.get("/cache-test", follow_redirects=False)
    assert after_delete.status_code == 404
    assert after_delete.json()["error"]["code"] == "LINK_NOT_FOUND"


@pytest.mark.asyncio
async def test_negative_caching_and_invalidation_on_create(client: AsyncClient) -> None:
    headers = await _auth_headers(client, "neg@example.org")

    # Probe an unknown alias twice -> MISS then HIT from negative cache.
    r1 = await client.get("/fresh-alias", follow_redirects=False)
    assert r1.status_code == 404
    assert r1.headers["x-cache"] == "MISS"

    r2 = await client.get("/fresh-alias", follow_redirects=False)
    assert r2.status_code == 404
    assert r2.headers["x-cache"] == "HIT"

    # Now create a link with that alias; POST must clear the negative cache sentinel.
    created = await client.post(
        "/api/v1/links",
        headers=headers,
        json={"target_url": "https://python.org", "custom_alias": "fresh-alias"},
    )
    assert created.status_code == 201

    r3 = await client.get("/fresh-alias", follow_redirects=False)
    assert r3.status_code == 302
    assert r3.headers["location"] == "https://python.org"
    assert r3.headers["x-cache"] == "MISS"


@pytest.mark.asyncio
async def test_expired_link_returns_410_and_browser_vs_api_content_negotiation(
    client: AsyncClient, app: FastAPI
) -> None:
    headers = await _auth_headers(client, "exp@example.org")
    future = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    created = await client.post(
        "/api/v1/links",
        headers=headers,
        json={
            "target_url": "https://example.org",
            "custom_alias": "will-expire",
            "expires_at": future,
        },
    )
    assert created.status_code == 201

    # Move expires_at into the past directly in DB.
    async with app.state.session_factory() as session:
        await session.execute(
            update(Link)
            .where(Link.code == "will-expire")
            .values(expires_at=datetime.now(UTC) - timedelta(seconds=5))
        )
        await session.commit()

    # API client gets JSON 410.
    api_410 = await client.get(
        "/will-expire", headers={"Accept": "application/json"}, follow_redirects=False
    )
    assert api_410.status_code == 410
    assert api_410.headers["content-type"].startswith("application/json")
    assert api_410.json()["error"]["code"] == "LINK_EXPIRED"

    # Browser client gets HTML 410 with link-status meta tag.
    browser_410 = await client.get(
        "/will-expire",
        headers={"Accept": "text/html,application/xhtml+xml,*/*;q=0.8"},
        follow_redirects=False,
    )
    assert browser_410.status_code == 410
    assert browser_410.headers["content-type"].startswith("text/html")
    assert 'name="link-status" content="expired"' in browser_410.text

    # Browser client gets HTML 404 for unknown code.
    browser_404 = await client.get(
        "/definitely-missing",
        headers={"Accept": "text/html,application/xhtml+xml"},
        follow_redirects=False,
    )
    assert browser_404.status_code == 404
    assert browser_404.headers["content-type"].startswith("text/html")
    assert 'name="link-status" content="not_found"' in browser_404.text


@pytest.mark.asyncio
async def test_redirect_degrades_gracefully_when_redis_is_unavailable(
    client: AsyncClient, app: FastAPI
) -> None:
    created = await client.post(
        "/api/v1/links", json={"target_url": "https://fastapi.tiangolo.com/"}
    )
    code = created.json()["code"]

    original_redis = app.state.redis
    broken_redis = AsyncMock()
    broken_redis.get.side_effect = RedisConnectionError("Redis down")
    broken_redis.set.side_effect = RedisConnectionError("Redis down")
    app.state.redis = broken_redis
    try:
        res = await client.get(f"/{code}", follow_redirects=False)
        assert res.status_code == 302
        assert res.headers["location"] == "https://fastapi.tiangolo.com/"
    finally:
        app.state.redis = original_redis


@pytest.mark.asyncio
async def test_cache_bypass_when_cache_disabled(client: AsyncClient, app: FastAPI) -> None:
    created = await client.post("/api/v1/links", json={"target_url": "https://react.dev/"})
    code = created.json()["code"]

    original_flag = app.state.settings.cache_enabled
    app.state.settings.cache_enabled = False
    try:
        r1 = await client.get(f"/{code}", follow_redirects=False)
        r2 = await client.get(f"/{code}", follow_redirects=False)
        assert r1.status_code == 302 and r1.headers["x-cache"] == "BYPASS"
        assert r2.status_code == 302 and r2.headers["x-cache"] == "BYPASS"
    finally:
        app.state.settings.cache_enabled = original_flag
