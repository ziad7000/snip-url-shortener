from __future__ import annotations

import html
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import error_payload
from app.db.session import get_db_session
from app.modules.links.models import Link
from app.services.cache import CachedLink, LinkCache
from app.services.click_pipeline import make_click_event, record_click_background
from app.services.client_info import (
    extract_client_ip,
    extract_country,
    extract_referrer,
    hash_ip,
)
from app.services.rate_limiter import client_ip_identifier, enforce_rate_limit

router = APIRouter(tags=["redirect"])


def _prefers_html(request: Request) -> bool:
    accept = (request.headers.get("accept") or "").lower()
    if "text/html" not in accept:
        return False
    # If an API client explicitly lists application/json before text/html, honor JSON.
    json_idx = accept.find("application/json")
    html_idx = accept.find("text/html")
    return json_idx == -1 or html_idx < json_idx


def _resolve_index_html(settings: Settings) -> Path | None:
    dist_path = Path(settings.frontend_dist_dir)
    if not dist_path.is_absolute():
        dist_path = (Path(__file__).resolve().parent.parent.parent.parent / dist_path).resolve()
    index_file = dist_path / "index.html"
    return index_file if index_file.is_file() else None


def _render_status_response(
    request: Request,
    *,
    status_code: int,
    error_code: str,
    message: str,
    link_status: str,
    short_code: str,
) -> Response:
    if not _prefers_html(request):
        return JSONResponse(
            status_code=status_code,
            content=error_payload(error_code, message),
        )

    settings: Settings = request.app.state.settings
    safe_code = html.escape(short_code, quote=True)
    meta_tag = f'<meta name="link-status" content="{link_status}" data-code="{safe_code}" />'

    index_file = _resolve_index_html(settings)
    if index_file is not None:
        raw_html = index_file.read_text(encoding="utf-8")
        if "</head>" in raw_html:
            rendered = raw_html.replace("</head>", f"  {meta_tag}\n  </head>", 1)
        else:
            rendered = f"{meta_tag}{raw_html}"
        return HTMLResponse(content=rendered, status_code=status_code)

    fallback_title = "Link expired" if status_code == 410 else "Link not found"
    fallback_html = (
        "<!doctype html>"
        '<html lang="en">'
        f"<head><meta charset='UTF-8'>{meta_tag}<title>{fallback_title}</title></head>"
        f"<body><main><h1>{fallback_title}</h1><p>{html.escape(message)}</p>"
        '<a href="/">Back to home</a></main></body></html>'
    )
    return HTMLResponse(content=fallback_html, status_code=status_code)


@router.get("/{code}", include_in_schema=True)
async def redirect_short_link(
    code: str,
    request: Request,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    settings: Settings = request.app.state.settings
    rl_headers = await enforce_rate_limit(
        request,
        bucket="redirect",
        identifier=client_ip_identifier(request, settings),
        limit=settings.rate_limit_redirect_per_min,
    )
    cache = LinkCache(request.app.state.redis, enabled=settings.cache_enabled)

    cache_header = "BYPASS"
    cached_link: CachedLink | None = None

    if settings.cache_enabled:
        hit, cached_link = await cache.get(code)
        cache_header = "HIT" if hit else "MISS"
    else:
        hit = False

    if not hit:
        row = await session.execute(
            select(Link.id, Link.target_url, Link.expires_at, Link.is_active).where(
                Link.code == code
            )
        )
        record = row.first()
        if record is None:
            await cache.set_not_found(code)
            response = _render_status_response(
                request,
                status_code=404,
                error_code="LINK_NOT_FOUND",
                message=f"Short link '{code}' does not exist.",
                link_status="not_found",
                short_code=code,
            )
            response.headers["X-Cache"] = cache_header
            return response

        cached_link = CachedLink(
            id=int(record.id),
            target_url=str(record.target_url),
            expires_at=record.expires_at,
            is_active=bool(record.is_active),
        )
        await cache.set_link(code, cached_link)

    if cached_link is None:
        response = _render_status_response(
            request,
            status_code=404,
            error_code="LINK_NOT_FOUND",
            message=f"Short link '{code}' does not exist.",
            link_status="not_found",
            short_code=code,
        )
        response.headers["X-Cache"] = cache_header
        return response

    now = datetime.now(UTC)
    if not cached_link.is_active or (
        cached_link.expires_at is not None and cached_link.expires_at <= now
    ):
        response = _render_status_response(
            request,
            status_code=410,
            error_code="LINK_EXPIRED",
            message=f"Short link '{code}' is no longer active.",
            link_status="expired",
            short_code=code,
        )
        response.headers["X-Cache"] = cache_header
        return response

    client_ip = extract_client_ip(request, trust_proxy_headers=settings.trust_proxy_headers)
    event = make_click_event(
        link_id=cached_link.id,
        referrer=extract_referrer(request),
        user_agent=request.headers.get("user-agent"),
        country=extract_country(request, settings=settings),
        ip_hash=hash_ip(client_ip, salt=settings.ip_hash_salt),
        now=now,
    )
    background_tasks.add_task(
        record_click_background,
        redis=request.app.state.redis,
        session_factory=request.app.state.session_factory,
        event=event,
        flush_immediately=settings.serverless_flush_on_redirect,
    )

    redirect = RedirectResponse(url=cached_link.target_url, status_code=302)
    redirect.headers["Cache-Control"] = "no-store"
    redirect.headers["X-Cache"] = cache_header
    for header_name, header_val in rl_headers.items():
        redirect.headers[header_name] = header_val
    return redirect
