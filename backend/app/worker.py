"""Standalone background worker entrypoint (used by Docker Compose).

Milestone 5 wires the Redis Stream click consumer into this loop.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import signal

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import create_engine_and_sessionmaker
from app.services.redis_client import create_redis_client

logger = logging.getLogger("app.worker")


async def run_worker() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)

    engine, _session_factory = create_engine_and_sessionmaker(settings)
    redis = create_redis_client(settings.redis_url)
    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop_event.set)

    logger.info("Worker started")
    try:
        while not stop_event.is_set():
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop_event.wait(), timeout=5.0)
    finally:
        await redis.aclose()
        await engine.dispose()
        logger.info("Worker stopped")


if __name__ == "__main__":
    asyncio.run(run_worker())
