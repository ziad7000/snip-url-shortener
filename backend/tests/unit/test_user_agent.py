from __future__ import annotations

import pytest

from app.services.user_agent import parse_user_agent


@pytest.mark.parametrize(
    ("ua", "expected_device", "expected_browser_sub", "expected_os_sub"),
    [
        (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Desktop",
            "Chrome",
            "Mac OS X",
        ),
        (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
            "Mobile",
            "Mobile Safari",
            "iOS",
        ),
        (
            "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
            "Tablet",
            "Mobile Safari",
            "iOS",
        ),
        (
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
            "Mobile",
            "Chrome",
            "Android",
        ),
        (
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
            "Bot",
            "Googlebot",
            "",
        ),
        ("curl/8.7.1", "Bot", "curl", ""),
        (None, "Other", "Unknown", "Unknown"),
        ("", "Other", "Unknown", "Unknown"),
    ],
)
def test_parse_user_agent(
    ua: str | None,
    expected_device: str,
    expected_browser_sub: str,
    expected_os_sub: str,
) -> None:
    parsed = parse_user_agent(ua)
    assert parsed.device_type == expected_device
    if expected_browser_sub:
        assert expected_browser_sub.lower() in parsed.browser.lower()
    if expected_os_sub:
        assert expected_os_sub.lower() in parsed.os.lower()
