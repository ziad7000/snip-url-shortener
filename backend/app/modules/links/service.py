from __future__ import annotations

import math
from datetime import UTC, datetime

from sqlalchemy import asc, desc, func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.modules.auth.models import User
from app.modules.links.models import Link
from app.modules.links.schemas import (
    AliasCheckResponse,
    LinkCreateRequest,
    LinkListResponse,
    LinkResponse,
    LinkSortOption,
    LinkStatusFilter,
    LinkUpdateRequest,
)
from app.services.short_code import encode_id, validate_custom_alias
from app.services.url_validator import validate_and_normalize_target_url


def serialize_link(link: Link, *, base_url: str, now: datetime | None = None) -> LinkResponse:
    current = now or datetime.now(UTC)
    is_expired = link.expires_at is not None and link.expires_at <= current
    return LinkResponse(
        id=link.id,
        code=link.code,
        short_url=f"{base_url.rstrip('/')}/{link.code}",
        target_url=link.target_url,
        title=link.title,
        user_id=link.user_id,
        created_at=link.created_at,
        expires_at=link.expires_at,
        is_active=link.is_active,
        is_expired=is_expired,
        click_count=link.click_count,
    )


def _validate_target_or_raise(target_url: str, *, base_url: str) -> str:
    try:
        return validate_and_normalize_target_url(target_url, base_url=base_url)
    except ValueError as exc:
        raise AppError(status_code=422, code="INVALID_URL", message=str(exc)) from exc


def _validate_future_expiry_or_raise(expires_at: datetime | None, now: datetime) -> None:
    if expires_at is not None and expires_at <= now:
        raise AppError(
            status_code=422,
            code="INVALID_EXPIRY",
            message="Expiration date must be in the future.",
        )


async def create_link(
    session: AsyncSession,
    *,
    payload: LinkCreateRequest,
    user: User | None,
    base_url: str,
) -> Link:
    now = datetime.now(UTC)
    normalized_url = _validate_target_or_raise(payload.target_url, base_url=base_url)
    _validate_future_expiry_or_raise(payload.expires_at, now)

    if payload.custom_alias is not None:
        if user is None:
            raise AppError(
                status_code=401,
                code="AUTH_REQUIRED",
                message="Sign in to create a link with a custom alias.",
            )
        valid, reason = validate_custom_alias(payload.custom_alias)
        if not valid:
            raise AppError(
                status_code=422,
                code="INVALID_ALIAS",
                message=reason or "Invalid custom alias.",
            )
        existing = await session.scalar(select(Link.id).where(Link.code == payload.custom_alias))
        if existing is not None:
            raise AppError(
                status_code=409,
                code="ALIAS_TAKEN",
                message=f"The alias '{payload.custom_alias}' is already in use.",
            )

        link = Link(
            code=payload.custom_alias,
            target_url=normalized_url,
            title=payload.title,
            user_id=user.id,
            expires_at=payload.expires_at,
        )
        session.add(link)
        try:
            await session.commit()
        except IntegrityError as exc:
            await session.rollback()
            raise AppError(
                status_code=409,
                code="ALIAS_TAKEN",
                message=f"The alias '{payload.custom_alias}' is already in use.",
            ) from exc
        await session.refresh(link)
        return link

    # Auto-generated code: reserve an ID from Postgres sequence and bijectively encode it.
    # Retry only in the rare case that the encoded code matches an existing custom alias.
    for _ in range(5):
        next_id_result = await session.execute(
            text("SELECT nextval(pg_get_serial_sequence('links', 'id'))")
        )
        row_id = int(next_id_result.scalar_one())
        code = encode_id(row_id)
        link = Link(
            id=row_id,
            code=code,
            target_url=normalized_url,
            title=payload.title,
            user_id=user.id if user is not None else None,
            expires_at=payload.expires_at,
        )
        session.add(link)
        try:
            await session.commit()
            await session.refresh(link)
            return link
        except IntegrityError:
            await session.rollback()

    raise AppError(
        status_code=500,
        code="CODE_GENERATION_FAILED",
        message="Unable to generate a unique short code. Please try again.",
    )


