from __future__ import annotations

import logging
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError, ResponseError
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.analytics.models import Click
from app.modules.links.models import Link
from app.services.user_agent import parse_user_agent

logger = logging.getLogger(__name__)

CLICK_STREAM_KEY = "clicks:stream"
CLICK_CONSUMER_GROUP = "clicks:writers"
CLICK_FLUSH_LOCK_KEY = "clicks:flush:lock"


@dataclass(frozen=True, slots=True)
class ClickEvent:
    link_id: int
    clicked_at: datetime
    referrer: str | None
    user_agent: str | None
    country: str | None
    ip_hash: str


def _build_click_row(event: ClickEvent, *, event_id: str) -> dict[str, Any]:
    parsed = parse_user_agent(event.user_agent)
    return {
        "event_id": event_id[:64],
        "link_id": event.link_id,
        "clicked_at": event.clicked_at,
        "referrer": event.referrer[:512] if event.referrer else None,
        "user_agent": event.user_agent[:512] if event.user_agent else None,
        "browser": parsed.browser,
        "os": parsed.os,
        "device_type": parsed.device_type,
        "country": event.country[:8] if event.country else None,
        "ip_hash": event.ip_hash,
    }


async def ensure_consumer_group(redis: Redis) -> None:
    try:
        await redis.xgroup_create(
            name=CLICK_STREAM_KEY,
            groupname=CLICK_CONSUMER_GROUP,
            id="0",
            mkstream=True,
        )
    except ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise


async def enqueue_click(
    redis: Redis,
    session_factory: async_sessionmaker[AsyncSession],
    event: ClickEvent,
) -> bool:
    """Push a click onto the Redis Stream, degrading to a direct DB insert if Redis is down.

    Returns True if enqueued to Redis, False if written directly via fallback.
    """
    fields: dict[Any, Any] = {
        "link_id": str(event.link_id),
        "clicked_at": event.clicked_at.isoformat(),
        "referrer": event.referrer or "",
        "user_agent": (event.user_agent or "")[:512],
        "country": event.country or "",
        "ip_hash": event.ip_hash,
    }
    try:
        await redis.xadd(
            CLICK_STREAM_KEY,
            fields,
            maxlen=100_000,
            approximate=True,
        )
        return True
    except RedisError:
        logger.warning(
            "Redis unavailable while enqueueing click for link_id=%s; writing directly to Postgres",
            event.link_id,
            exc_info=True,
        )
        await persist_click_rows(
            session_factory,
            [_build_click_row(event, event_id=f"direct-{uuid.uuid4().hex}")],
        )
        return False


async def persist_click_rows(
    session_factory: async_sessionmaker[AsyncSession],
    rows: list[dict[str, Any]],
) -> int:
    """Idempotently insert click rows and increment links.click_count for newly inserted rows."""
    if not rows:
        return 0

    async with session_factory() as session:
        candidate_ids = {int(r["link_id"]) for r in rows}
        existing_result = await session.scalars(select(Link.id).where(Link.id.in_(candidate_ids)))
        existing_ids = set(existing_result.all())
        valid_rows = [r for r in rows if int(r["link_id"]) in existing_ids]
        if not valid_rows:
            return 0

        stmt = (
            pg_insert(Click)
            .values(valid_rows)
            .on_conflict_do_nothing(index_elements=["event_id"])
            .returning(Click.link_id)
        )
        inserted_result = await session.execute(stmt)
        inserted_link_ids = [int(row[0]) for row in inserted_result.all()]

        counts = Counter(inserted_link_ids)
        for link_id, delta in counts.items():
            await session.execute(
                update(Link).where(Link.id == link_id).values(click_count=Link.click_count + delta)
            )
        await session.commit()
        return len(inserted_link_ids)


def _decode_stream_entry(stream_id: str, data: dict[str, str]) -> dict[str, Any] | None:
    try:
        event = ClickEvent(
            link_id=int(data["link_id"]),
            clicked_at=datetime.fromisoformat(data["clicked_at"]),
            referrer=data.get("referrer") or None,
            user_agent=data.get("user_agent") or None,
            country=data.get("country") or None,
            ip_hash=data["ip_hash"],
        )
    except (KeyError, ValueError):
        logger.warning("Skipping malformed click stream entry id=%s", stream_id)
        return None
    return _build_click_row(event, event_id=stream_id)


