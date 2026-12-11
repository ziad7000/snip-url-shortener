from __future__ import annotations

import pytest

from app.services.url_validator import validate_and_normalize_target_url

BASE = "https://short.example.app"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (
            "https://github.com/ziad7000/snip-url-shortener",
            "https://github.com/ziad7000/snip-url-shortener",
        ),
        ("HTTP://Example.Org/path?a=1#frag", "http://Example.Org/path?a=1#frag"),
        ("  https://fastapi.tiangolo.com/  ", "https://fastapi.tiangolo.com/"),
    ],
)
def test_accepts_valid_public_urls(raw: str, expected: str) -> None:
    assert validate_and_normalize_target_url(raw, base_url=BASE) == expected


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "   ",
        "javascript:alert(1)",
        "ftp://files.example.org/data.zip",
        "data:text/html,<h1>hi</h1>",
        "http://localhost:8000/test",
        "https://sub.localhost/test",
        "http://service.internal/admin",
        "http://127.0.0.1/secret",
        "http://10.0.0.1/router",
        "http://172.16.0.5/private",
        "http://192.168.1.1/admin",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/loopback",
        "http://[::ffff:127.0.0.1]/mapped",
        "http://0.0.0.0/",
        "http://redis:6379/",
        "https://short.example.app/abc1234",
        "https://SHORT.EXAMPLE.APP/loop",
        "https://example.org/has space",
        "https://example.org/" + "a" * 2040,
    ],
)
def test_rejects_unsafe_or_malformed_urls(bad_url: str) -> None:
    with pytest.raises(ValueError):
        validate_and_normalize_target_url(bad_url, base_url=BASE)
