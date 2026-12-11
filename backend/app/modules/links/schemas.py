from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class LinkCreateRequest(BaseModel):
    target_url: str = Field(min_length=1, max_length=2048)
    custom_alias: str | None = Field(default=None, max_length=32)
    title: str | None = Field(default=None, max_length=120)
    expires_at: datetime | None = None

    @field_validator("custom_alias")
    @classmethod
    def clean_alias(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned if cleaned else None

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned if cleaned else None

    @field_validator("expires_at")
    @classmethod
    def ensure_utc_expiry(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class LinkUpdateRequest(BaseModel):
    target_url: str | None = Field(default=None, min_length=1, max_length=2048)
    title: str | None = Field(default=None, max_length=120)
    expires_at: datetime | None = None
    is_active: bool | None = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned if cleaned else None

    @field_validator("expires_at")
    @classmethod
    def ensure_utc_expiry(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class LinkResponse(BaseModel):
    id: int
    code: str
    short_url: str
    target_url: str
    title: str | None
    user_id: int | None
    created_at: datetime
    expires_at: datetime | None
    is_active: bool
    is_expired: bool
    click_count: int


class LinkListResponse(BaseModel):
    items: list[LinkResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class AliasCheckResponse(BaseModel):
    alias: str
    available: bool
    reason: str | None = None


LinkStatusFilter = Literal["all", "active", "expired", "disabled"]
LinkSortOption = Literal["created_desc", "created_asc", "clicks_desc", "clicks_asc"]
