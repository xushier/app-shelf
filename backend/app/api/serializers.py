from __future__ import annotations

from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.constants import CATEGORY_LABELS
from app.models import App, AppVisibility, Artifact, Source, User
from app.services import naming
from app.services.storage import resolve_rel


def icon_url(app: App) -> str | None:
    return f"/api/apps/{app.id}/icon" if app.icon_path else None


def visibility_filter(user: User):
    return ~App.id.in_(
        select(AppVisibility.app_id).where(
            AppVisibility.user_id == user.id, AppVisibility.hidden.is_(True)
        )
    )


def can_view(db: Session, app_id: int, user: User) -> bool:
    if user.role == "admin":
        return True
    hidden = db.scalar(
        select(AppVisibility).where(
            AppVisibility.app_id == app_id, AppVisibility.user_id == user.id
        )
    )
    return not (hidden and hidden.hidden)


def file_exists(artifact: Artifact) -> bool:
    if not artifact.file:
        return False
    try:
        return resolve_rel(artifact.file.path).exists()
    except Exception:  # noqa: BLE001
        return False


def artifact_out(
    db: Session, artifact: Artifact, include_preview: bool = False
) -> dict:
    file_entry = artifact.file
    source = db.get(Source, artifact.source_id) if artifact.source_id else None
    if source is not None:
        source_type, source_label = "source", source.name
    elif artifact.source_url:
        source_type, source_label = "link", "链接下载"
    elif artifact.from_inbox:
        source_type, source_label = "upload", "网页上传"
    else:
        source_type, source_label = "local", "本地文件夹"
    data = {
        "id": artifact.id,
        "app_id": artifact.app_id,
        "version_id": artifact.version_id,
        "file_id": artifact.file_id,
        "entry_type": artifact.entry_type,
        "category": artifact.category,
        "category_label": CATEGORY_LABELS.get(artifact.category, artifact.category),
        "platform": artifact.platform,
        "arch": artifact.arch,
        "item_name": artifact.item_name,
        "credit": artifact.credit,
        "origin": artifact.origin,
        "variant": artifact.variant,
        "version_label": artifact.version_label,
        "note": artifact.note,
        "source_url": artifact.source_url,
        "confidence": artifact.confidence,
        "recognized_by": artifact.recognized_by,
        "status": artifact.status,
        "naming_dirty": artifact.naming_dirty,
        "from_inbox": artifact.from_inbox,
        "source_type": source_type,
        "source_label": source_label,
        "display_name": artifact.display_name,
        "extra": artifact.extra or {},
        "updated_at": artifact.updated_at,
        "file": {
            "id": file_entry.id,
            "path": file_entry.path,
            "size": file_entry.size,
            "ext": file_entry.ext,
            "sha256": file_entry.sha256,
            "exists": file_exists(artifact),
            "parse_status": file_entry.parse_status,
        }
        if file_entry
        else None,
        "download_url": f"/api/artifacts/{artifact.id}/download"
        if artifact.entry_type == "file" and artifact.status == "active" and file_entry
        else None,
        "target_path": None,
    }
    if include_preview and artifact.entry_type == "file":
        try:
            preview = naming.preview(db, artifact)
            data["target_path"] = preview["target_path"]
        except Exception:  # noqa: BLE001
            data["target_path"] = None
    return data


def app_list_item(app: App) -> dict:
    active = [item for item in app.artifacts if item.status != "trashed"]
    categories = sorted({item.category for item in active})
    platforms = sorted({item.platform for item in active if item.platform})
    total_size = sum(item.file.size for item in active if item.file)
    low = any(item.confidence < 0.65 for item in active)
    return {
        "id": app.id,
        "name": app.name,
        "developer": app.developer,
        "category": app.category,
        "description": app.description,
        "icon_url": icon_url(app),
        "latest_version": app.latest_version_label,
        "artifact_count": len(active),
        "categories": categories,
        "platforms": platforms,
        "total_size": total_size,
        "low_confidence": low,
        "tags": sorted(tag.name for tag in app.tags),
        "updated_at": app.updated_at,
    }


def app_detail(db: Session, app: App, public_token: str | None = None) -> dict:
    active = sorted(
        [item for item in app.artifacts if item.status != "trashed"],
        key=lambda item: (item.category, item.platform or "", item.version_label or ""),
    )
    artifacts = []
    for item in active:
        data = artifact_out(db, item, include_preview=True)
        if public_token and data["download_url"]:
            data["download_url"] = (
                f"/api/public/apps/{public_token}/download/{item.id}"
            )
        artifacts.append(data)
    return {
        "id": app.id,
        "name": app.name,
        "developer": app.developer,
        "category": app.category,
        "description": app.description,
        "install_guide": app.install_guide,
        "screenshots": [
            value for value in (app.screenshots or []) if isinstance(value, str) and value
        ],
        "icon_url": (
            f"/api/public/apps/{public_token}/icon"
            if public_token and app.icon_path
            else icon_url(app)
        ),
        "latest_version": app.latest_version_label,
        "tags": [
            {"id": tag.id, "name": tag.name, "color": tag.color} for tag in app.tags
        ],
        "versions": [
            {
                "id": version.id,
                "label": version.label,
                "channel": version.channel,
                "is_latest": version.is_latest,
                "release_date": version.release_date,
            }
            for version in sorted(
                app.versions, key=lambda item: item.sort_key, reverse=True
            )
        ],
        "artifacts": artifacts,
        "created_at": app.created_at,
        "updated_at": app.updated_at,
    }
