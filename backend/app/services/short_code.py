from __future__ import annotations

import math
import re

ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
BASE = len(ALPHABET)  # 62
CODE_LENGTH = 7
MODULUS: int = int(BASE**CODE_LENGTH)  # 3,521,614,606,208

# Large multiplier coprime with 62^7 (= 2^7 * 31^7). Odd and not divisible by 31.
MULTIPLIER = 1_548_586_339_753
OFFSET = 982_451_653_117
assert math.gcd(MULTIPLIER, MODULUS) == 1
INVERSE_MULTIPLIER: int = int(pow(MULTIPLIER, -1, MODULUS))

ALIAS_PATTERN = re.compile(r"^[A-Za-z0-9_-]{3,32}$")

# Reserved top-level route segments that cannot be claimed as custom aliases.
RESERVED_ALIASES: frozenset[str] = frozenset(
    {
        "api",
        "docs",
        "redoc",
        "openapi.json",
        "health",
        "login",
        "register",
        "dashboard",
        "links",
        "assets",
        "static",
        "favicon.ico",
        "favicon.svg",
        "robots.txt",
        "sitemap.xml",
        "not-found",
        "expired",
        "internal",
        "admin",
    }
)


def encode_id(row_id: int) -> str:
    """Bijectively map a positive integer ID into a fixed-width 7-char Base62 code."""
    if row_id <= 0 or row_id >= MODULUS:
        raise ValueError(f"row_id must be between 1 and {MODULUS - 1}")
    shuffled = (row_id * MULTIPLIER + OFFSET) % MODULUS
    chars: list[str] = []
    n = shuffled
    for _ in range(CODE_LENGTH):
        n, rem = divmod(n, BASE)
        chars.append(ALPHABET[rem])
    return "".join(reversed(chars))


def decode_id(code: str) -> int:
    """Invert encode_id() back to the original positive integer ID."""
    if len(code) != CODE_LENGTH:
        raise ValueError(f"code must be {CODE_LENGTH} characters long")
    shuffled = 0
    for ch in code:
        idx = ALPHABET.find(ch)
        if idx == -1:
            raise ValueError(f"Invalid Base62 character: {ch!r}")
        shuffled = shuffled * BASE + idx
    return ((shuffled - OFFSET) * INVERSE_MULTIPLIER) % MODULUS


def validate_custom_alias(alias: str) -> tuple[bool, str | None]:
    """Validate format and reserved status for a user-supplied custom alias."""
    if not ALIAS_PATTERN.match(alias):
        return (
            False,
            "Custom alias must be 3-32 characters (letters, numbers, hyphens, or underscores).",
        )
    if alias.lower() in RESERVED_ALIASES:
        return False, f"'{alias}' is reserved and cannot be used as an alias."
    return True, None
