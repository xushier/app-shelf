from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_perm
from app.db import get_db
from app.models import LinkWatch, User
from app.schemas import LinkCreate, LinkImportRequest, LinkOut, LinkUpdate, OkResponse
from app.services import jobs, watcher

router = APIRouter(prefix="/links", tags=["links"])


@router.get("", response_model=list[LinkOut])
def list_links(
    user: User = Depends(require_perm("manage_links")), db: Session = Depends(get_db)
) -> list[LinkOut]:
    links = db.scalars(select(LinkWatch).order_by(LinkWatch.id.desc())).all()
    return [LinkOut.model_validate(link) for link in links]


@router.post("", response_model=LinkOut)
def create_link(
    payload: LinkCreate,
    user: User = Depends(require_perm("manage_links")),
    db: Session = Depends(get_db),
) -> LinkOut:
    if payload.mode not in {"direct", "json"}:
        raise HTTPException(status_code=400, detail="模式无效")
    if payload.mode == "json" and not payload.json_path_url:
        raise HTTPException(status_code=400, detail="JSON 模式需要下载地址路径")
    link = LinkWatch(**payload.model_dump())
    db.add(link)
    db.commit()
    db.refresh(link)
    return LinkOut.model_validate(link)


@router.post("/import", response_model=OkResponse)
def import_link(
    payload: LinkImportRequest,
    user: User = Depends(require_perm("upload")),
    db: Session = Depends(get_db),
) -> OkResponse:
    try:
        artifact = watcher.import_url(db, payload.url.strip())
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if artifact is None:
        return OkResponse(message="文件已存在，未重复导入")
    label = artifact.display_name or (artifact.file.path if artifact.file else "文件")
    return OkResponse(message=f"已下载并导入：{label}")


@router.patch("/{link_id}", response_model=LinkOut)
def update_link(
    link_id: int,
    payload: LinkUpdate,
    user: User = Depends(require_perm("manage_links")),
    db: Session = Depends(get_db),
) -> LinkOut:
    link = db.get(LinkWatch, link_id)
    if link is None:
        raise HTTPException(status_code=404, detail="监控项不存在")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(link, field, value)
    db.commit()
    db.refresh(link)
    return LinkOut.model_validate(link)


@router.delete("/{link_id}", response_model=OkResponse)
def delete_link(
    link_id: int,
    user: User = Depends(require_perm("manage_links")),
    db: Session = Depends(get_db),
) -> OkResponse:
    link = db.get(LinkWatch, link_id)
    if link is None:
        raise HTTPException(status_code=404, detail="监控项不存在")
    db.delete(link)
    db.commit()
    return OkResponse(message="监控项已删除")


@router.post("/{link_id}/check", response_model=OkResponse)
def check_now(
    link_id: int,
    user: User = Depends(require_perm("manage_links")),
    db: Session = Depends(get_db),
) -> OkResponse:
    link = db.get(LinkWatch, link_id)
    if link is None:
        raise HTTPException(status_code=404, detail="监控项不存在")
    job = jobs.enqueue(db, "check_link", {"watch_id": link.id}, priority=40, created_by=user.id)
    return OkResponse(message=f"检查任务 #{job.id} 已入队")
