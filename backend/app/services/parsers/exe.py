from __future__ import annotations

import struct
from pathlib import Path

from app.services.parsers.base import BaseParser, ParseResult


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
            pe = pefile.PE(str(path), fast_load=False)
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

        product = values.get("ProductName") or values.get("FileDescription")
        company = values.get("CompanyName")
        version = (
            values.get("ProductVersion")
            or values.get("FileVersion")
            or values.get("OriginalFilename")
        )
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
            width = best.wWidth or 256
            height = best.wHeight or 256
            header = struct.pack("<HHH", 0, 1, 1)
            entry = struct.pack(
                "<BBBBHHII",
                width if width < 256 else 0,
                height if height < 256 else 0,
                0,
                0,
                1,
                best.wBitCount or 32,
                len(raw),
                22,
            )
            return header + entry + raw, "ico"
        except Exception:
            return None, "ico"
