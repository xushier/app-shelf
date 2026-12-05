from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.routes.files import file_response
from app.api.serializers import can_view
from app.db import get_db
from app.models import Artifact, ShareLink, User
from app.schemas import (
    OkResponse,
    ShareCreate,
    ShareOut,
    SharePublicInfo,
    ShareTicket,
    ShareUnlock,
)
from app.security import (
    create_share_ticket,
    decode_share_ticket,
    hash_password,
    verify_password,
)
from app.services.storage import resolve_rel

router = APIRouter(tags=["shares"])


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _share_out(share: ShareLink, request: Request) -> ShareOut:
    return ShareOut(
        id=share.id,
        token=share.token,
        artifact_id=share.artifact_id,
        url=f"/share/{share.token}",
        has_password=bool(share.password_hash),
        expires_at=share.expires_at,
        max_downloads=share.max_downloads,
        download_count=share.download_count,
        created_at=share.created_at,
    )


def _valid(db: Session, token: str) -> ShareLink:
    share = db.scalar(select(ShareLink).where(ShareLink.token == token))
    if share is None or share.revoked_at is not None:
        raise HTTPException(status_code=404, detail="分享不存在或已撤销")
    expires = _aware(share.expires_at)
    if expires and expires < datetime.now(timezone.utc):
        raise HTTPException(status_code=410, detail="分享已过期")
    if share.max_downloads is not None and share.download_count >= share.max_downloads:
        raise HTTPException(status_code=410, detail="分享下载次数已用完")
    return share


@router.get("/shares", response_model=list[ShareOut])
def list_shares(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ShareOut]:
    query = select(ShareLink).order_by(ShareLink.created_at.desc())
    if user.role != "admin":
        query = query.where(ShareLink.created_by == user.id)
    shares = db.scalars(query).all()
    return [_share_out(share, request) for share in shares]


@router.post("/shares", response_model=ShareOut)
def create_share(
    payload: ShareCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareOut:
    artifact = db.get(Artifact, payload.artifact_id)
    if artifact is None or not can_view(db, artifact.app_id, user):
        raise HTTPException(status_code=404, detail="产物不存在")
    if artifact.entry_type != "file" or not artifact.file or artifact.status != "active":
        raise HTTPException(status_code=400, detail="该产物无法分享")
    expires_at = None
    if payload.expires_in_days:
        expires_at = datetime.now(timezone.utc) + timedelta(days=payload.expires_in_days)
    share = ShareLink(
        token=secrets.token_urlsafe(24),
        artifact_id=artifact.id,
        password_hash=hash_password(payload.password) if payload.password else None,
        expires_at=expires_at,
        max_downloads=payload.max_downloads,
        created_by=user.id,
    )
    db.add(share)
    db.commit()
    db.refresh(share)
    return _share_out(share, request)


@router.delete("/shares/{share_id}", response_model=OkResponse)
def revoke_share(
    share_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OkResponse:
    share = db.get(ShareLink, share_id)
    if share is None:
        raise HTTPException(status_code=404, detail="分享不存在")
    if user.role != "admin" and share.created_by != user.id:
        raise HTTPException(status_code=403, detail="无权撤销该分享")
    share.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return OkResponse(message="分享已撤销")


@router.get("/public/shares/{token}", response_model=SharePublicInfo)
def public_share_info(token: str, db: Session = Depends(get_db)) -> SharePublicInfo:
    share = _valid(db, token)
    artifact = db.get(Artifact, share.artifact_id)
    if artifact is None or artifact.status != "active":
        raise HTTPException(status_code=404, detail="分享内容不存在")
    remaining = None
    if share.max_downloads is not None:
        remaining = max(share.max_downloads - share.download_count, 0)
    return SharePublicInfo(
        token=token,
        app_name=artifact.app.name if artifact.app else "应用",
        display_name=artifact.display_name or (artifact.file.path if artifact.file else None),
        size=artifact.file.size if artifact.file else 0,
        requires_password=bool(share.password_hash),
        expires_at=share.expires_at,
        remaining_downloads=remaining,
    )


@router.post("/public/shares/{token}/unlock", response_model=ShareTicket)
def unlock_share(
    token: str, payload: ShareUnlock, db: Session = Depends(get_db)
) -> ShareTicket:
    share = _valid(db, token)
    if share.password_hash and not verify_password(payload.password, share.password_hash):
        raise HTTPException(status_code=403, detail="口令错误")
    return ShareTicket(ticket=create_share_ticket(share.id))


@router.get("/public/shares/{token}/download")
def download_share(
    token: str,
    request: Request,
    ticket: str | None = None,
    db: Session = Depends(get_db),
):
    share = _valid(db, token)
    if share.password_hash:
        if not ticket or decode_share_ticket(ticket) != share.id:
            raise HTTPException(status_code=403, detail="需要先使用口令解锁")
    artifact = db.get(Artifact, share.artifact_id)
    if artifact is None or not artifact.file or artifact.status != "active":
        raise HTTPException(status_code=404, detail="文件不可用")
    if share.max_downloads is not None and share.download_count >= share.max_downloads:
        raise HTTPException(status_code=410, detail="下载次数已用完")
    path = resolve_rel(artifact.file.path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="文件不存在")
    share.download_count += 1
    db.commit()
    return file_response(
        path, Path(artifact.file.path).name, request.headers.get("range")
    )
