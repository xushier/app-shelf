from __future__ import annotations

import re
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.constants import (
    CATEGORY_LABELS,
    DEFAULT_DIR_TEMPLATES,
    DEFAULT_FILENAME_TEMPLATES,
)
from app.models import App, Artifact, FileEntry, Setting
from app.services.storage import safe_dirname, safe_filename

TEMPLATE_KEY = "naming.templates"
DIR_TEMPLATE_KEY = "organize.templates"


def _load_templates(db: Session, key: str, defaults: dict[str, str]) -> dict[str, str]:
    setting = db.get(Setting, key)
    values = dict(defaults)
    if setting and isinstance(setting.value, dict):
        values.update({k: v for k, v in setting.value.items() if isinstance(v, str)})
    return values


def naming_templates(db: Session) -> dict[str, str]:
    return _load_templates(db, TEMPLATE_KEY, DEFAULT_FILENAME_TEMPLATES)


def dir_templates(db: Session) -> dict[str, str]:
    return _load_templates(db, DIR_TEMPLATE_KEY, DEFAULT_DIR_TEMPLATES)


def build_context(app: App, artifact: Artifact, file_entry: FileEntry | None) -> dict[str, str]:
    ext = ""
    year = ""
    if file_entry:
        ext = Path(file_entry.path).suffix.lower()
        try:
            from datetime import datetime

            year = str(datetime.fromtimestamp(file_entry.mtime).year)
        except (OSError, ValueError, OverflowError):
            year = ""
    return {
        "app": app.name or "",
        "developer": app.developer or "",
        "app_category": app.category or "",
        "version": artifact.version_label or "",
        "platform": artifact.platform or "",
        "arch": artifact.arch or "",
        "item": artifact.item_name or "",
        "category": CATEGORY_LABELS.get(artifact.category, artifact.category),
        "credit": artifact.credit or "",
        "origin": artifact.origin or "",
        "variant": artifact.variant or "",
        "note": artifact.note or "",
        "ext": ext.lstrip("."),
        "year": year,
    }


def render_template(template: str, context: dict[str, str]) -> str:
    rendered = template
    for key, value in context.items():
        rendered = rendered.replace("{" + key + "}", value or "")
    rendered = re.sub(r"\{[a-z_]+\}", "", rendered)
    rendered = re.sub(r"[_\-\s]{2,}", "_", rendered)
    rendered = re.sub(r"^[_\-\s]+|[_\-\s]+$", "", rendered)
    return rendered


def build_filename(
    app: App,
    artifact: Artifact,
    file_entry: FileEntry | None,
    templates: dict[str, str] | None = None,
) -> str:
    templates = templates or DEFAULT_FILENAME_TEMPLATES
    template = templates.get(artifact.category) or templates.get("other") or "{app}_{version}"
    context = build_context(app, artifact, file_entry)
    rendered = render_template(template, context)
    ext = Path(file_entry.path).suffix if file_entry else Path(artifact.source_url or "").suffix
    if "{ext}" not in template and ext:
        rendered = f"{rendered}{ext}"
    if not rendered or rendered == ext:
        rendered = f"{safe_filename(app.name or '未命名')}{ext}"
    stem = Path(rendered).stem
    suffix = Path(rendered).suffix
    stem = safe_filename(stem, fallback="未命名")
    return f"{stem[:160]}{suffix.lower()}"


def render_dir_segments(template: str, context: dict[str, str]) -> list[str]:
    rendered = render_template(template, context)
    segments = []
    for part in rendered.split("/"):
        if part.strip():
            segments.append(safe_dirname(part.strip()))
    return segments


def app_root_dir(db: Session, app: App, context: dict[str, str]) -> Path:
    base = settings.library_dir
    if app.category:
        base = base / safe_dirname(app.category, fallback="未分类")
    name = safe_dirname(app.name, fallback=f"App {app.id}")
    same_name = db.scalar(
        select(func.count(App.id)).where(App.name == app.name, App.id != app.id)
    )
    if same_name:
        name = f"{name} ({app.id})"
    return base / name


def target_dir(
    db: Session,
    app: App,
    artifact: Artifact,
    file_entry: FileEntry | None,
    templates: dict[str, str] | None = None,
) -> Path:
    templates = templates or dir_templates(db)
    context = build_context(app, artifact, file_entry)
    root = app_root_dir(db, app, context)
    template = templates.get(artifact.category) or ""
    return root.joinpath(*render_dir_segments(template, context)) if template else root


def target_path(
    db: Session,
    app: App,
    artifact: Artifact,
    file_entry: FileEntry | None,
    templates: dict[str, str] | None = None,
    filename_templates: dict[str, str] | None = None,
) -> Path:
    directory = target_dir(db, app, artifact, file_entry, templates)
    filename = build_filename(app, artifact, file_entry, filename_templates)
    return directory / filename


def relative_to_mount(path: Path) -> str:
    try:
        return path.resolve().relative_to(settings.mount_root).as_posix()
    except ValueError:
        return path.as_posix()


def preview(db: Session, artifact: Artifact) -> dict:
    app = artifact.app
    file_entry = artifact.file
    name = build_filename(app, artifact, file_entry, naming_templates(db))
    directory = target_dir(db, app, artifact, file_entry)
    current = Path(file_entry.path).name if file_entry else None
    return {
        "artifact_id": artifact.id,
        "filename": name,
        "current_name": current,
        "target_dir": relative_to_mount(directory),
        "target_path": relative_to_mount(directory / name),
        "changed": current != name,
        "naming_dirty": artifact.naming_dirty,
    }
