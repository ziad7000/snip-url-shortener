from __future__ import annotations

import pytest

from app.services.short_code import (
    ALPHABET,
    CODE_LENGTH,
    decode_id,
    encode_id,
    validate_custom_alias,
)


def test_encode_decode_is_bijective_and_non_sequential() -> None:
    seen: set[str] = set()
    for row_id in range(1, 500):
        code = encode_id(row_id)
        assert len(code) == CODE_LENGTH
        assert all(ch in ALPHABET for ch in code)
        assert decode_id(code) == row_id
        seen.add(code)
    assert len(seen) == 499
    # Adjacent IDs should not produce sequential codes.
    assert encode_id(1)[:-1] != encode_id(2)[:-1]


def test_encode_rejects_out_of_range_ids() -> None:
    with pytest.raises(ValueError):
        encode_id(0)
    with pytest.raises(ValueError):
        encode_id(-5)


def test_decode_rejects_invalid_inputs() -> None:
    with pytest.raises(ValueError):
        decode_id("short")
    with pytest.raises(ValueError):
        decode_id("abc$efg")


@pytest.mark.parametrize(
    ("alias", "expected_valid"),
    [
        ("my-link_1", True),
        ("abc", True),
        ("a" * 32, True),
        ("ab", False),
        ("a" * 33, False),
        ("bad space", False),
        ("bad/slash", False),
        ("api", False),
        ("Dashboard", False),
        ("health", False),
        ("login", False),
        ("links", False),
    ],
)
def test_validate_custom_alias(alias: str, expected_valid: bool) -> None:
    valid, reason = validate_custom_alias(alias)
    assert valid is expected_valid
    if not expected_valid:
        assert reason is not None
