from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import require_perm
from app.db import get_db
from app.models import Artifact, User
from app.schemas import OkResponse, TrashItem
from app.services import trash as trash_service
from app.services.storage import human_size

router = APIRouter(prefix="/trash", tags=["trash"])


@router.get("", response_model=list[TrashItem])
def list_trash(
    user: User = Depends(require_perm("delete")), db: Session = Depends(get_db)
) -> list[TrashItem]:
    return [TrashItem(**item) for item in trash_service.trash_items(db)]


@router.post("/{artifact_id}/restore", response_model=OkResponse)
def restore(
    artifact_id: int,
    user: User = Depends(require_perm("delete")),
    db: Session = Depends(get_db),
) -> OkResponse:
    artifact = db.get(Artifact, artifact_id)
    if artifact is None or artifact.status != "trashed":
        raise HTTPException(status_code=404, detail="回收站条目不存在")
    try:
        result = trash_service.restore_artifact(db, artifact, actor_id=user.id)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return OkResponse(message=f"已恢复到 {result.get('path')}")


@router.delete("/{artifact_id}", response_model=OkResponse)
def purge(
    artifact_id: int,
    user: User = Depends(require_perm("delete")),
    db: Session = Depends(get_db),
) -> OkResponse:
    artifact = db.get(Artifact, artifact_id)
    if artifact is None or artifact.status != "trashed":
        raise HTTPException(status_code=404, detail="回收站条目不存在")
    trash_service.purge_one(db, artifact)
    return OkResponse(message="已彻底删除")
