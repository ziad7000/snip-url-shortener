from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.security import create_access_token
from app.db.session import get_db_session
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.auth.schemas import AuthResponse, LoginRequest, RegisterRequest, UserResponse
from app.modules.auth.service import authenticate_user, register_user
from app.services.rate_limiter import client_ip_identifier, enforce_rate_limit

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> AuthResponse:
    user = await register_user(session, email=payload.email, password=payload.password)
    settings: Settings = request.app.state.settings
    token, expires_in = create_access_token(user_id=user.id, email=user.email, settings=settings)
    return AuthResponse(
        access_token=token,
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.post("/login", response_model=AuthResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_db_session),
) -> AuthResponse:
    settings: Settings = request.app.state.settings
    await enforce_rate_limit(
        request,
        bucket="auth_login",
        identifier=client_ip_identifier(request, settings),
        limit=settings.rate_limit_login_per_min,
        response=response,
    )
    user = await authenticate_user(session, email=payload.email, password=payload.password)
    token, expires_in = create_access_token(user_id=user.id, email=user.email, settings=settings)
    return AuthResponse(
        access_token=token,
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.get("/me", response_model=UserResponse)
async def me(current_user: User = Depends(get_current_user)) -> UserResponse:
    return UserResponse.model_validate(current_user)
