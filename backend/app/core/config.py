from __future__ import annotations

from functools import lru_cache
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "url-shortener"
    environment: str = "development"
    base_url: str = "http://localhost:8000"
    log_level: str = "INFO"

    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5433/url_shortener"
    database_pool_size: int = 5
    database_max_overflow: int = 10
    database_disable_statement_cache: bool = False

    redis_url: str = "redis://localhost:6380/0"
    kv_url: str | None = None

    jwt_secret: str = "dev-only-jwt-secret-change-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 15
    ip_hash_salt: str = "dev-only-ip-hash-salt-change-in-production"
    cron_secret: str = "dev-only-cron-secret-change-in-production"

    cache_enabled: bool = True
    rate_limit_enabled: bool = True
    serverless_flush_on_redirect: bool = False
    trust_proxy_headers: bool = False
    country_headers: str = "x-vercel-ip-country,cf-ipcountry"
    cors_origins: str = "http://localhost:5173"

    # Rate limits (requests per minute)
    rate_limit_create_auth_per_min: int = 30
    rate_limit_create_anon_per_min: int = 5
    rate_limit_redirect_per_min: int = 600
    rate_limit_login_per_min: int = 10

    frontend_dist_dir: str = Field(default="../frontend/dist")

    @property
    def effective_redis_url(self) -> str:
        if self.redis_url and self.redis_url != "redis://localhost:6380/0":
            return self.redis_url
        if self.kv_url:
            return self.kv_url
        return self.redis_url

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def country_header_list(self) -> list[str]:
        return [h.strip().lower() for h in self.country_headers.split(",") if h.strip()]

    @property
    def async_database_url(self) -> str:
        """Normalize postgres:// or postgresql:// URLs for SQLAlchemy + asyncpg."""
        raw = self.database_url.strip()
        if raw.startswith("postgres://"):
            raw = "postgresql+asyncpg://" + raw[len("postgres://") :]
        elif raw.startswith("postgresql://"):
            raw = "postgresql+asyncpg://" + raw[len("postgresql://") :]

        parsed = urlparse(raw)
        # asyncpg does not accept libpq query parameters like sslmode or channel_binding.
        filtered_params = [
            (k, v)
            for k, v in parse_qsl(parsed.query, keep_blank_values=True)
            if k.lower() not in {"sslmode", "channel_binding"}
        ]
        return urlunparse(parsed._replace(query=urlencode(filtered_params)))

    @property
    def asyncpg_connect_args(self) -> dict[str, Any]:
        args: dict[str, Any] = {}
        parsed = urlparse(self.database_url)
        params = dict(parse_qsl(parsed.query))
        if params.get("sslmode") in {"require", "verify-ca", "verify-full"}:
            args["ssl"] = "require"
        if self.database_disable_statement_cache or "pooler" in (parsed.hostname or ""):
            args["statement_cache_size"] = 0
        return args


@lru_cache
def get_settings() -> Settings:
    return Settings()
