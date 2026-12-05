from __future__ import annotations

import logging
from pathlib import Path

from app.services.parsers.apk import ApkParser
from app.services.parsers.archive import ArchiveParser
from app.services.parsers.base import BaseParser, ParseResult
from app.services.parsers.exe import ExeParser
from app.services.parsers.filename import FilenameParser, normalize_version
from app.services.parsers.msi import MsiParser

logger = logging.getLogger(__name__)

# 解析逻辑版本：升级后已有文件会重新解析
PARSER_VERSION = 2

ARCHIVE_EXTS = {
    ".zip",
    ".7z",
    ".rar",
    ".tar",
    ".gz",
    ".apks",
    ".iso",
    ".img",
    ".dmg",
    ".pkg",
}

PARSERS: dict[str, BaseParser] = {
    ".exe": ExeParser(),
    ".msi": MsiParser(),
    ".apk": ApkParser(),
}

for _ext in ARCHIVE_EXTS:
    PARSERS[_ext] = ArchiveParser()

FALLBACK = FilenameParser()
DEEP_PARSE_LIMIT = 2 * 1024 * 1024 * 1024


def _finalize(result: ParseResult) -> ParseResult:
    if result.version:
        result.version = normalize_version(result.version)
    return result


def parse_file(path: Path, rel_path: str, deep: bool = False) -> ParseResult:
    result = FALLBACK.parse(path, rel_path, deep=deep)
    result.extra["parser_version"] = PARSER_VERSION
    parser = PARSERS.get(path.suffix.lower())
    if parser is None:
        return _finalize(result)
    try:
        if path.suffix.lower() in {".iso", ".img"} and not deep:
            try:
                if path.stat().st_size > DEEP_PARSE_LIMIT:
                    result.extra["skipped_deep_parse"] = "large-image"
                    return _finalize(result)
            except OSError:
                return _finalize(result)
        specific = parser.parse(path, rel_path, deep=deep)
    except Exception as exc:  # noqa: BLE001
        logger.warning("解析失败 %s: %s", path, exc)
        result.extra["parse_error"] = str(exc)
        return _finalize(result)
    if specific is None:
        return _finalize(result)
    merged = result.merge(specific)
    merged.extra.setdefault("parser", parser.name)
    return _finalize(merged)
