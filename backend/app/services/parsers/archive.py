from __future__ import annotations

import configparser
import subprocess
import zipfile
from pathlib import Path

from app.config import settings
from app.services.parsers.base import BaseParser, ParseResult
from app.services.parsers.filename import extract_version


def _run_7z_list(path: Path) -> list[str]:
    for binary in (settings.seven_zip_bin, "7z", "7zz"):
        try:
            completed = subprocess.run(
                [binary, "l", "-slt", "--", str(path)],
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            continue
        if completed.returncode != 0:
            continue
        entries = []
        for line in completed.stdout.splitlines():
            if line.startswith("Path = "):
                value = line[len("Path = ") :].strip()
                if value and Path(value) != path:
                    entries.append(value)
        return entries
    return []


class ArchiveParser(BaseParser):
    name = "archive"

    def parse(self, path: Path, rel_path: str, deep: bool = False) -> ParseResult | None:
        ext = path.suffix.lower()
        result = ParseResult(extra={"parser": self.name, "archive": ext})
        names: list[str] = []
        if ext in {".zip", ".apk", ".apks"}:
            try:
                with zipfile.ZipFile(path) as archive:
                    names = archive.namelist()
                    if ext == ".zip":
                        info_name = next(
                            (
                                name
                                for name in names
                                if name.lower().endswith("appinfo.ini")
                            ),
                            None,
                        )
                        if info_name:
                            raw = archive.read(info_name).decode("utf-8", errors="ignore")
                            self._read_appinfo(raw, result)
            except (zipfile.BadZipFile, OSError):
                return None
        elif ext in {".7z", ".rar", ".iso", ".img", ".dmg", ".pkg", ".tar", ".gz"}:
            names = _run_7z_list(path)
            if not names and ext not in {".7z", ".rar"}:
                return None
        else:
            return None

        if names:
            top_level = sorted({name.split("/")[0] for name in names if name.strip()})
            result.extra["entries"] = len(names)
            result.extra["top_level"] = top_level[:20]
            result.confidence = 0.55 if not result.product_name else 0.8
            if not result.product_name and deep and top_level:
                result.product_name = Path(top_level[0]).stem
            if not result.version:
                for name in top_level:
                    version = extract_version(name)
                    if version:
                        result.version = version
                        break
        return result

    def _read_appinfo(self, raw: str, result: ParseResult) -> None:
        parser = configparser.ConfigParser()
        try:
            parser.read_string(raw)
        except configparser.Error:
            return
        details = parser["Details"] if parser.has_section("Details") else None
        version = parser["Version"] if parser.has_section("Version") else None
        if details:
            result.product_name = details.get("Name") or details.get("NameShort")
            result.description = details.get("Description")
        if version:
            result.version = version.get("PackageVersion") or version.get("DisplayVersion")
        result.confidence = 0.82
        result.extra["portable_apps"] = True
