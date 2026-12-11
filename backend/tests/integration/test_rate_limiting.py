from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from redis.exceptions import ConnectionError as RedisConnectionError


@pytest.mark.asyncio
async def test_anonymous_link_creation_rate_limit_returns_429_and_headers(
    client: AsyncClient,
) -> None:
    # Default anonymous limit is 5 per minute.
    for i in range(5):
        res = await client.post(
            "/api/v1/links",
            json={"target_url": f"https://example.org/{i}"},
        )
        assert res.status_code == 201
        assert res.headers["x-ratelimit-limit"] == "5"
        assert res.headers["x-ratelimit-remaining"] == str(4 - i)

    blocked = await client.post(
        "/api/v1/links",
        json={"target_url": "https://example.org/over-limit"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"
    assert blocked.headers["x-ratelimit-limit"] == "5"
    assert blocked.headers["x-ratelimit-remaining"] == "0"
    assert int(blocked.headers["retry-after"]) >= 1


@pytest.mark.asyncio
async def test_login_rate_limit_enforced_per_ip(client: AsyncClient) -> None:
    await client.post(
        "/api/v1/auth/register",
        json={"email": "rl@example.org", "password": "strongpassword123"},
    )
    # Default login limit is 10 per minute.
    for _ in range(10):
        res = await client.post(
            "/api/v1/auth/login",
            json={"email": "rl@example.org", "password": "wrongpassword"},
        )
        assert res.status_code == 401
        assert res.headers["x-ratelimit-limit"] == "10"

    blocked = await client.post(
        "/api/v1/auth/login",
        json={"email": "rl@example.org", "password": "strongpassword123"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"
    assert int(blocked.headers["retry-after"]) >= 1


@pytest.mark.asyncio
async def test_redirect_rate_limit_and_redis_fail_open(client: AsyncClient, app: FastAPI) -> None:
    created = await client.post("/api/v1/links", json={"target_url": "https://python.org"})
    code = created.json()["code"]

    orig_limit = app.state.settings.rate_limit_redirect_per_min
    app.state.settings.rate_limit_redirect_per_min = 2
    try:
        r1 = await client.get(f"/{code}", follow_redirects=False)
        r2 = await client.get(f"/{code}", follow_redirects=False)
        r3 = await client.get(f"/{code}", follow_redirects=False)
        assert r1.status_code == 302 and r1.headers["x-ratelimit-limit"] == "2"
        assert r2.status_code == 302 and r2.headers["x-ratelimit-remaining"] == "0"
        assert r3.status_code == 429 and int(r3.headers["retry-after"]) >= 1

        # Simulate Redis failure: rate limiter fails open so redirects still work.
        orig_redis = app.state.redis
        broken = AsyncMock()
        broken.eval.side_effect = RedisConnectionError("down")
        broken.get.side_effect = RedisConnectionError("down")
        broken.set.side_effect = RedisConnectionError("down")
        broken.xadd.side_effect = RedisConnectionError("down")
        app.state.redis = broken
        try:
            ok = await client.get(f"/{code}", follow_redirects=False)
            assert ok.status_code == 302
        finally:
            app.state.redis = orig_redis
    finally:
        app.state.settings.rate_limit_redirect_per_min = orig_limit
