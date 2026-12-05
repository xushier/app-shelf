from __future__ import annotations

import configparser
import plistlib
import re
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path

from app.config import settings
from app.services.parsers.base import BaseParser, ParseResult
from app.services.parsers.exe import ExeParser

GENERIC_ISO_LABELS = {"", "cdrom", "cd-rom", "iso", "iso9660", "udf", "dvd"}


def _find_7z() -> str | None:
    for binary in (settings.seven_zip_bin, "7z", "7zz"):
        if binary and shutil.which(binary):
            return binary
    return None


def _run_7z_list(path: Path) -> list[str]:
    binary = _find_7z()
    if binary is None:
        return []
    try:
        completed = subprocess.run(
            [binary, "l", "-slt", "--", str(path)],
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return []
    if completed.returncode != 0:
        return []
    entries = []
    for line in completed.stdout.splitlines():
        if line.startswith("Path = "):
            value = line[len("Path = ") :].strip()
            if value and Path(value) != path:
                entries.append(value)
    return entries


def _extract_7z_entry(path: Path, entry: str, destination: Path) -> bool:
    binary = _find_7z()
    if binary is None:
        return False
    try:
        completed = subprocess.run(
            [binary, "e", "-y", f"-o{destination}", str(path), entry],
            capture_output=True,
            text=True,
            timeout=90,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return completed.returncode == 0 and (destination / Path(entry).name).exists()


def _read_iso_meta(path: Path) -> tuple[str | None, str | None]:
    """读取 ISO9660 主卷描述符中的卷标与系统标识。"""
    try:
        with path.open("rb") as handle:
            for index in range(32):
                handle.seek((16 + index) * 2048)
                descriptor = handle.read(2048)
                if len(descriptor) < 88 or descriptor[1:6] != b"CD001":
                    break
                if descriptor[0] != 1:
                    continue
                label = descriptor[40:72].decode("ascii", errors="ignore").strip()
                system = descriptor[8:40].decode("ascii", errors="ignore").strip()
                return label or None, system or None
    except OSError:
        pass
    return None, None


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
                # 扩展名是 .zip 但实际可能是 RAR 等格式，交给 7z 再试一次
                names = _run_7z_list(path) if ext == ".zip" else []
                if not names:
                    return None
        elif ext in {".tar", ".gz"}:
            try:
                with tarfile.open(path) as archive:
                    names = archive.getnames()
            except (tarfile.TarError, OSError):
                names = []
            names = names or _run_7z_list(path)
            if not names:
                return result if result.product_name or result.platform else None
        elif ext in {".7z", ".rar", ".iso", ".img", ".dmg", ".pkg"}:
            if ext == ".iso":
                label, system = _read_iso_meta(path)
                if label:
                    result.extra["iso_label"] = label
                    if label.strip().lower() not in GENERIC_ISO_LABELS:
                        result.product_name = label.strip()
                if system:
                    result.extra["iso_system"] = system
                    lowered = system.lower()
                    if "linux" in lowered:
                        result.platform = "linux"
                    elif "win" in lowered:
                        result.platform = "windows"
            names = _run_7z_list(path)
            if not names and ext not in {".7z", ".rar"}:
                return result if result.product_name or result.platform else None
        else:
            return None

        if names:
            top_level = sorted({name.split("/")[0] for name in names if name.strip()})
            result.extra["entries"] = len(names)
            result.extra["top_level"] = top_level[:20]
            result.confidence = 0.55 if not result.product_name else 0.8

            if ext == ".dmg":
                self._read_dmg(path, names, result)
                if not result.product_name:
                    apps = [name for name in top_level if name.lower().endswith(".app")]
                    if apps:
                        result.product_name = Path(apps[0]).stem
                        result.confidence = max(result.confidence, 0.7)

            if not result.icon_bytes and ext in {".zip", ".7z"}:
                self._read_embedded_exe(path, ext, names, result)
            if any(
                re.search(
                    r"(?i)(?:^|[/_.\-\s])(?:crack|cracked|patch|keygen|activator)"
                    r"(?:[/_.\-\s]|$)",
                    name,
                )
                for name in names
                if name.count("/") <= 2
            ):
                result.category_hint = result.category_hint or "cracked"

            if not result.product_name and deep and top_level:
                result.product_name = Path(top_level[0]).stem
        elif result.product_name:
            result.confidence = max(result.confidence, 0.7)
        if names and result.confidence < 0.66:
            result.confidence = 0.66
        return result

    def _read_dmg(self, path: Path, names: list[str], result: ParseResult) -> None:
        info_entry = next(
            (
                name
                for name in sorted(names, key=len)
                if re.search(r"\.app/Contents/Info\.plist$", name, re.I)
            ),
            None,
        )
        if info_entry is None:
            return
        app_entry = info_entry.split("/Contents/", 1)[0]
        with tempfile.TemporaryDirectory(prefix="appmanager-dmg-") as tmp:
            temp_dir = Path(tmp)
            if not _extract_7z_entry(path, info_entry, temp_dir):
                return
            try:
                info = plistlib.loads((temp_dir / Path(info_entry).name).read_bytes())
            except (OSError, plistlib.InvalidFileException):
                return
            name = info.get("CFBundleDisplayName") or info.get("CFBundleName")
            if isinstance(name, dict):
                name = next((value for value in name.values() if value), None)
            if name:
                result.product_name = str(name).strip()
            version = info.get("CFBundleShortVersionString") or info.get("CFBundleVersion")
            if version:
                result.version = str(version).strip()
            result.confidence = 0.88 if result.product_name else 0.7
            result.extra["app_bundle"] = app_entry

            icon_name = info.get("CFBundleIconFile") or info.get("CFBundleIconName") or ""
            prefix = f"{app_entry}/Contents/Resources/"
            icons = [
                name
                for name in names
                if name.startswith(prefix) and name.lower().endswith(".icns")
            ]
            chosen = None
            if icon_name:
                base = Path(str(icon_name)).name
                if not base.lower().endswith(".icns"):
                    base = f"{base}.icns"
                chosen = next(
                    (
                        name
                        for name in icons
                        if Path(name).name.lower() == base.lower()
                    ),
                    None,
                )
            if chosen is None and icons:
                chosen = next(
                    (name for name in icons if "appicon" in name.lower()), icons[0]
                )
            if chosen and _extract_7z_entry(path, chosen, temp_dir):
                result.icon_bytes = (temp_dir / Path(chosen).name).read_bytes()
                result.icon_ext = "icns"

    def _read_embedded_exe(
        self, path: Path, ext: str, names: list[str], result: ParseResult
    ) -> None:
        entry = self._pick_exe_entry(names)
        if entry is None:
            return
        with tempfile.TemporaryDirectory(prefix="appmanager-exe-") as tmp:
            temp_dir = Path(tmp)
            target = temp_dir / Path(entry).name
            if ext == ".zip":
                try:
                    with zipfile.ZipFile(path) as archive:
                        info = archive.getinfo(entry)
                        if info.file_size > 300 * 1024 * 1024:
                            return
                        with archive.open(info) as source, target.open("wb") as output:
                            shutil.copyfileobj(source, output)
                except (KeyError, RuntimeError, zipfile.BadZipFile, OSError):
                    return
            elif not _extract_7z_entry(path, entry, temp_dir):
                return
            if not target.exists():
                return
            try:
                exe = ExeParser().parse(target, Path(entry).name)
            except Exception:  # noqa: BLE001
                return
            if exe is None:
                return
            if exe.icon_bytes and not result.icon_bytes:
                result.icon_bytes = exe.icon_bytes
                result.icon_ext = exe.icon_ext
            if exe.product_name and not result.extra.get("portable_apps"):
                result.product_name = exe.product_name
            if exe.version:
                result.version = exe.version
            if exe.company:
                result.company = exe.company
            if exe.description:
                result.description = exe.description
            if exe.platform:
                result.platform = exe.platform
            if exe.arch:
                result.arch = exe.arch
            result.confidence = max(result.confidence, 0.8)

    @staticmethod
    def _pick_exe_entry(names: list[str]) -> str | None:
        exes = [
            name.replace("\\", "/")
            for name in names
            if name.lower().endswith(".exe") and not name.endswith("/")
        ]
        if not exes:
            return None
        filtered = [
            name
            for name in exes
            if not any(
                token in name.lower()
                for token in ("ffmpeg", "aria2", "createdump", "unins", "uninstall")
            )
        ]
        candidates = filtered or exes
        return min(candidates, key=lambda name: (name.count("/"), len(name)))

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
