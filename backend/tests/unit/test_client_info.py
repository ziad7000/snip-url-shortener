from __future__ import annotations

from starlette.requests import Request

from app.core.config import Settings
from app.services.client_info import (
    extract_client_ip,
    extract_country,
    extract_referrer,
    hash_ip,
)


def _make_request(
    headers: dict[str, str] | None = None,
    client_host: str = "203.0.113.5",
) -> Request:
    raw_headers = [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/abc1234",
        "headers": raw_headers,
        "client": (client_host, 12345),
    }
    return Request(scope)


def test_extract_client_ip_respects_trust_proxy_headers() -> None:
    req = _make_request({"x-forwarded-for": "198.51.100.7, 10.0.0.1"})
    assert extract_client_ip(req, trust_proxy_headers=False) == "203.0.113.5"
    assert extract_client_ip(req, trust_proxy_headers=True) == "198.51.100.7"


def test_hash_ip_is_salted_and_deterministic() -> None:
    h1 = hash_ip("198.51.100.7", salt="salt-a")
    h2 = hash_ip("198.51.100.7", salt="salt-a")
    h3 = hash_ip("198.51.100.7", salt="salt-b")
    assert h1 == h2
    assert h1 != h3
    assert len(h1) == 64
    assert "198.51.100.7" not in h1


def test_extract_country_and_referrer() -> None:
    settings = Settings(country_headers="x-vercel-ip-country,cf-ipcountry")
    req = _make_request(
        {
            "x-vercel-ip-country": "eg",
            "referer": "https://news.ycombinator.com/item?id=123",
        }
    )
    assert extract_country(req, settings=settings) == "EG"
    assert extract_referrer(req) == "news.ycombinator.com"

    # Unknown sentinel XX is ignored.
    unknown_req = _make_request({"cf-ipcountry": "XX"})
    assert extract_country(unknown_req, settings=settings) is None
    assert extract_referrer(unknown_req) is None
