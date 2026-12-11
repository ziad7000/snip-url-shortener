"""Standalone background worker entrypoint (used by Docker Compose).

Continuously drains click events from the Redis Stream into PostgreSQL in batches.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import signal

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import create_engine_and_sessionmaker
from app.services.click_pipeline import flush_clicks
from app.services.redis_client import create_redis_client

logger = logging.getLogger("app.worker")


async def run_worker() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)

    engine, session_factory = create_engine_and_sessionmaker(settings)
    redis = create_redis_client(settings.redis_url)
    consumer_name = f"worker-{os.getpid()}"
    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop_event.set)

    logger.info("Click worker started (consumer=%s)", consumer_name)
    try:
        while not stop_event.is_set():
            flushed = await flush_clicks(
                redis,
                session_factory,
                consumer_name=consumer_name,
            )
            if flushed > 0:
                logger.info("Flushed %d click events", flushed)
                continue
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop_event.wait(), timeout=0.5)
    finally:
        # Final drain before exiting so queued events are not left behind on graceful shutdown.
        with contextlib.suppress(Exception):
            await flush_clicks(redis, session_factory, consumer_name=consumer_name)
        await redis.aclose()
        await engine.dispose()
        logger.info("Click worker stopped")


if __name__ == "__main__":
    asyncio.run(run_worker())
