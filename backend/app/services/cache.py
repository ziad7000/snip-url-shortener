from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime

from redis.asyncio import Redis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

NEGATIVE_SENTINEL = "__none__"
DEFAULT_LINK_TTL_SECONDS = 3600
EXPIRED_LINK_TTL_SECONDS = 300
NEGATIVE_TTL_SECONDS = 60


@dataclass(frozen=True, slots=True)
class CachedLink:
    id: int
    target_url: str
    expires_at: datetime | None
    is_active: bool


def _cache_key(code: str) -> str:
    return f"link:{code}"


class LinkCache:
    """Cache-aside wrapper around Redis for hot-path redirect lookups."""

    def __init__(self, redis: Redis, *, enabled: bool = True) -> None:
        self._redis = redis
        self._enabled = enabled

    async def get(self, code: str) -> tuple[bool, CachedLink | None]:
        """Return (cache_hit, cached_link_or_none_for_negative_hit)."""
        if not self._enabled:
            return False, None
        try:
            raw = await self._redis.get(_cache_key(code))
        except RedisError:
            logger.warning("Redis unavailable on cache GET for code=%s", code, exc_info=True)
            return False, None

        if raw is None:
            return False, None
        if raw == NEGATIVE_SENTINEL:
            return True, None

        try:
            data = json.loads(raw)
            expires_raw = data.get("expires_at")
            expires_at = datetime.fromisoformat(expires_raw) if expires_raw else None
            return True, CachedLink(
                id=int(data["id"]),
                target_url=str(data["target_url"]),
                expires_at=expires_at,
                is_active=bool(data["is_active"]),
            )
        except (ValueError, KeyError, TypeError):
            logger.warning("Corrupted cache entry for code=%s; treating as miss", code)
            return False, None

    async def set_link(
        self,
        code: str,
        link: CachedLink,
        *,
        now: datetime | None = None,
    ) -> None:
        if not self._enabled:
            return
        current = now or datetime.now(UTC)
        ttl = DEFAULT_LINK_TTL_SECONDS
        if link.expires_at is not None:
            remaining = int((link.expires_at - current).total_seconds())
            if remaining <= 0:
                ttl = EXPIRED_LINK_TTL_SECONDS
            else:
                ttl = max(1, min(DEFAULT_LINK_TTL_SECONDS, remaining))

        payload = json.dumps(
            {
                "id": link.id,
                "target_url": link.target_url,
                "expires_at": link.expires_at.isoformat() if link.expires_at else None,
                "is_active": link.is_active,
            }
        )
        try:
            await self._redis.set(_cache_key(code), payload, ex=ttl)
        except RedisError:
            logger.warning("Redis unavailable on cache SET for code=%s", code, exc_info=True)

    async def set_not_found(self, code: str) -> None:
        if not self._enabled:
            return
        try:
            await self._redis.set(_cache_key(code), NEGATIVE_SENTINEL, ex=NEGATIVE_TTL_SECONDS)
        except RedisError:
            logger.warning(
                "Redis unavailable on negative cache SET for code=%s", code, exc_info=True
            )

    async def invalidate(self, code: str) -> None:
        if not self._enabled:
            return
        try:
            await self._redis.delete(_cache_key(code))
        except RedisError:
            logger.warning("Redis unavailable on cache DELETE for code=%s", code, exc_info=True)
