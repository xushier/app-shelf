from __future__ import annotations

import logging
from pathlib import Path

from app.services.parsers.archive import ArchiveParser
from app.services.parsers.base import BaseParser, ParseResult
from app.services.parsers.exe import ExeParser
from app.services.parsers.filename import FilenameParser
from app.services.parsers.msi import MsiParser

logger = logging.getLogger(__name__)

ARCHIVE_EXTS = {
    ".zip",
    ".7z",
    ".rar",
    ".tar",
    ".gz",
    ".apk",
    ".apks",
    ".iso",
    ".img",
    ".dmg",
    ".pkg",
}

PARSERS: dict[str, BaseParser] = {
    ".exe": ExeParser(),
    ".msi": MsiParser(),
}

for _ext in ARCHIVE_EXTS:
    PARSERS[_ext] = ArchiveParser()

FALLBACK = FilenameParser()
DEEP_PARSE_LIMIT = 2 * 1024 * 1024 * 1024


def parse_file(path: Path, rel_path: str, deep: bool = False) -> ParseResult:
    result = FALLBACK.parse(path, rel_path, deep=deep)
    parser = PARSERS.get(path.suffix.lower())
    if parser is None:
        return result
    try:
        if path.suffix.lower() in {".iso", ".img"} and not deep:
            try:
                if path.stat().st_size > DEEP_PARSE_LIMIT:
                    result.extra["skipped_deep_parse"] = "large-image"
                    return result
            except OSError:
                return result
        specific = parser.parse(path, rel_path, deep=deep)
    except Exception as exc:  # noqa: BLE001
        logger.warning("解析失败 %s: %s", path, exc)
        result.extra["parse_error"] = str(exc)
        return result
    if specific is None:
        return result
    merged = result.merge(specific)
    merged.extra.setdefault("parser", parser.name)
    return merged
