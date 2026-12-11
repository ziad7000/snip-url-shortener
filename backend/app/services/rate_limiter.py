from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Any

from fastapi import Request, Response
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.core.config import Settings
from app.core.errors import AppError
from app.services.client_info import extract_client_ip, hash_ip

logger = logging.getLogger(__name__)

# Atomic sliding-window counter:
# KEYS[1] = current window key, KEYS[2] = previous window key
# ARGV[1] = limit, ARGV[2] = window_ms, ARGV[3] = elapsed_in_current_window_ms
# Returns: {allowed (1|0), remaining, retry_after_seconds}
_SLIDING_WINDOW_LUA = """
local limit = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local elapsed_ms = tonumber(ARGV[3])

local curr = tonumber(redis.call('GET', KEYS[1]) or '0')
local prev = tonumber(redis.call('GET', KEYS[2]) or '0')

local prev_weight = (window_ms - elapsed_ms) / window_ms
local estimated = prev * prev_weight + curr

if estimated + 1 > limit then
  local retry_ms = window_ms - elapsed_ms
  if prev > 0 and curr < limit then
    -- Time until prev_weight shrinks enough for estimated + 1 <= limit
    local needed_weight = (limit - 1 - curr) / prev
    if needed_weight >= 0 and needed_weight < prev_weight then
      retry_ms = math.ceil((prev_weight - needed_weight) * window_ms)
    end
  end
  local retry_sec = math.max(1, math.ceil(retry_ms / 1000))
  return {0, 0, retry_sec}
end

local new_curr = redis.call('INCR', KEYS[1])
if new_curr == 1 then
  redis.call('PEXPIRE', KEYS[1], window_ms * 2)
end

local new_estimated = prev * prev_weight + new_curr
local remaining = math.max(0, math.floor(limit - new_estimated))
return {1, remaining, 0}
"""


@dataclass(frozen=True, slots=True)
class RateLimitResult:
    allowed: bool
    limit: int
    remaining: int
    retry_after: int


class SlidingWindowRateLimiter:
    def __init__(self, redis: Redis, *, enabled: bool = True) -> None:
        self._redis = redis
        self._enabled = enabled

    async def check(
        self,
        *,
        bucket: str,
        identifier: str,
        limit: int,
        window_seconds: int = 60,
        now_ms: int | None = None,
    ) -> RateLimitResult:
        if not self._enabled or limit <= 0:
            return RateLimitResult(allowed=True, limit=limit, remaining=limit, retry_after=0)

        current_ms = now_ms if now_ms is not None else int(time.time() * 1000)
        window_ms = window_seconds * 1000
        window_idx = current_ms // window_ms
        elapsed_ms = current_ms % window_ms

        curr_key = f"rl:{bucket}:{identifier}:{window_idx}"
        prev_key = f"rl:{bucket}:{identifier}:{window_idx - 1}"

        try:
            raw: Any = await self._redis.eval(
                _SLIDING_WINDOW_LUA,
                2,
                curr_key,
                prev_key,
                str(limit),
                str(window_ms),
                str(elapsed_ms),
            )
            allowed = int(raw[0]) == 1
            remaining = int(raw[1])
            retry_after = int(raw[2])
            return RateLimitResult(
                allowed=allowed,
                limit=limit,
                remaining=remaining,
                retry_after=retry_after,
            )
        except RedisError:
            logger.warning(
                "Redis unavailable during rate limit check for bucket=%s; failing open",
                bucket,
                exc_info=True,
            )
            return RateLimitResult(allowed=True, limit=limit, remaining=limit, retry_after=0)


def client_ip_identifier(request: Request, settings: Settings) -> str:
    ip = extract_client_ip(request, trust_proxy_headers=settings.trust_proxy_headers)
    return f"ip:{hash_ip(ip, salt=settings.ip_hash_salt)[:24]}"


async def enforce_rate_limit(
    request: Request,
    *,
    bucket: str,
    identifier: str,
    limit: int,
    window_seconds: int = 60,
    response: Response | None = None,
) -> dict[str, str]:
    settings: Settings = request.app.state.settings
    limiter = SlidingWindowRateLimiter(
        request.app.state.redis,
        enabled=settings.rate_limit_enabled,
    )
    result = await limiter.check(
        bucket=bucket,
        identifier=identifier,
        limit=limit,
        window_seconds=window_seconds,
    )
    headers = {
        "X-RateLimit-Limit": str(result.limit),
        "X-RateLimit-Remaining": str(result.remaining),
    }
    if not result.allowed:
        headers["Retry-After"] = str(result.retry_after)
        raise AppError(
            status_code=429,
            code="RATE_LIMITED",
            message=f"Rate limit exceeded. Try again in {result.retry_after} seconds.",
            headers=headers,
        )
    # Attach to request.state so middleware includes rate-limit headers even on error responses.
    request.state.rate_limit_headers = headers
    if response is not None:
        for k, v in headers.items():
            response.headers[k] = v
    return headers
