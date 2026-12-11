from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import AsyncClient

from app.core.security import create_access_token


@pytest.mark.asyncio
async def test_register_login_and_me_flow(client: AsyncClient) -> None:
    reg = await client.post(
        "/api/v1/auth/register",
        json={"email": "  Alice@Example.Org ", "password": "strongpassword123"},
    )
    assert reg.status_code == 201
    reg_body = reg.json()
    assert reg_body["token_type"] == "bearer"
    assert reg_body["expires_in"] == 900
    assert reg_body["user"]["email"] == "alice@example.org"
    assert "password_hash" not in reg_body["user"]

    me_res = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {reg_body['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "alice@example.org"

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "ALICE@example.org", "password": "strongpassword123"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["user"]["id"] == reg_body["user"]["id"]


@pytest.mark.asyncio
async def test_register_duplicate_email_returns_409(client: AsyncClient) -> None:
    payload = {"email": "dup@example.org", "password": "strongpassword123"}
    first = await client.post("/api/v1/auth/register", json=payload)
    assert first.status_code == 201

    second = await client.post("/api/v1/auth/register", json=payload)
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "EMAIL_ALREADY_REGISTERED"


@pytest.mark.asyncio
async def test_register_rejects_short_password_and_bad_email(client: AsyncClient) -> None:
    bad_pw = await client.post(
        "/api/v1/auth/register",
        json={"email": "short@example.org", "password": "123"},
    )
    assert bad_pw.status_code == 422
    assert bad_pw.json()["error"]["code"] == "VALIDATION_ERROR"

    bad_email = await client.post(
        "/api/v1/auth/register",
        json={"email": "not-an-email", "password": "strongpassword123"},
    )
    assert bad_email.status_code == 422


@pytest.mark.asyncio
async def test_login_invalid_credentials_return_401(client: AsyncClient) -> None:
    await client.post(
        "/api/v1/auth/register",
        json={"email": "user@example.org", "password": "strongpassword123"},
    )

    wrong_pw = await client.post(
        "/api/v1/auth/login",
        json={"email": "user@example.org", "password": "wrongpassword"},
    )
    assert wrong_pw.status_code == 401
    assert wrong_pw.json()["error"]["code"] == "INVALID_CREDENTIALS"

    unknown_user = await client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.org", "password": "strongpassword123"},
    )
    assert unknown_user.status_code == 401
    assert unknown_user.json()["error"]["code"] == "INVALID_CREDENTIALS"


@pytest.mark.asyncio
async def test_me_requires_valid_non_expired_token(client: AsyncClient, app: FastAPI) -> None:
    missing = await client.get("/api/v1/auth/me")
    assert missing.status_code == 401
    assert missing.json()["error"]["code"] == "AUTH_REQUIRED"

    bad = await client.get("/api/v1/auth/me", headers={"Authorization": "Bearer garbage.token"})
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "INVALID_TOKEN"

    reg = await client.post(
        "/api/v1/auth/register",
        json={"email": "exp@example.org", "password": "strongpassword123"},
    )
    user_id = reg.json()["user"]["id"]
    expired_token, _ = create_access_token(
        user_id=user_id,
        email="exp@example.org",
        settings=app.state.settings,
        now=datetime.now(UTC) - timedelta(hours=1),
    )
    expired = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {expired_token}"}
    )
    assert expired.status_code == 401
    assert expired.json()["error"]["code"] == "INVALID_TOKEN"
