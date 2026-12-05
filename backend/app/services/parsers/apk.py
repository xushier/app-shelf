from __future__ import annotations

import logging
import re
from pathlib import Path

from app.services.parsers.base import BaseParser, ParseResult
from app.services.parsers.filename import (
    clean_product_name,
    detect_arch,
    extract_version,
)

# pyaxmlparser 会把资源表告警直接输出到日志，屏蔽噪声
logging.getLogger("pyaxmlparser").setLevel(logging.ERROR)


def _image_ext(data: bytes) -> str:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:2] == b"\xff\xd8":
        return "jpg"
    if data[:4] == b"\x00\x00\x01\x00":
        return "ico"
    return ""


class ApkParser(BaseParser):
    name = "apk"

    def parse(self, path: Path, rel_path: str, deep: bool = False) -> ParseResult | None:
        try:
            from pyaxmlparser import APK
        except ImportError:
            return None
        try:
            apk = APK(str(path))
        except Exception:  # noqa: BLE001
            return None

        package = (getattr(apk, "package", None) or "").strip()
        label = (apk.get_app_name() or "").strip()
        if not label or label == package:
            fallback = package.rsplit(".", 1)[-1] if package else ""
            label = clean_product_name(fallback) or path.stem
        else:
            # 清单里是英文名、文件名是中文名时，优先展示中文名
            filename_product = clean_product_name(path.stem)
            if (
                not re.search(r"[\u4e00-\u9fff]", label)
                and re.search(r"[\u4e00-\u9fff]", filename_product)
            ):
                label = filename_product

        version = (getattr(apk, "version_name", None) or "").strip()
        if not version:
            version = extract_version(path.stem) or ""

        icon = b""
        try:
            icon = apk.icon_data or b""
        except Exception:  # noqa: BLE001
            icon = b""
        if not icon:
            try:
                icon_path = apk.get_app_icon()
                if icon_path:
                    icon = apk.get_file(icon_path) or b""
            except Exception:  # noqa: BLE001
                icon = b""

        icon_ext = _image_ext(icon) if icon else ""
        if not icon_ext:
            icon = b""

        try:
            version_code = apk.version_code
        except Exception:  # noqa: BLE001
            version_code = None

        extra = {
            "parser": self.name,
            "package": package,
            "version_code": version_code,
            "rel_path": rel_path,
        }
        return ParseResult(
            product_name=label,
            version=version or None,
            platform="android",
            arch=detect_arch(path.name),
            category_hint="official_installer",
            icon_bytes=icon or None,
            icon_ext=icon_ext or "png",
            confidence=0.92 if label else 0.72,
            extra=extra,
        )
