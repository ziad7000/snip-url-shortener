from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient


async def _register_and_headers(client: AsyncClient, email: str) -> dict[str, str]:
    res = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "strongpassword123"},
    )
    assert res.status_code == 201
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_anonymous_link_creation_and_custom_alias_restriction(client: AsyncClient) -> None:
    res = await client.post(
        "/api/v1/links",
        json={"target_url": "https://github.com/ziad7000"},
    )
    assert res.status_code == 201
    body = res.json()
    assert len(body["code"]) == 7
    assert body["short_url"] == f"http://testserver/{body['code']}"
    assert body["user_id"] is None
    assert body["is_active"] is True
    assert body["is_expired"] is False
    assert body["click_count"] == 0

    # Anonymous users cannot claim custom aliases.
    custom_res = await client.post(
        "/api/v1/links",
        json={"target_url": "https://github.com/ziad7000", "custom_alias": "my-custom"},
    )
    assert custom_res.status_code == 401
    assert custom_res.json()["error"]["code"] == "AUTH_REQUIRED"


@pytest.mark.asyncio
async def test_authenticated_crud_search_filter_sort_and_ownership(client: AsyncClient) -> None:
    alice = await _register_and_headers(client, "alice@example.org")
    bob = await _register_and_headers(client, "bob@example.org")

    future = (datetime.now(UTC) + timedelta(days=7)).isoformat()
    created = await client.post(
        "/api/v1/links",
        headers=alice,
        json={
            "target_url": "https://fastapi.tiangolo.com/tutorial/",
            "custom_alias": "fastapi-docs",
            "title": "FastAPI Docs",
            "expires_at": future,
        },
    )
    assert created.status_code == 201
    data = created.json()
    assert data["code"] == "fastapi-docs"
    assert data["title"] == "FastAPI Docs"
    assert data["user_id"] is not None

    # Duplicate alias returns 409; reserved alias returns 422.
    dup = await client.post(
        "/api/v1/links",
        headers=bob,
        json={"target_url": "https://python.org", "custom_alias": "fastapi-docs"},
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "ALIAS_TAKEN"

    reserved = await client.post(
        "/api/v1/links",
        headers=alice,
        json={"target_url": "https://python.org", "custom_alias": "dashboard"},
    )
    assert reserved.status_code == 422
    assert reserved.json()["error"]["code"] == "INVALID_ALIAS"

    # Live alias availability check.
    taken_check = await client.get(
        "/api/v1/links/check-alias", headers=alice, params={"alias": "fastapi-docs"}
    )
    assert taken_check.status_code == 200
    assert taken_check.json()["available"] is False

    free_check = await client.get(
        "/api/v1/links/check-alias", headers=alice, params={"alias": "free-alias"}
    )
    assert free_check.status_code == 200
    assert free_check.json()["available"] is True

    # Create a second link for Alice so we can test search, filter, sort, pagination.
    second = await client.post(
        "/api/v1/links",
        headers=alice,
        json={"target_url": "https://react.dev/", "title": "React Home"},
    )
    assert second.status_code == 201
    second_code = second.json()["code"]

    # Ownership enforcement: Bob cannot view, patch, or delete Alice's link.
    assert (await client.get("/api/v1/links/fastapi-docs", headers=bob)).status_code == 403
    assert (
        await client.patch("/api/v1/links/fastapi-docs", headers=bob, json={"title": "Hijack"})
    ).status_code == 403
    assert (await client.delete("/api/v1/links/fastapi-docs", headers=bob)).status_code == 403

    # Patch title, target_url, clear expires_at, disable link.
    patched = await client.patch(
        "/api/v1/links/fastapi-docs",
        headers=alice,
        json={"title": "FastAPI Reference", "expires_at": None, "is_active": False},
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "FastAPI Reference"
    assert patched.json()["expires_at"] is None
    assert patched.json()["is_active"] is False

    # List with search and status filters.
    search_res = await client.get("/api/v1/links", headers=alice, params={"search": "react"})
    assert search_res.status_code == 200
    assert search_res.json()["total"] == 1
    assert search_res.json()["items"][0]["code"] == second_code

    disabled_res = await client.get("/api/v1/links", headers=alice, params={"status": "disabled"})
    assert disabled_res.json()["total"] == 1
    assert disabled_res.json()["items"][0]["code"] == "fastapi-docs"

    active_res = await client.get(
        "/api/v1/links", headers=alice, params={"status": "active", "page_size": 1, "page": 1}
    )
    assert active_res.json()["total"] == 1
    assert active_res.json()["items"][0]["code"] == second_code

    # Delete link.
    deleted = await client.delete("/api/v1/links/fastapi-docs", headers=alice)
    assert deleted.status_code == 204
    assert (await client.get("/api/v1/links/fastapi-docs", headers=alice)).status_code == 404


@pytest.mark.asyncio
async def test_rejects_past_expiry_and_unsafe_urls(client: AsyncClient) -> None:
    past = (datetime.now(UTC) - timedelta(minutes=5)).isoformat()
    res = await client.post(
        "/api/v1/links",
        json={"target_url": "https://example.org", "expires_at": past},
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "INVALID_EXPIRY"

    ssrf = await client.post(
        "/api/v1/links",
        json={"target_url": "http://127.0.0.1:8000/health"},
    )
    assert ssrf.status_code == 422
    assert ssrf.json()["error"]["code"] == "INVALID_URL"

    own_domain = await client.post(
        "/api/v1/links",
        json={"target_url": "http://testserver/abc1234"},
    )
    assert own_domain.status_code == 422
    assert own_domain.json()["error"]["code"] == "INVALID_URL"
