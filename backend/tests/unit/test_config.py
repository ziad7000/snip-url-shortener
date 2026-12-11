from __future__ import annotations

from app.core.config import Settings


def test_async_database_url_normalizes_neon_postgres_url() -> None:
    settings = Settings(
        database_url="postgresql://user:pass@ep-cool-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    )
    assert settings.async_database_url == (
        "postgresql+asyncpg://user:pass@ep-cool-pooler.us-east-1.aws.neon.tech/neondb"
    )
    assert settings.asyncpg_connect_args == {"ssl": "require", "statement_cache_size": 0}


def test_async_database_url_preserves_local_url() -> None:
    settings = Settings(
        database_url="postgresql+asyncpg://postgres:postgres@localhost:5433/url_shortener"
    )
    assert (
        settings.async_database_url
        == "postgresql+asyncpg://postgres:postgres@localhost:5433/url_shortener"
    )
    assert settings.asyncpg_connect_args == {}
