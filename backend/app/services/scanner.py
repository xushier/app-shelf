from __future__ import annotations

import hashlib
import logging
import os
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.constants import SUPPORTED_EXTENSIONS
from app.models import App, Artifact, FileEntry, Source, Version
from app.services import naming
from app.services.parsers import parse_file
from app.services.parsers.filename import clean_product_name
from app.services.parsers.registry import PARSER_VERSION
from app.services.storage import (
    MANAGED_DIRS,
    guess_mime,
    resolve_rel,
    safe_filename,
    sha256_file,
    to_rel,
)

logger = logging.getLogger(__name__)


@dataclass
class ScanSummary:
    scanned: int = 0
    imported: int = 0
    skipped: int = 0
    failed: int = 0
    duplicate: int = 0
    errors: list[str] = field(default_factory=list)
    artifact_ids: list[int] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "scanned": self.scanned,
            "imported": self.imported,
            "skipped": self.skipped,
            "failed": self.failed,
            "duplicate": self.duplicate,
            "errors": self.errors[:20],
            "artifact_ids": self.artifact_ids,
        }


def normalize_name(name: str) -> str:
    return re.sub(r"[^0-9a-z\u4e00-\u9fff]+", "", name.lower())


def version_sort_key(label: str | None) -> tuple:
    if not label:
        return ()
    parts = re.split(r"[.\-_ ]", label)
    result = []
    for part in parts:
        if part.isdigit():
            result.append((1, int(part)))
        else:
            result.append((0, part.lower()))
    return tuple(result)


def iter_files(root: Path, skip_managed: bool = False):
    if not root.exists():
        return
    base = settings.mount_root.resolve()
    for current, dirs, files in os.walk(root):
        current_path = Path(current)
        pruned = []
        for name in dirs:
            if name.startswith("."):
                continue
            if current_path.resolve() == base and skip_managed and name in MANAGED_DIRS:
                continue
            child = current_path / name
            if child.is_symlink():
                continue
            pruned.append(name)
        dirs[:] = pruned
        for filename in files:
            if filename.startswith("."):
                continue
            path = current_path / filename
            if path.is_symlink() or not path.is_file():
                continue
            if path.suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue
            yield path


def _get_or_create_app(db: Session, product_name: str, company: str | None, description: str | None) -> App:
    cleaned = clean_product_name(product_name) or product_name.strip() or "未命名应用"
    normalized = normalize_name(cleaned)
    candidates = db.scalars(select(App).where(App.name == cleaned)).all()
    if not candidates:
        all_apps = db.scalars(select(App)).all()
        for app in all_apps:
            if normalize_name(app.name) == normalized:
                candidates = [app]
                break
    if candidates:
        app = candidates[0]
        if company and not app.developer:
            app.developer = company
        if description and not app.description:
            app.description = description
        return app
    app = App(
        name=cleaned[:255],
        sort_name=normalized[:255],
        developer=company,
        description=description,
    )
    db.add(app)
    db.flush()
    return app


def _get_or_create_version(db: Session, app: App, label: str) -> Version:
    version = db.scalar(
        select(Version).where(Version.app_id == app.id, Version.label == label)
    )
    if version:
        return version
    version = Version(
        app_id=app.id,
        label=label,
        sort_key=".".join(f"{int(part):08d}" if part.isdigit() else part for part in re.split(r"[.\-_ ]", label) if part),
    )
    db.add(version)
    db.flush()
    versions = db.scalars(select(Version).where(Version.app_id == app.id)).all()
    latest = max(versions, key=lambda item: version_sort_key(item.label))
    for item in versions:
        item.is_latest = item.id == latest.id
    app.latest_version_label = latest.label
    return version


