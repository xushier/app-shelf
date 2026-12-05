from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_perm
from app.config import settings
from app.db import get_db
from app.models import Source, User
from app.schemas import (
    OkResponse,
    ScanRequest,
    SourceCreate,
    SourceOut,
    SourceUpdate,
    StorageStatus,
)
from app.services import jobs, storage

router = APIRouter(tags=["sources"])


def _source_out(source: Source) -> SourceOut:
    try:
        exists = storage.resolve_rel(source.path).exists()
    except storage.StorageError:
        exists = False
    return SourceOut(
        id=source.id,
        name=source.name,
        path=source.path,
        is_active=source.is_active,
        auto_rename=source.auto_rename,
        auto_organize=source.auto_organize,
        confidence_threshold=source.confidence_threshold,
        category_filters=source.category_filters or [],
        last_scan_at=source.last_scan_at,
        created_at=source.created_at,
        inbox_in_sync=storage.inbox_in_sync(source.path) if source.is_active else False,
        library_in_sync=storage.library_in_sync(source.path) if source.is_active else False,
        exists=exists,
    )


@router.get("/sources", response_model=list[SourceOut])
def list_sources(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[SourceOut]:
    sources = db.scalars(select(Source).order_by(Source.id)).all()
    return [_source_out(source) for source in sources]


@router.post("/sources", response_model=SourceOut)
def create_source(
    payload: SourceCreate,
    user: User = Depends(require_perm("manage_settings")),
    db: Session = Depends(get_db),
) -> SourceOut:
    try:
        path = storage.validate_source_path(payload.path)
    except storage.StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if payload.is_active:
        for item in db.scalars(select(Source)).all():
            item.is_active = False
    source = Source(
        name=payload.name,
        path=path,
        is_active=payload.is_active,
        auto_rename=payload.auto_rename,
        auto_organize=payload.auto_organize,
        confidence_threshold=payload.confidence_threshold,
        category_filters=payload.category_filters,
    )
    db.add(source)
    db.commit()
    db.refresh(source)
    return _source_out(source)


@router.patch("/sources/{source_id}", response_model=SourceOut)
def update_source(
    source_id: int,
    payload: SourceUpdate,
    user: User = Depends(require_perm("manage_settings")),
    db: Session = Depends(get_db),
) -> SourceOut:
    source = db.get(Source, source_id)
    if source is None:
        raise HTTPException(status_code=404, detail="来源不存在")
    values = payload.model_dump(exclude_unset=True)
    if "path" in values:
        try:
            values["path"] = storage.validate_source_path(values["path"])
        except storage.StorageError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    if values.get("is_active"):
        for item in db.scalars(select(Source)).all():
            if item.id != source.id:
                item.is_active = False
    for field, value in values.items():
        setattr(source, field, value)
    db.commit()
    db.refresh(source)
    return _source_out(source)


@router.delete("/sources/{source_id}", response_model=OkResponse)
def delete_source(
    source_id: int,
    user: User = Depends(require_perm("manage_settings")),
    db: Session = Depends(get_db),
) -> OkResponse:
    source = db.get(Source, source_id)
    if source is None:
        raise HTTPException(status_code=404, detail="来源不存在")
    db.delete(source)
    db.commit()
    return OkResponse(message="来源已删除，磁盘文件未变更")


@router.get("/storage/status", response_model=StorageStatus)
def storage_status(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> StorageStatus:
    total, free = storage.disk_usage()
    source = db.scalar(
        select(Source).where(Source.is_active.is_(True)).order_by(Source.id)
    )
    return StorageStatus(
        mount_root=str(settings.mount_root),
        data_dir=str(settings.data_dir),
        mount_writable=storage.mount_writable(),
        total_bytes=total,
        free_bytes=free,
        inbox_in_sync=storage.inbox_in_sync(source.path if source else None),
        library_in_sync=storage.library_in_sync(source.path if source else None),
        managed_dirs={
            "inbox": str(settings.inbox_dir),
            "Z": str(settings.library_dir),
            ".appmanager": str(settings.internal_dir),
        },
        source_path=source.path if source else None,
    )


@router.post("/scan", response_model=OkResponse)
def trigger_scan(
    payload: ScanRequest,
    user: User = Depends(require_perm("manage_settings")),
    db: Session = Depends(get_db),
) -> OkResponse:
    if payload.target == "library":
        job = jobs.enqueue(db, "reconcile_library", {}, priority=150, created_by=user.id)
        return OkResponse(message=f"对账任务 #{job.id} 已入队")
    if payload.target == "source" and payload.source_id:
        job = jobs.enqueue(
            db,
            "scan_source",
            {"source_id": payload.source_id},
            priority=60,
            created_by=user.id,
        )
        return OkResponse(message=f"扫描任务 #{job.id} 已入队")
    job = jobs.enqueue(db, "scan_inbox", {}, priority=60, created_by=user.id)
    return OkResponse(message=f"扫描任务 #{job.id} 已入队")
