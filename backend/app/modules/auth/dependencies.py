from __future__ import annotations

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import decode_access_token
from app.db.session import get_db_session
from app.modules.auth.models import User
from app.modules.auth.service import get_user_by_id

_bearer = HTTPBearer(auto_error=False)


def _get_settings_from_request(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


async def _resolve_user_from_token(
    token: str,
    settings: Settings,
    session: AsyncSession,
) -> User:
    try:
        payload = decode_access_token(token, settings)
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise AppError(
            status_code=401,
            code="INVALID_TOKEN",
            message="Your session has expired or is invalid. Please sign in again.",
        ) from exc

    user = await get_user_by_id(session, user_id)
    if user is None:
        raise AppError(
            status_code=401,
            code="INVALID_TOKEN",
            message="Your session has expired or is invalid. Please sign in again.",
        )
    return user


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    session: AsyncSession = Depends(get_db_session),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(
            status_code=401,
            code="AUTH_REQUIRED",
            message="Authentication is required to access this resource.",
        )
    settings = _get_settings_from_request(request)
    return await _resolve_user_from_token(credentials.credentials, settings, session)


async def get_optional_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    session: AsyncSession = Depends(get_db_session),
) -> User | None:
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    settings = _get_settings_from_request(request)
    return await _resolve_user_from_token(credentials.credentials, settings, session)