def save_icon(app: App, data: bytes, ext: str) -> str | None:
    if not data:
        return None
    digest = hashlib.sha256(data).hexdigest()[:16]
    folder = settings.icon_dir / str(app.id)
    folder.mkdir(parents=True, exist_ok=True)
    ext = ext.lstrip(".").lower() or "png"
    if ext == "png":
        target = folder / f"{digest}.png"
        target.write_bytes(data)
        return f"{app.id}/{target.name}"
    if ext in {"ico", "webp", "jpg", "jpeg", "bmp", "gif", "icns", "tiff"}:
        try:
            from io import BytesIO

            from PIL import Image

            image = Image.open(BytesIO(data))
            image.load()
            if getattr(image, "is_animated", False):
                image.seek(0)
            image = image.convert("RGBA")
            image.thumbnail((256, 256))
            target = folder / f"{digest}.png"
            image.save(target, format="PNG")
            return f"{app.id}/{target.name}"
        except Exception:  # noqa: BLE001
            if ext not in {"ico", "webp"}:
                return None
    target = folder / f"{digest}.{ext}"
    target.write_bytes(data)
    return f"{app.id}/{target.name}"


def _find_existing_file(db: Session, rel_path: str) -> FileEntry | None:
    return db.scalar(select(FileEntry).where(FileEntry.path == rel_path))


def ingest_file(
    db: Session,
    path: Path,
    source_id: int | None = None,
    from_inbox: bool = False,
    deep: bool = False,
) -> tuple[FileEntry | None, Artifact | None, str]:
    rel_path = to_rel(path)
    stat = path.stat()
    existing = _find_existing_file(db, rel_path)
    if (
        existing
        and existing.size == stat.st_size
        and abs(existing.mtime - stat.st_mtime) < 0.001
        and existing.parse_status == "parsed"
        and (existing.parse_metadata or {}).get("parser_version") == PARSER_VERSION
    ):
        return existing, None, "skipped"

    digest = sha256_file(
        path, None if from_inbox else settings.sync_hash_limit_bytes
    )
    if existing is None:
        existing = FileEntry(
            path=rel_path,
            original_name=path.name,
            ext=path.suffix.lower(),
            size=stat.st_size,
            mtime=stat.st_mtime,
            sha256=digest,
            mime=guess_mime(path.name),
        )
        db.add(existing)
        db.flush()
    else:
        existing.size = stat.st_size
        existing.mtime = stat.st_mtime
        existing.sha256 = digest or existing.sha256
        existing.missing_at = None

    if digest:
        duplicate = db.scalar(
            select(FileEntry)
            .join(Artifact, Artifact.file_id == FileEntry.id)
            .where(
                FileEntry.sha256 == digest,
                FileEntry.id != existing.id,
                Artifact.status == "active",
            )
        )
        if duplicate:
            existing.duplicate_of_id = duplicate.id
            existing.parse_status = "parsed"
            existing.parsed_at = datetime.now(timezone.utc)
            db.commit()
            return existing, None, "duplicate"

    result = parse_file(path, rel_path, deep=deep)
    existing.parse_status = "parsed"
    existing.parse_error = result.extra.get("parse_error")
    existing.parse_metadata = result.extra
    existing.parsed_at = datetime.now(timezone.utc)
    existing.sha256 = digest or existing.sha256

    artifact = db.scalar(
        select(Artifact).where(Artifact.file_id == existing.id, Artifact.status != "trashed")
    )
    if artifact is None:
        app = _get_or_create_app(
            db, result.product_name or path.stem, result.company, result.description
        )
        if result.icon_bytes and not app.icon_path:
            app.icon_path = save_icon(app, result.icon_bytes, result.icon_ext)

        label = result.version
        version = _get_or_create_version(db, app, label) if label else None
        artifact = Artifact(
            app_id=app.id,
            version_id=version.id if version else None,
            file_id=existing.id,
            entry_type="file",
            category=result.category_hint or "other",
            platform=result.platform,
            arch=result.arch,
            version_label=label,
            confidence=result.confidence,
            recognized_by="auto",
            display_name=path.name,
            from_inbox=from_inbox,
            source_id=source_id,
            extra=result.extra,
        )
        db.add(artifact)
        db.flush()
        from app.services import ai

        ai.auto_recognize(db, artifact)
        preview = naming.preview(db, artifact)
        artifact.naming_dirty = preview["filename"] != path.name
    else:
        app = artifact.app
        incoming_name = clean_product_name(result.product_name or path.stem)
        active_count = sum(1 for item in app.artifacts if item.status != "trashed")
        if (
            artifact.recognized_by == "auto"
            and incoming_name
            and normalize_name(incoming_name) != normalize_name(app.name)
            and active_count == 1
            and result.confidence >= max(artifact.confidence, 0.65)
        ):
            new_app = _get_or_create_app(
                db, result.product_name or path.stem, result.company, result.description
            )
            if new_app.id != app.id:
                old_app = app
                artifact.app = new_app
                artifact.version = None
                app = new_app
                db.flush()
                remaining = db.scalar(
                    select(func.count(Artifact.id)).where(Artifact.app_id == old_app.id)
                )
                if not remaining:
                    db.delete(old_app)
                    db.flush()

        if artifact.recognized_by == "auto":
            artifact.category = result.category_hint or artifact.category
            artifact.platform = result.platform or artifact.platform
            artifact.arch = result.arch or artifact.arch
            artifact.confidence = max(artifact.confidence, result.confidence)
            artifact.version_label = result.version or artifact.version_label
        artifact.extra = {**artifact.extra, **result.extra}
        if result.icon_bytes and (
            not app.icon_path or not (settings.icon_dir / app.icon_path).exists()
        ):
            app.icon_path = save_icon(app, result.icon_bytes, result.icon_ext)
        label = result.version or artifact.version_label
        version = _get_or_create_version(db, app, label) if label else None
        artifact.version_id = version.id if version else artifact.version_id
        artifact.status = "active"
        if artifact.recognized_by == "auto":
            from app.services import ai

            ai.auto_recognize(db, artifact)

    db.commit()
    return existing, artifact, "imported"


