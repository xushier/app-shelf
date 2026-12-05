from __future__ import annotations

import hashlib
import mimetypes
import os
import re
import shutil
from pathlib import Path

from app.config import settings

MANAGED_DIRS = {"inbox", "Z", ".appmanager"}


class StorageError(Exception):
    pass


def normalize_rel(path: str | None) -> str:
    if not path or path in {".", "./", ""}:
        return "."
    normalized = path.replace("\\", "/").strip("/")
    parts = [part for part in normalized.split("/") if part not in {"", "."}]
    if any(part == ".." for part in parts):
        raise StorageError("路径不能包含 ..")
    return "/".join(parts) or "."


def resolve_rel(path: str) -> Path:
    rel = normalize_rel(path)
    root = settings.mount_root
    candidate = (root / rel).resolve() if rel != "." else root
    try:
        candidate.relative_to(root)
    except ValueError as exc:
        raise StorageError("路径超出挂载目录") from exc
    return candidate


def to_rel(path: Path) -> str:
    return path.resolve().relative_to(settings.mount_root).as_posix()


def is_managed_rel(rel: str) -> bool:
    first = normalize_rel(rel).split("/", 1)[0]
    return first in MANAGED_DIRS


def is_source_root(source_path: str) -> bool:
    return normalize_rel(source_path) == "."


def inbox_in_sync(source_path: str | None) -> bool:
    return bool(source_path) and is_source_root(source_path)


def library_in_sync(source_path: str | None) -> bool:
    return bool(source_path) and is_source_root(source_path)


def validate_source_path(path: str) -> str:
    rel = normalize_rel(path)
    if rel != "." and is_managed_rel(rel):
        raise StorageError("来源不能位于受管目录 inbox/Z/.appmanager 内")
    target = resolve_rel(rel)
    if not target.exists():
        raise StorageError("来源目录不存在")
    if not target.is_dir():
        raise StorageError("来源必须是目录")
    return rel


def ensure_layout() -> None:
    settings.ensure_dirs()


def directory_status() -> dict[str, bool]:
    return {
        "mount_root": settings.mount_root.exists(),
        "inbox": settings.inbox_dir.exists(),
        "Z": settings.library_dir.exists(),
        ".appmanager": settings.internal_dir.exists(),
        "trash": settings.trash_dir.exists(),
    }


def mount_writable() -> bool:
    probe = settings.mount_root / ".appmanager" / ".write-test"
    try:
        settings.internal_dir.mkdir(parents=True, exist_ok=True)
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return True
    except OSError:
        return False


def disk_usage() -> tuple[int, int]:
    try:
        usage = shutil.disk_usage(settings.mount_root)
        return usage.total, usage.free
    except OSError:
        return 0, 0


def safe_filename(name: str, fallback: str = "未命名") -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip().rstrip(".")
    if not cleaned:
        cleaned = fallback
    reserved = {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{i}" for i in range(1, 10)),
        *(f"LPT{i}" for i in range(1, 10)),
    }
    stem = cleaned.split(".")[0].upper()
    if stem in reserved:
        cleaned = f"_{cleaned}"
    return cleaned[:180]


def safe_dirname(name: str, fallback: str = "未分类") -> str:
    return safe_filename(name, fallback).replace(".", "_").strip()[:120] or fallback


def unique_path(target: Path) -> Path:
    if not target.exists():
        return target
    stem, suffix = target.stem, target.suffix
    for index in range(2, 1000):
        candidate = target.with_name(f"{stem} ({index}){suffix}")
        if not candidate.exists():
            return candidate
    raise StorageError("无法生成不冲突的文件名")


def sha256_file(path: Path, limit_bytes: int | None = None) -> str | None:
    try:
        if limit_bytes is not None and path.stat().st_size > limit_bytes:
            return None
        digest = hashlib.sha256()
        with path.open("rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()
    except OSError:
        return None


def guess_mime(filename: str) -> str:
    return mimetypes.guess_type(filename)[0] or "application/octet-stream"


def human_size(size: int) -> str:
    units = ["B", "KB", "MB", "GB", "TB"]
    value = float(size)
    for unit in units:
        if value < 1024 or unit == units[-1]:
            return f"{value:.1f} {unit}" if unit != "B" else f"{int(value)} B"
        value /= 1024
    return f"{size} B"


def move_atomic(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.replace(source, target)
    except OSError:
        shutil.copy2(source, target)
        if source.stat().st_size != target.stat().st_size:
            raise StorageError("跨卷复制校验失败")
        source.unlink(missing_ok=True)


def relative_display(path: str) -> str:
    return normalize_rel(path)
