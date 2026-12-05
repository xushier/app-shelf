from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class ParseResult:
    product_name: str | None = None
    company: str | None = None
    version: str | None = None
    description: str | None = None
    platform: str | None = None
    arch: str | None = None
    category_hint: str | None = None
    icon_bytes: bytes | None = None
    icon_ext: str = "ico"
    confidence: float = 0.0
    extra: dict = field(default_factory=dict)

    def merge(self, other: "ParseResult") -> "ParseResult":
        return ParseResult(
            product_name=other.product_name or self.product_name,
            company=other.company or self.company,
            version=other.version or self.version,
            description=other.description or self.description,
            platform=other.platform or self.platform,
            arch=other.arch or self.arch,
            category_hint=other.category_hint or self.category_hint,
            icon_bytes=other.icon_bytes or self.icon_bytes,
            icon_ext=other.icon_ext if other.icon_bytes else self.icon_ext,
            confidence=max(self.confidence, other.confidence),
            extra={**self.extra, **other.extra},
        )


class BaseParser:
    name = "base"

    def parse(self, path: Path, rel_path: str, deep: bool = False) -> ParseResult | None:
        raise NotImplementedError


def read_bytes(path: Path, limit: int = 4 * 1024 * 1024) -> bytes | None:
    try:
        with path.open("rb") as handle:
            return handle.read(limit)
    except OSError:
        return None