def scan_source(db: Session, source: Source, deep: bool = False) -> ScanSummary:
    summary = ScanSummary()
    root = resolve_rel(source.path)
    is_root = source.path in {".", ""}
    if not root.exists():
        raise FileNotFoundError("来源目录不存在")
    for path in iter_files(root, skip_managed=is_root):
        summary.scanned += 1
        try:
            _file, artifact, status = ingest_file(
                db, path, source_id=source.id, from_inbox=False, deep=deep
            )
            if status == "imported":
                summary.imported += 1
                if artifact:
                    summary.artifact_ids.append(artifact.id)
            elif status == "duplicate":
                summary.duplicate += 1
            else:
                summary.skipped += 1
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            summary.failed += 1
            summary.errors.append(f"{path.name}: {exc}")
            logger.exception("导入失败 %s", path)
    source.last_scan_at = datetime.now(timezone.utc)
    db.commit()
    return summary


def scan_inbox(db: Session, deep: bool = False) -> ScanSummary:
    summary = ScanSummary()
    for path in iter_files(settings.inbox_dir):
        summary.scanned += 1
        try:
            _file, artifact, status = ingest_file(
                db, path, source_id=None, from_inbox=True, deep=deep
            )
            if status == "imported":
                summary.imported += 1
                if artifact:
                    summary.artifact_ids.append(artifact.id)
            elif status == "duplicate":
                summary.duplicate += 1
            else:
                summary.skipped += 1
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            summary.failed += 1
            summary.errors.append(f"{path.name}: {exc}")
            logger.exception("收件箱导入失败 %s", path)
    return summary


def reconcile_library(db: Session) -> dict:
    missing = 0
    files = db.scalars(select(FileEntry).where(FileEntry.path.like("Z/%"))).all()
    for file_entry in files:
        path = resolve_rel(file_entry.path)
        if not path.exists():
            file_entry.missing_at = datetime.now(timezone.utc)
            for artifact in file_entry.artifacts:
                if artifact.status == "active":
                    artifact.status = "missing"
            missing += 1
        else:
            file_entry.missing_at = None
            for artifact in file_entry.artifacts:
                if artifact.status == "missing":
                    artifact.status = "active"
    db.commit()
    return {"checked": len(files), "missing": missing}


def ensure_managed_dirs() -> None:
    settings.ensure_dirs()
