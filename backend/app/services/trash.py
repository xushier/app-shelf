from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Artifact, Operation
from app.services.storage import move_atomic, resolve_rel, to_rel, unique_path


def trash_artifact(db: Session, artifact: Artifact, actor_id: int | None = None) -> dict:
    if artifact.status == "trashed":
        return {"artifact_id": artifact.id, "status": "already_trashed"}
    file_entry = artifact.file
    if artifact.entry_type != "file" or file_entry is None:
        artifact.status = "trashed"
        db.commit()
        return {"artifact_id": artifact.id, "status": "trashed"}
    source = resolve_rel(file_entry.path)
    if not source.exists():
        artifact.status = "missing"
        db.commit()
        return {"artifact_id": artifact.id, "status": "missing"}
    target = unique_path(settings.trash_dir / f"{artifact.id}-{source.name}")
    expected = source.stat().st_size
    operation = Operation(
        actor_id=actor_id,
        action="trash",
        target_type="artifact",
        target_id=artifact.id,
        before={"path": file_entry.path},
        status="pending",
    )
    db.add(operation)
    db.flush()
    try:
        move_atomic(source, target)
        if target.stat().st_size != expected:
            raise OSError("移入回收站校验失败")
        operation.after = {"path": to_rel(target)}
        operation.status = "success"
        artifact.status = "trashed"
        file_entry.path = to_rel(target)
        file_entry.missing_at = datetime.now(timezone.utc)
        db.commit()
        return {"artifact_id": artifact.id, "status": "trashed", "path": to_rel(target)}
    except Exception as exc:  # noqa: BLE001
        operation.status = "failed"
        operation.message = str(exc)
        db.commit()
        raise


def restore_artifact(db: Session, artifact: Artifact, actor_id: int | None = None) -> dict:
    if artifact.status != "trashed" or artifact.file is None:
        return {"artifact_id": artifact.id, "status": "not_trashed"}
    file_entry = artifact.file
    operation = db.scalar(
        select(Operation)
        .where(
            Operation.target_type == "artifact",
            Operation.target_id == artifact.id,
            Operation.action == "trash",
            Operation.status == "success",
        )
        .order_by(Operation.id.desc())
    )
    original = (operation.before or {}).get("path") if operation else None
    current = resolve_rel(file_entry.path)
    if not current.exists():
        raise FileNotFoundError("回收站文件不存在")
    anchor = settings.inbox_dir if not original else settings.mount_root
    target = resolve_rel(original) if original else settings.inbox_dir / current.name
    try:
        target.relative_to(anchor)
    except ValueError:
        target = settings.inbox_dir / current.name
    if not target.parent.exists():
        target = settings.inbox_dir / current.name
    target = unique_path(target)
    move_atomic(current, target)
    file_entry.path = to_rel(target)
    file_entry.missing_at = None
    artifact.status = "active"
    db.add(
        Operation(
            actor_id=actor_id,
            action="restore",
            target_type="artifact",
            target_id=artifact.id,
            before={"path": to_rel(current)},
            after={"path": to_rel(target)},
            status="success",
        )
    )
    db.commit()
    return {"artifact_id": artifact.id, "status": "restored", "path": to_rel(target)}


def trash_items(db: Session) -> list[dict]:
    rows = db.scalars(select(Artifact).where(Artifact.status == "trashed")).all()
    items = []
    for artifact in rows:
        file_entry = artifact.file
        items.append(
            {
                "id": artifact.id,
                "artifact_id": artifact.id,
                "app_name": artifact.app.name if artifact.app else None,
                "name": Path(file_entry.path).name if file_entry else artifact.display_name or "",
                "path": file_entry.path if file_entry else None,
                "size": file_entry.size if file_entry else 0,
                "deleted_at": artifact.updated_at,
            }
        )
    return items


def purge_one(db: Session, artifact: Artifact) -> dict:
    artifact_id = artifact.id
    file_id = artifact.file_id
    file_entry = artifact.file
    removed = False
    if file_entry:
        path = resolve_rel(file_entry.path)
        try:
            path.relative_to(settings.trash_dir)
        except ValueError:
            path = None
        if path and path.exists():
            path.unlink()
            removed = True
    db.delete(artifact)
    db.flush()
    if file_entry:
        remaining = db.scalar(
            select(Artifact.id).where(Artifact.file_id == file_id).limit(1)
        )
        if remaining is None:
            db.delete(file_entry)
    db.commit()
    return {"artifact_id": artifact_id, "removed": removed}


def purge_expired(db: Session) -> dict:
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.trash_retention_days)
    rows = db.scalars(select(Artifact).where(Artifact.status == "trashed")).all()
    purged = 0
    for artifact in rows:
        updated = artifact.updated_at
        if updated and updated.tzinfo is None:
            updated = updated.replace(tzinfo=timezone.utc)
        if updated and updated < cutoff:
            purge_one(db, artifact)
            purged += 1
    return {"purged": purged}