def _extract_stream_entries(response: Any) -> list[tuple[str, dict[str, str]]]:
    """Normalize RESP2 (list of [stream, entries]) and RESP3 (dict) XREADGROUP payloads."""
    if not response:
        return []
    if isinstance(response, dict):
        result: list[tuple[str, dict[str, str]]] = []
        for stream_batches in response.values():
            for batch in stream_batches:
                result.extend(batch)
        return result
    raw_entries: list[tuple[str, dict[str, str]]] = response[0][1]
    return raw_entries


async def flush_clicks(
    redis: Redis,
    session_factory: async_sessionmaker[AsyncSession],
    *,
    consumer_name: str = "worker-1",
    batch_size: int = 200,
    max_batches: int = 10,
) -> int:
    """Drain click events from the Redis Stream into PostgreSQL in idempotent batches."""
    try:
        await ensure_consumer_group(redis)
    except RedisError:
        logger.warning("Redis unavailable while flushing clicks", exc_info=True)
        return 0

    total_inserted = 0

    # Drain any previously delivered pending entries for this consumer first, then new entries.
    for stream_cursor in ("0", ">"):
        batches_processed = 0
        while batches_processed < max_batches:
            try:
                response: Any = await redis.xreadgroup(
                    groupname=CLICK_CONSUMER_GROUP,
                    consumername=consumer_name,
                    streams={CLICK_STREAM_KEY: stream_cursor},
                    count=batch_size,
                )
            except RedisError:
                logger.warning("Redis unavailable during XREADGROUP", exc_info=True)
                return total_inserted

            entries = _extract_stream_entries(response)
            if not entries:
                break

            rows: list[dict[str, Any]] = []
            entry_ids: list[str] = []
            for stream_id, raw_fields in entries:
                entry_ids.append(stream_id)
                decoded = _decode_stream_entry(stream_id, raw_fields)
                if decoded is not None:
                    rows.append(decoded)

            inserted = await persist_click_rows(session_factory, rows)
            total_inserted += inserted

            try:
                await redis.xack(CLICK_STREAM_KEY, CLICK_CONSUMER_GROUP, *entry_ids)
                await redis.xdel(CLICK_STREAM_KEY, *entry_ids)
            except RedisError:
                logger.warning("Redis error while acknowledging flushed clicks", exc_info=True)

            batches_processed += 1
            if len(entries) < batch_size:
                break

    return total_inserted


async def try_flush_clicks_with_lock(
    redis: Redis,
    session_factory: async_sessionmaker[AsyncSession],
    *,
    consumer_name: str = "serverless-flusher",
    lock_ttl_seconds: int = 5,
) -> int:
    """Acquire a short-lived Redis lock and flush pending clicks (serverless-safe)."""
    try:
        acquired = await redis.set(
            CLICK_FLUSH_LOCK_KEY, consumer_name, nx=True, ex=lock_ttl_seconds
        )
    except RedisError:
        logger.warning("Redis unavailable while acquiring click flush lock", exc_info=True)
        return 0

    if not acquired:
        return 0

    return await flush_clicks(redis, session_factory, consumer_name=consumer_name)


async def record_click_background(
    *,
    redis: Redis,
    session_factory: async_sessionmaker[AsyncSession],
    event: ClickEvent,
    flush_immediately: bool = False,
) -> None:
    """Post-response task executed after the 302 redirect has been dispatched."""
    try:
        enqueued = await enqueue_click(redis, session_factory, event)
        if enqueued and flush_immediately:
            await try_flush_clicks_with_lock(redis, session_factory)
    except Exception:
        logger.exception("Background click recording failed for link_id=%s", event.link_id)


def make_click_event(
    *,
    link_id: int,
    referrer: str | None,
    user_agent: str | None,
    country: str | None,
    ip_hash: str,
    now: datetime | None = None,
) -> ClickEvent:
    return ClickEvent(
        link_id=link_id,
        clicked_at=now or datetime.now(UTC),
        referrer=referrer,
        user_agent=user_agent,
        country=country,
        ip_hash=ip_hash,
    )
