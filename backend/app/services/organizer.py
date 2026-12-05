from __future__ import annotations

from pathlib import Path

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Artifact, FileEntry, Operation
from app.services import naming
from app.services.storage import StorageError, move_atomic, resolve_rel, to_rel, unique_path


def _cleanup_empty_dirs(start: Path) -> None:
    current = start
    inbox = settings.inbox_dir.resolve()
    while True:
        try:
            current.resolve().relative_to(inbox)
        except ValueError:
            return
        if current.resolve() == inbox:
            return
        try:
            current.rmdir()
        except OSError:
            return
        current = current.parent


def _move_file(
    db: Session,
    artifact: Artifact,
    file_entry: FileEntry,
    target: Path,
    action: str,
    actor_id: int | None,
    job_id: int | None,
) -> dict:
    source = resolve_rel(file_entry.path)
    if not source.exists():
        raise StorageError("源文件不存在")
    target = unique_path(target)
    before = {"path": file_entry.path, "name": source.name}
    operation = Operation(
        job_id=job_id,
        actor_id=actor_id,
        action=action,
        target_type="artifact",
        target_id=artifact.id,
        before=before,
        status="pending",
    )
    db.add(operation)
    db.flush()
    try:
        expected_size = source.stat().st_size
        move_atomic(source, target)
        if not target.exists() or target.stat().st_size != expected_size:
            raise StorageError("移动后校验失败")
        new_rel = to_rel(target)
        file_entry.path = new_rel
        file_entry.missing_at = None
        artifact.display_name = target.name
        artifact.naming_dirty = False
        operation.after = {"path": new_rel, "name": target.name}
        operation.status = "success"
        db.flush()
        _cleanup_empty_dirs(source.parent)
        return {"path": new_rel, "name": target.name, "app_id": artifact.app_id}
    except Exception as exc:
        operation.status = "failed"
        operation.message = str(exc)
        db.flush()
        if target.exists() and not source.exists():
            try:
                move_atomic(target, source)
            except Exception:  # noqa: BLE001
                pass
        raise


def rename_artifact(
    db: Session,
    artifact: Artifact,
    actor_id: int | None = None,
    job_id: int | None = None,
) -> dict:
    if artifact.entry_type != "file" or not artifact.file:
        raise StorageError("仅文件产物支持重命名")
    file_entry = artifact.file
    source = resolve_rel(file_entry.path)
    directory = source.parent
    name = naming.build_filename(artifact.app, artifact, file_entry, naming.naming_templates(db))
    target = directory / name
    if target.resolve() == source.resolve():
        artifact.display_name = source.name
        artifact.naming_dirty = False
        db.flush()
        return {"path": file_entry.path, "name": source.name, "unchanged": True}
    return _move_file(db, artifact, file_entry, target, "rename", actor_id, job_id)


def organize_artifact(
    db: Session,
    artifact: Artifact,
    actor_id: int | None = None,
    job_id: int | None = None,
) -> dict:
    if artifact.entry_type != "file" or not artifact.file:
        raise StorageError("仅文件产物支持整理")
    file_entry = artifact.file
    target = naming.target_path(db, artifact.app, artifact, file_entry)
    source = resolve_rel(file_entry.path)
    if target.resolve() == source.resolve():
        artifact.display_name = source.name
        artifact.naming_dirty = False
        db.flush()
        return {"path": file_entry.path, "name": source.name, "unchanged": True}
    return _move_file(db, artifact, file_entry, target, "organize", actor_id, job_id)
