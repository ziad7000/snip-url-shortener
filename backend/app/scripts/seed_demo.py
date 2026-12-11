"""Idempotent demo account seeder with realistic multi-week click history.

Can be invoked via CLI (`python -m app.scripts.seed_demo`) or from the daily
maintenance endpoint so visitors to the live portfolio deployment always see a
clean, populated dashboard and analytics view.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import random
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.core.security import hash_password
from app.db.session import create_engine_and_sessionmaker
from app.modules.analytics.models import Click
from app.modules.auth.models import User
from app.modules.links.models import Link
from app.services.cache import LinkCache
from app.services.redis_client import create_redis_client

logger = logging.getLogger("app.seed_demo")

DEMO_EMAIL = "demo@snip.dev"
DEMO_PASSWORD = "DemoPassword123!"

_DEMO_LINKS: list[dict[str, Any]] = [
    {
        "code": "snip-repo",
        "title": "snip/ Source Code on GitHub",
        "target_url": "https://github.com/ziad7000/snip-url-shortener",
        "is_active": True,
        "expires_days": None,
        "weight": 2.4,
    },
    {
        "code": "fastapi-docs",
        "title": "FastAPI Official Docs",
        "target_url": "https://fastapi.tiangolo.com/",
        "is_active": True,
        "expires_days": 90,
        "weight": 1.8,
    },
    {
        "code": "postgres-indexes",
        "title": "PostgreSQL 17 Index Types",
        "target_url": "https://www.postgresql.org/docs/17/indexes-types.html",
        "is_active": True,
        "expires_days": None,
        "weight": 1.5,
    },
    {
        "code": "redis-streams",
        "title": "Redis Streams Guide",
        "target_url": "https://redis.io/docs/latest/develop/data-types/streams/",
        "is_active": True,
        "expires_days": 60,
        "weight": 1.3,
    },
    {
        "code": "react-19",
        "title": "React 19 Release Notes",
        "target_url": "https://react.dev/blog/2024/12/05/react-19",
        "is_active": True,
        "expires_days": None,
        "weight": 1.1,
    },
    {
        "code": "k6-load-testing",
        "title": "k6 Benchmarking Docs",
        "target_url": "https://grafana.com/docs/k6/latest/",
        "is_active": True,
        "expires_days": 45,
        "weight": 0.9,
    },
    {
        "code": "spring-launch-2025",
        "title": "Spring Launch Notes (Expired)",
        "target_url": "https://github.com/ziad7000",
        "is_active": True,
        "expires_days": -10,
        "weight": 0.6,
    },
    {
        "code": "paused-campaign",
        "title": "Paused Documentation Link",
        "target_url": "https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/302",
        "is_active": False,
        "expires_days": None,
        "weight": 0.4,
    },
]

_REFERRERS = [
    ("github.com", 34),
    (None, 24),
    ("linkedin.com", 18),
    ("news.ycombinator.com", 12),
    ("lobste.rs", 7),
    ("dev.to", 5),
]

_PROFILES = [
    ("Chrome", "Mac OS X", "Desktop", 36),
    ("Chrome", "Windows", "Desktop", 20),
    ("Safari", "Mac OS X", "Desktop", 11),
    ("Mobile Safari", "iOS", "Mobile", 13),
    ("Chrome Mobile", "Android", "Mobile", 10),
    ("Firefox", "Linux", "Desktop", 6),
    ("Edge", "Windows", "Desktop", 3),
    ("Mobile Safari", "iOS", "Tablet", 1),
]

_COUNTRIES = [
    ("US", 34),
    ("DE", 16),
    ("GB", 14),
    ("EG", 13),
    ("CA", 9),
    ("FR", 7),
    ("NL", 4),
    ("IN", 3),
]


def _pick_weighted(rng: random.Random, choices: list[tuple[Any, int]]) -> Any:
    total = sum(w for _, w in choices)
    target = rng.uniform(0, total)
    acc = 0.0
    for item, weight in choices:
        acc += weight
        if target <= acc:
            return item
    return choices[-1][0]


def _pick_profile(rng: random.Random) -> tuple[str, str, str]:
    total = sum(w for _, _, _, w in _PROFILES)
    target = rng.uniform(0, total)
    acc = 0.0
    for browser, os_name, device, weight in _PROFILES:
        acc += weight
        if target <= acc:
            return browser, os_name, device
    b, o, d, _ = _PROFILES[0]
    return b, o, d


async def seed_demo_data(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    cache: LinkCache | None = None,
) -> dict[str, int]:
    """Reset the demo user's links and regenerate deterministic 45-day telemetry."""
    rng = random.Random(20261211)
    now = datetime.now(UTC)

    async with session_factory() as session:
        user = await session.scalar(select(User).where(User.email == DEMO_EMAIL))
        if user is None:
            user = User(email=DEMO_EMAIL, password_hash=hash_password(DEMO_PASSWORD))
            session.add(user)
            await session.flush()
        else:
            # Ensure demo password stays predictable if modified.
            user.password_hash = hash_password(DEMO_PASSWORD)

        # Delete existing demo links (CASCADE deletes their clicks) and clear conflicting codes.
        demo_codes = [spec["code"] for spec in _DEMO_LINKS]
        await session.execute(delete(Link).where(Link.user_id == user.id))
        await session.execute(delete(Link).where(Link.code.in_(demo_codes)))
        await session.flush()

        # Pre-generate a pool of synthetic visitor IP hashes for realistic unique-visitor ratios.
        visitor_hashes = [
            hashlib.sha256(f"demo-visitor-{i}".encode()).hexdigest() for i in range(420)
        ]

        total_clicks = 0
        created_links: list[Link] = []

        for idx, spec in enumerate(_DEMO_LINKS):
            expires_days = spec["expires_days"]
            expires_at = now + timedelta(days=expires_days) if expires_days is not None else None
            created_at = now - timedelta(days=45 - idx * 2)
            link = Link(
                code=spec["code"],
                title=spec["title"],
                target_url=spec["target_url"],
                user_id=user.id,
                created_at=created_at,
                expires_at=expires_at,
                is_active=spec["is_active"],
                click_count=0,
            )
            session.add(link)
            created_links.append(link)

        await session.flush()

        click_rows: list[dict[str, Any]] = []
        for link, spec in zip(created_links, _DEMO_LINKS, strict=True):
            link_clicks = 0
            weight = float(spec["weight"])
            # Expired links stopped receiving clicks once expired.
            max_recent_day = 10 if spec["expires_days"] and spec["expires_days"] < 0 else 0

            for days_ago in range(44, max_recent_day - 1, -1):
                day_dt = now - timedelta(days=days_ago)
                weekday_factor = 0.65 if day_dt.weekday() >= 5 else 1.0
                # Gentle upward trend in the most recent 7 days so the 7d delta is positive.
                recency_boost = 1.35 if days_ago < 7 else 1.0
                expected = max(1, round(5.5 * weight * weekday_factor * recency_boost))
                day_count = max(0, expected + rng.randint(-2, 3))

                for _ in range(day_count):
                    hour_offset = rng.randint(0, 23)
                    minute_offset = rng.randint(0, 59)
                    second_offset = rng.randint(0, 59)
                    clicked_at = (day_dt - timedelta(hours=hour_offset)).replace(
                        minute=minute_offset, second=second_offset, microsecond=0
                    )
                    if clicked_at > now:
                        clicked_at = now - timedelta(minutes=rng.randint(1, 55))

                    browser, os_name, device_type = _pick_profile(rng)
                    referrer = _pick_weighted(rng, _REFERRERS)
                    country = _pick_weighted(rng, _COUNTRIES)
                    ip_hash = rng.choice(visitor_hashes)

                    click_rows.append(
                        {
                            "event_id": None,
                            "link_id": link.id,
                            "clicked_at": clicked_at,
                            "referrer": referrer,
                            "user_agent": f"{browser}/{os_name}",
                            "browser": browser,
                            "os": os_name,
                            "device_type": device_type,
                            "country": country,
                            "ip_hash": ip_hash,
                        }
                    )
                    link_clicks += 1

            total_clicks += link_clicks
            await session.execute(
                update(Link).where(Link.id == link.id).values(click_count=link_clicks)
            )

        for i in range(0, len(click_rows), 500):
            await session.execute(insert(Click).values(click_rows[i : i + 500]))
        await session.commit()

    if cache is not None:
        for spec in _DEMO_LINKS:
            await cache.invalidate(spec["code"])

    logger.info(
        "Seeded demo account (%s): %d links, %d clicks",
        DEMO_EMAIL,
        len(_DEMO_LINKS),
        total_clicks,
    )
    return {"links": len(_DEMO_LINKS), "clicks": total_clicks}


async def _main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    engine, session_factory = create_engine_and_sessionmaker(settings)
    redis = create_redis_client(settings.effective_redis_url)
    try:
        cache = LinkCache(redis, enabled=settings.cache_enabled)
        stats = await seed_demo_data(session_factory, cache=cache)
        print(f"Seeded demo account: {stats}")
    finally:
        await redis.aclose()
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_main())
