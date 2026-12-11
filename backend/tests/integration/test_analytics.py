from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import update

from app.modules.analytics.models import Click
from app.modules.links.models import Link


async def _register(client: AsyncClient, email: str) -> dict[str, str]:
    res = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "strongpassword123"},
    )
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.mark.asyncio
async def test_link_analytics_time_series_breakdowns_and_ownership(
    client: AsyncClient, app: FastAPI
) -> None:
    alice = await _register(client, "alice@example.org")
    bob = await _register(client, "bob@example.org")

    created = await client.post(
        "/api/v1/links",
        headers=alice,
        json={"target_url": "https://github.com/ziad7000", "custom_alias": "gh-profile"},
    )
    assert created.status_code == 201
    link_id = created.json()["id"]

    # Generate 2 live redirects (these stay queued until analytics read flushes them).
    chrome_ua = (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    )
    safari_mobile_ua = (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
    )
    await client.get(
        "/gh-profile",
        headers={
            "User-Agent": chrome_ua,
            "Referer": "https://news.ycombinator.com/item?id=1",
            "X-Vercel-IP-Country": "US",
        },
        follow_redirects=False,
    )
    await client.get(
        "/gh-profile",
        headers={
            "User-Agent": safari_mobile_ua,
            "X-Vercel-IP-Country": "EG",
        },
        follow_redirects=False,
    )

    # Also seed one older click 3 days ago directly in Postgres to verify multi-day buckets.
    now = datetime.now(UTC)
    three_days_ago = now - timedelta(days=3)
    async with app.state.session_factory() as session:
        session.add(
            Click(
                event_id="seed-old-1",
                link_id=link_id,
                clicked_at=three_days_ago,
                referrer="github.com",
                user_agent=chrome_ua,
                browser="Chrome",
                os="Mac OS X",
                device_type="Desktop",
                country="US",
                ip_hash="b" * 64,
            )
        )
        await session.execute(
            update(Link).where(Link.id == link_id).values(click_count=Link.click_count + 1)
        )
        await session.commit()

    # Ownership check: Bob is rejected.
    assert (await client.get("/api/v1/links/gh-profile/analytics", headers=bob)).status_code == 403

    # Day interval (last 7 days): zero-filled buckets + breakdowns.
    from_str = (now - timedelta(days=6)).isoformat()
    to_str = (now + timedelta(minutes=1)).isoformat()
    res = await client.get(
        "/api/v1/links/gh-profile/analytics",
        headers=alice,
        params={"from": from_str, "to": to_str, "interval": "day"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["code"] == "gh-profile"
    assert body["interval"] == "day"
    assert body["total_clicks"] == 3
    assert body["all_time_clicks"] == 3
    assert body["unique_visitors"] == 2
    # 7 daily buckets (at least 7 zero-filled points) summing to 3.
    assert len(body["series"]) >= 7
    assert sum(p["clicks"] for p in body["series"]) == 3
    assert any(p["clicks"] == 0 for p in body["series"])

    ref_labels = {r["label"]: r["count"] for r in body["referrers"]}
    assert ref_labels == {"Direct": 1, "github.com": 1, "news.ycombinator.com": 1}

    countries = {c["label"]: c["count"] for c in body["countries"]}
    assert countries == {"US": 2, "EG": 1}

    devices = {d["label"]: d["count"] for d in body["devices"]}
    assert devices == {"Desktop": 2, "Mobile": 1}

    # Hour interval works too.
    hour_res = await client.get(
        "/api/v1/links/gh-profile/analytics",
        headers=alice,
        params={"interval": "hour"},
    )
    assert hour_res.status_code == 200
    assert len(hour_res.json()["series"]) >= 48
    assert hour_res.json()["total_clicks"] == 2

    # Invalid range (from > to) returns 422.
    bad_range = await client.get(
        "/api/v1/links/gh-profile/analytics",
        headers=alice,
        params={
            "from": (now + timedelta(days=2)).isoformat(),
            "to": now.isoformat(),
        },
    )
    assert bad_range.status_code == 422
    assert bad_range.json()["error"]["code"] == "INVALID_DATE_RANGE"


@pytest.mark.asyncio
async def test_analytics_summary_7_day_delta_and_top_links(
    client: AsyncClient, app: FastAPI
) -> None:
    alice = await _register(client, "summary@example.org")

    # Empty state for brand-new user.
    empty = await client.get("/api/v1/analytics/summary", headers=alice)
    assert empty.status_code == 200
    assert empty.json() == {
        "total_links": 0,
        "active_links": 0,
        "total_clicks": 0,
        "clicks_last_7_days": 0,
        "clicks_prev_7_days": 0,
        "change_pct": 0.0,
        "top_links": [],
    }

    # Create 2 links with 4 clicks in last 7d and 2 in previous 7d (+100%).
    l1 = (
        await client.post(
            "/api/v1/links",
            headers=alice,
            json={"target_url": "https://fastapi.tiangolo.com", "title": "FastAPI"},
        )
    ).json()
    l2 = (
        await client.post(
            "/api/v1/links",
            headers=alice,
            json={"target_url": "https://react.dev", "title": "React"},
        )
    ).json()

    now = datetime.now(UTC)
    async with app.state.session_factory() as session:
        for i in range(4):
            session.add(
                Click(
                    event_id=f"cur-{i}",
                    link_id=l1["id"],
                    clicked_at=now - timedelta(days=1, hours=i),
                    referrer="github.com",
                    user_agent="ua",
                    browser="Chrome",
                    os="Mac OS X",
                    device_type="Desktop",
                    country="US",
                    ip_hash=f"{i}" * 64,
                )
            )
        for i in range(2):
            session.add(
                Click(
                    event_id=f"prev-{i}",
                    link_id=l2["id"],
                    clicked_at=now - timedelta(days=10, hours=i),
                    referrer=None,
                    user_agent="ua",
                    browser="Firefox",
                    os="Linux",
                    device_type="Desktop",
                    country=None,
                    ip_hash=f"{i + 5}" * 64,
                )
            )
        await session.execute(update(Link).where(Link.id == l1["id"]).values(click_count=4))
        await session.execute(update(Link).where(Link.id == l2["id"]).values(click_count=2))
        await session.commit()

    summary = await client.get("/api/v1/analytics/summary", headers=alice)
    assert summary.status_code == 200
    data = summary.json()
    assert data["total_links"] == 2
    assert data["active_links"] == 2
    assert data["total_clicks"] == 6
    assert data["clicks_last_7_days"] == 4
    assert data["clicks_prev_7_days"] == 2
    assert data["change_pct"] == 100.0
    assert [t["code"] for t in data["top_links"]] == [l1["code"], l2["code"]]


@pytest.mark.asyncio
async def test_analytics_csv_export_and_formula_guard(client: AsyncClient, app: FastAPI) -> None:
    alice = await _register(client, "csv@example.org")
    bob = await _register(client, "other@example.org")

    created = await client.post(
        "/api/v1/links",
        headers=alice,
        json={"target_url": "https://python.org", "custom_alias": "csv-link"},
    )
    link_id = created.json()["id"]

    async with app.state.session_factory() as session:
        session.add(
            Click(
                event_id="csv-row-1",
                link_id=link_id,
                clicked_at=datetime.now(UTC),
                referrer="=HYPERLINK(evil)",
                user_agent="ua",
                browser="Chrome",
                os="Mac OS X",
                device_type="Desktop",
                country="US",
                ip_hash="c" * 64,
            )
        )
        await session.commit()

    # Non-owner blocked.
    assert (
        await client.get("/api/v1/links/csv-link/analytics.csv", headers=bob)
    ).status_code == 403

    res = await client.get("/api/v1/links/csv-link/analytics.csv", headers=alice)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    assert 'filename="snip-csv-link-analytics.csv"' in res.headers["content-disposition"]
    lines = res.text.strip().splitlines()
    assert lines[0] == "clicked_at,referrer,browser,os,device_type,country"
    assert "'=HYPERLINK(evil),Chrome,Mac OS X,Desktop,US" in lines[1]
