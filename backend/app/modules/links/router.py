from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.db.session import get_db_session
from app.modules.auth.dependencies import get_current_user, get_optional_current_user
from app.modules.auth.models import User
from app.modules.links.schemas import (
    AliasCheckResponse,
    LinkCreateRequest,
    LinkListResponse,
    LinkResponse,
    LinkSortOption,
    LinkStatusFilter,
    LinkUpdateRequest,
)
from app.modules.links.service import (
    check_alias_availability,
    create_link,
    delete_owned_link,
    get_owned_link,
    list_user_links,
    serialize_link,
    update_owned_link,
)
from app.services.cache import LinkCache
from app.services.rate_limiter import client_ip_identifier, enforce_rate_limit

router = APIRouter(prefix="/links", tags=["links"])


def _base_url(request: Request) -> str:
    settings: Settings = request.app.state.settings
    return settings.base_url


def _cache(request: Request) -> LinkCache:
    settings: Settings = request.app.state.settings
    return LinkCache(request.app.state.redis, enabled=settings.cache_enabled)


@router.post("", response_model=LinkResponse, status_code=status.HTTP_201_CREATED)
async def create_link_endpoint(
    payload: LinkCreateRequest,
    request: Request,
    response: Response,
    user: User | None = Depends(get_optional_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> LinkResponse:
    settings: Settings = request.app.state.settings
    if user is not None:
        await enforce_rate_limit(
            request,
            bucket="links_create_auth",
            identifier=f"user:{user.id}",
            limit=settings.rate_limit_create_auth_per_min,
            response=response,
        )
    else:
        await enforce_rate_limit(
            request,
            bucket="links_create_anon",
            identifier=client_ip_identifier(request, settings),
            limit=settings.rate_limit_create_anon_per_min,
            response=response,
        )

    base_url = settings.base_url
    link = await create_link(session, payload=payload, user=user, base_url=base_url)
    # Clear any negative-cache sentinel in case this alias was probed before creation.
    await _cache(request).invalidate(link.code)
    return serialize_link(link, base_url=base_url)


@router.get("", response_model=LinkListResponse)
async def list_links_endpoint(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=200),
    status_filter: LinkStatusFilter = Query(default="all", alias="status"),
    sort: LinkSortOption = Query(default="created_desc"),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> LinkListResponse:
    return await list_user_links(
        session,
        user=user,
        base_url=_base_url(request),
        page=page,
        page_size=page_size,
        search=search,
        status_filter=status_filter,
        sort=sort,
    )


@router.get("/check-alias", response_model=AliasCheckResponse)
async def check_alias_endpoint(
    alias: str = Query(min_length=1, max_length=64),
    _user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> AliasCheckResponse:
    return await check_alias_availability(session, alias=alias)


@router.get("/{code}", response_model=LinkResponse)
async def get_link_endpoint(
    code: str,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> LinkResponse:
    link = await get_owned_link(session, code=code, user=user)
    return serialize_link(link, base_url=_base_url(request))


@router.patch("/{code}", response_model=LinkResponse)
async def update_link_endpoint(
    code: str,
    payload: LinkUpdateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> LinkResponse:
    base_url = _base_url(request)
    link = await update_owned_link(
        session,
        code=code,
        user=user,
        payload=payload,
        base_url=base_url,
    )
    await _cache(request).invalidate(code)
    return serialize_link(link, base_url=base_url)


@router.delete("/{code}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_link_endpoint(
    code: str,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    await delete_owned_link(session, code=code, user=user)
    await _cache(request).invalidate(code)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
