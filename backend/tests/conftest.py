from __future__ import annotations

import os
from collections.abc import AsyncIterator, Iterator

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from testcontainers.postgres import PostgresContainer
from testcontainers.redis import RedisContainer

from app.core.config import Settings
from app.main import create_app


@pytest.fixture(scope="session")
def test_services() -> Iterator[tuple[str, str]]:
    """Provide real Postgres and Redis URLs from CI env or Testcontainers."""
    db_url = os.environ.get("TEST_DATABASE_URL")
    redis_url = os.environ.get("TEST_REDIS_URL")
    if db_url and redis_url:
        yield db_url, redis_url
        return

    with (
        PostgresContainer("postgres:17-alpine") as pg,
        RedisContainer("redis:7-alpine") as redis,
    ):
        pg_url = pg.get_connection_url().replace("postgresql+psycopg2://", "postgresql+asyncpg://")
        if pg_url.startswith("postgresql://"):
            pg_url = pg_url.replace("postgresql://", "postgresql+asyncpg://", 1)
        r_host = redis.get_container_host_ip()
        r_port = redis.get_exposed_port(6379)
        yield pg_url, f"redis://{r_host}:{r_port}/0"


@pytest.fixture(scope="session")
def test_settings(test_services: tuple[str, str]) -> Settings:
    db_url, redis_url = test_services
    return Settings(
        environment="test",
        database_url=db_url,
        redis_url=redis_url,
        jwt_secret="test-jwt-secret-key-for-automated-tests",
        ip_hash_salt="test-ip-hash-salt-for-automated-tests",
        cron_secret="test-cron-secret",
        base_url="http://testserver",
        frontend_dist_dir="/nonexistent-dist",
    )


@pytest_asyncio.fixture(scope="session")
async def app(test_settings: Settings) -> AsyncIterator[FastAPI]:
    application = create_app(test_settings)
    async with application.router.lifespan_context(application):
        yield application


@pytest_asyncio.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
