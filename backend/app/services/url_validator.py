from __future__ import annotations

import ipaddress
from urllib.parse import urlparse, urlunparse

MAX_URL_LENGTH = 2048

_BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "0.0.0.0",
        "broadcasthost",
        "metadata.google.internal",
    }
)
_BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".home.arpa")


def _extract_blocked_ip_reason(host: str) -> str | None:
    """Check whether host is a literal IP address in a blocked range."""
    cleaned = host.strip("[]")
    try:
        ip = ipaddress.ip_address(cleaned)
    except ValueError:
        return None

    # Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped

    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    ):
        return "URLs pointing to private, loopback, or reserved IP addresses are not allowed."
    return None


def validate_and_normalize_target_url(raw_url: str, *, base_url: str) -> str:
    """Validate target URL safety without performing outbound network requests.

    Raises ValueError with a specific human-readable message on invalid input.
    """
    url = raw_url.strip()
    if not url:
        raise ValueError("Please enter a URL to shorten.")
    if len(url) > MAX_URL_LENGTH:
        raise ValueError(f"URL must be at most {MAX_URL_LENGTH} characters long.")
    if any(ch.isspace() for ch in url):
        raise ValueError("URL cannot contain spaces or newline characters.")

    parsed = urlparse(url)
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        raise ValueError("URL must start with http:// or https://.")

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise ValueError("URL must include a valid domain name.")

    try:
        _ = parsed.port
    except ValueError as exc:
        raise ValueError("URL contains an invalid port number.") from exc

    if hostname in _BLOCKED_HOSTNAMES or any(hostname.endswith(s) for s in _BLOCKED_SUFFIXES):
        raise ValueError("URLs pointing to localhost or internal domains are not allowed.")

    ip_reason = _extract_blocked_ip_reason(hostname)
    if ip_reason is not None:
        raise ValueError(ip_reason)

    # Require a dot for non-IP public hostnames (rejects bare intranet names like http://redis/)
    try:
        ipaddress.ip_address(hostname.strip("[]"))
    except ValueError:
        if "." not in hostname:
            raise ValueError(
                "URL must include a full domain name (for example, example.org)."
            ) from None

    # Prevent redirect loops back to this shortener's own host.
    own_host = (urlparse(base_url).hostname or "").strip().lower().rstrip(".")
    if own_host and hostname == own_host:
        raise ValueError("URLs pointing to this shortener's own domain are not allowed.")

    if not url.startswith(f"{scheme}://"):
        return urlunparse(parsed._replace(scheme=scheme))
    return url
