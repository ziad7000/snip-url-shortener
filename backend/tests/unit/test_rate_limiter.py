from __future__ import annotations

import pytest
from fastapi import FastAPI

from app.services.rate_limiter import SlidingWindowRateLimiter


@pytest.mark.asyncio
async def test_sliding_window_counter_enforces_limit_and_boundary_decay(app: FastAPI) -> None:
    limiter = SlidingWindowRateLimiter(app.state.redis, enabled=True)
    # Start cleanly at window 1000 (60_000_000 ms).
    base_ms = 60_000_000

    # 3 requests allowed in window 1000.
    for i in range(3):
        res = await limiter.check(
            bucket="unit", identifier="u1", limit=3, window_seconds=60, now_ms=base_ms + i * 100
        )
        assert res.allowed is True
        assert res.limit == 3
        assert res.remaining == 2 - i

    # 4th request in same window is denied and does NOT increment the counter.
    denied = await limiter.check(
        bucket="unit", identifier="u1", limit=3, window_seconds=60, now_ms=base_ms + 500
    )
    assert denied.allowed is False
    assert denied.remaining == 0
    assert denied.retry_after >= 1

    # Halfway into next window (30s in): prev_weight = 0.5, estimated = 3 * 0.5 = 1.5.
    # 1.5 + 1 = 2.5 <= 3 -> allowed! Next request: 1.5 + 2 = 3.5 > 3 -> denied!
    mid_next_ms = base_ms + 90_000
    r1 = await limiter.check(
        bucket="unit", identifier="u1", limit=3, window_seconds=60, now_ms=mid_next_ms
    )
    assert r1.allowed is True

    r2 = await limiter.check(
        bucket="unit", identifier="u1", limit=3, window_seconds=60, now_ms=mid_next_ms + 100
    )
    assert r2.allowed is False
    assert r2.retry_after >= 1

    # Two full windows later, limit is completely refreshed.
    later_ms = base_ms + 180_000
    r3 = await limiter.check(
        bucket="unit", identifier="u1", limit=3, window_seconds=60, now_ms=later_ms
    )
    assert r3.allowed is True
    assert r3.remaining == 2
