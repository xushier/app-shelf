from __future__ import annotations

import re
import struct
from pathlib import Path

from app.services.parsers.base import BaseParser, ParseResult
from app.services.parsers.filename import clean_product_name


def _decode(value: bytes | str | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        try:
            return value.decode("utf-8", errors="ignore").strip("\x00 ")
        except Exception:
            return None
    return str(value).strip("\x00 ")


class ExeParser(BaseParser):
    name = "exe"

    def parse(self, path: Path, rel_path: str, deep: bool = False) -> ParseResult | None:
        try:
            import pefile
        except ImportError:
            return None
        try:
            pe = pefile.PE(str(path), fast_load=True)
            pe.parse_data_directories(
                directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_RESOURCE"]]
            )
        except Exception:
            return None

        values: dict[str, str] = {}
        try:
            for file_info in pe.FileInfo or []:
                for entry in file_info:
                    for table in getattr(entry, "StringTable", []) or []:
                        for key, value in table.entries.items():
                            name = _decode(key)
                            text = _decode(value)
                            if name and text:
                                values.setdefault(name, text)
        except Exception:
            pass

        def valid(value: str | None) -> str | None:
            if not value:
                return None
            value = value.strip()
            if not value or value.lower() in {
                "setup",
                "installer",
                "installation",
                "install",
                "setup wizard",
                "安装程序",
                "安装向导",
                "应用程序",
            }:
                return None
            if len(value) > 60 or value.count(" ") > 7 or value.endswith("."):
                return None
            # 版本信息里常见的尾部噪声：Setup / Installer / 架构
            value = re.sub(
                r"(?i)(?<![A-Za-z0-9])[._-]?"
                r"(?:setup|installer|installation|install|"
                r"x64|x86|arm64|amd64|x86[_-]64)$",
                "",
                value,
            ).strip(" ._-")
            # OppoConnectSetup -> OppoConnect
            value = re.sub(
                r"(?i)(?<=[A-Za-z0-9])(?:setup|installer|install)$", "", value
            ).strip(" ._-")
            return value or None

        product = valid(values.get("ProductName")) or valid(values.get("FileDescription"))
        company = values.get("CompanyName")
        version = (
            values.get("ProductVersion")
            or values.get("FileVersion")
            or values.get("OriginalFilename")
        )
        # 7-Zip 自解压外壳的版本号属于外壳，不是产品版本
        stub = f"{values.get('InternalName', '')} {values.get('OriginalFilename', '')}".lower()
        if "sfx" in stub or "7zs" in stub:
            version = None
            if product:
                normalized_product = re.sub(r"[^0-9a-z]+", "", product.lower())
                normalized_file = re.sub(r"[^0-9a-z]+", "", path.stem.lower())
                if normalized_product not in normalized_file:
                    product = None
        if product:
            file_product = clean_product_name(path.stem)
            if (
                file_product
                and file_product.lower().startswith(product.lower())
                and file_product[len(product) : len(product) + 1].isdigit()
            ):
                product = file_product
        icon_bytes, icon_ext = self._extract_icon(pe)
        pe.close()

        result = ParseResult(
            product_name=product,
            company=company,
            version=version,
            description=values.get("FileDescription"),
            platform="windows",
            icon_bytes=icon_bytes,
            icon_ext=icon_ext,
            confidence=0.9 if product else 0.55,
            extra={"parser": self.name, "version_info": values},
        )
        return result

    def _extract_icon(self, pe) -> tuple[bytes | None, str]:
        try:
            if not hasattr(pe, "DIRECTORY_ENTRY_RESOURCE"):
                return None, "ico"
            best = None
            for resource_type in pe.DIRECTORY_ENTRY_RESOURCE.entries:
                if resource_type.id != 3:  # RT_ICON
                    continue
                for name_entry in resource_type.directory.entries:
                    for lang in name_entry.directory.entries:
                        data = lang.data.struct
                        if best is None or data.Size > best.Size:
                            best = data
            if best is None:
                return None, "ico"
            raw = pe.get_data(best.OffsetToData, best.Size)
            if raw.startswith(b"\x89PNG\r\n\x1a\n"):
                return raw, "png"
            icon = self._wrap_dib(raw)
            return icon, "ico"
        except Exception:
            return None, "ico"

    @staticmethod
    def _wrap_dib(raw: bytes) -> bytes | None:
        """把 RT_ICON 中的 DIB 数据包装成可被 Pillow 读取的 ICO。"""
        if len(raw) < 40:
            return None
        header_size = struct.unpack_from("<I", raw, 0)[0]
        if header_size < 40:
            return None
        width, height = struct.unpack_from("<ii", raw, 4)
        planes, bit_count = struct.unpack_from("<HH", raw, 12)
        width = abs(width)
        height = abs(height)
        if height >= width * 2:
            height //= 2
        if width <= 0 or height <= 0:
            return None
        header = struct.pack("<HHH", 0, 1, 1)
        entry = struct.pack(
            "<BBBBHHII",
            width if width < 256 else 0,
            height if height < 256 else 0,
            0,
            0,
            planes or 1,
            bit_count or 32,
            len(raw),
            22,
        )
        return header + entry + raw
