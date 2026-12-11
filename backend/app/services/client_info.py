from __future__ import annotations

import hashlib
import hmac
from urllib.parse import urlparse

from fastapi import Request

from app.core.config import Settings


def extract_client_ip(request: Request, *, trust_proxy_headers: bool) -> str:
    if trust_proxy_headers:
        xff = request.headers.get("x-forwarded-for")
        if xff:
            first = xff.split(",")[0].strip()
            if first:
                return first
        real_ip = request.headers.get("x-real-ip")
        if real_ip and real_ip.strip():
            return real_ip.strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def hash_ip(ip: str, *, salt: str) -> str:
    return hmac.new(salt.encode("utf-8"), ip.encode("utf-8"), hashlib.sha256).hexdigest()


def extract_country(request: Request, *, settings: Settings) -> str | None:
    for header in settings.country_header_list:
        raw = request.headers.get(header)
        if raw:
            code = raw.strip().upper()
            if len(code) == 2 and code.isalpha() and code not in {"XX", "T1"}:
                return code
    return None


def extract_referrer(request: Request) -> str | None:
    raw = request.headers.get("referer")
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    parsed = urlparse(cleaned)
    if parsed.hostname:
        host = parsed.hostname.lower()
        return host[:512]
    return cleaned[:512]