async def check_alias_availability(session: AsyncSession, *, alias: str) -> AliasCheckResponse:
    cleaned = alias.strip()
    valid, reason = validate_custom_alias(cleaned)
    if not valid:
        return AliasCheckResponse(alias=cleaned, available=False, reason=reason)
    existing = await session.scalar(select(Link.id).where(Link.code == cleaned))
    if existing is not None:
        return AliasCheckResponse(
            alias=cleaned,
            available=False,
            reason=f"'{cleaned}' is already taken.",
        )
    return AliasCheckResponse(alias=cleaned, available=True, reason=None)


async def list_user_links(
    session: AsyncSession,
    *,
    user: User,
    base_url: str,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    status_filter: LinkStatusFilter = "all",
    sort: LinkSortOption = "created_desc",
) -> LinkListResponse:
    now = datetime.now(UTC)
    conditions = [Link.user_id == user.id]

    if search:
        pattern = f"%{search.strip()}%"
        conditions.append(
            or_(
                Link.title.ilike(pattern),
                Link.target_url.ilike(pattern),
                Link.code.ilike(pattern),
            )
        )

    if status_filter == "active":
        conditions.append(Link.is_active.is_(True))
        conditions.append(or_(Link.expires_at.is_(None), Link.expires_at > now))
    elif status_filter == "expired":
        conditions.append(Link.expires_at.is_not(None))
        conditions.append(Link.expires_at <= now)
    elif status_filter == "disabled":
        conditions.append(Link.is_active.is_(False))

    count_stmt = select(func.count()).select_from(Link).where(*conditions)
    total = int(await session.scalar(count_stmt) or 0)

    order_map = {
        "created_desc": (desc(Link.created_at), desc(Link.id)),
        "created_asc": (asc(Link.created_at), asc(Link.id)),
        "clicks_desc": (desc(Link.click_count), desc(Link.created_at)),
        "clicks_asc": (asc(Link.click_count), desc(Link.created_at)),
    }
    order_clauses = order_map[sort]

    offset = (page - 1) * page_size
    stmt = select(Link).where(*conditions).order_by(*order_clauses).offset(offset).limit(page_size)
    rows = (await session.scalars(stmt)).all()

    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    return LinkListResponse(
        items=[serialize_link(link, base_url=base_url, now=now) for link in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


async def get_owned_link(session: AsyncSession, *, code: str, user: User) -> Link:
    link = await session.scalar(select(Link).where(Link.code == code))
    if link is None:
        raise AppError(
            status_code=404,
            code="LINK_NOT_FOUND",
            message=f"Short link '{code}' was not found.",
        )
    if link.user_id != user.id:
        raise AppError(
            status_code=403,
            code="FORBIDDEN",
            message="You do not have permission to access this link.",
        )
    return link


async def update_owned_link(
    session: AsyncSession,
    *,
    code: str,
    user: User,
    payload: LinkUpdateRequest,
    base_url: str,
) -> Link:
    link = await get_owned_link(session, code=code, user=user)
    now = datetime.now(UTC)
    fields = payload.model_fields_set

    if "target_url" in fields and payload.target_url is not None:
        link.target_url = _validate_target_or_raise(payload.target_url, base_url=base_url)

    if "title" in fields:
        link.title = payload.title

    if "expires_at" in fields:
        _validate_future_expiry_or_raise(payload.expires_at, now)
        link.expires_at = payload.expires_at

    if "is_active" in fields and payload.is_active is not None:
        link.is_active = payload.is_active

    await session.commit()
    await session.refresh(link)
    return link


async def delete_owned_link(session: AsyncSession, *, code: str, user: User) -> None:
    link = await get_owned_link(session, code=code, user=user)
    await session.delete(link)
    await session.commit()
