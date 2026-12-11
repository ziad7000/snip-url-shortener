from __future__ import annotations

from dataclasses import dataclass

from ua_parser import parse as parse_ua

_BOT_TOKENS = (
    "bot",
    "crawler",
    "spider",
    "slurp",
    "curl/",
    "wget/",
    "python-httpx",
    "python-requests",
    "k6/",
    "locust",
    "headlesschrome",
)


@dataclass(frozen=True, slots=True)
class ParsedUserAgent:
    browser: str
    os: str
    device_type: str


def parse_user_agent(raw_ua: str | None) -> ParsedUserAgent:
    if not raw_ua or not raw_ua.strip():
        return ParsedUserAgent(browser="Unknown", os="Unknown", device_type="Other")

    ua_str = raw_ua.strip()
    lower = ua_str.lower()
    result = parse_ua(ua_str)

    browser = (
        result.user_agent.family if result.user_agent and result.user_agent.family else "Unknown"
    )
    os_name = result.os.family if result.os and result.os.family else "Unknown"
    device_family = (result.device.family if result.device and result.device.family else "").lower()

    if device_family == "spider" or any(tok in lower for tok in _BOT_TOKENS):
        device_type = "Bot"
    elif "ipad" in lower or "tablet" in lower or ("android" in lower and "mobile" not in lower):
        device_type = "Tablet"
    elif "iphone" in lower or "mobile" in lower or "android" in lower:
        device_type = "Mobile"
    elif browser == "Unknown" and os_name == "Unknown":
        device_type = "Other"
    else:
        device_type = "Desktop"

    return ParsedUserAgent(
        browser=browser[:64],
        os=os_name[:64],
        device_type=device_type,
    )
