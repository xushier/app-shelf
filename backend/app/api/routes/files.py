from __future__ import annotations

import math
import shutil
import uuid
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_perm
from app.config import settings
from app.db import get_db
from app.models import UploadSession, User
from app.schemas import OkResponse, UploadInit, UploadOut
from app.services import jobs
from app.services.storage import safe_filename, unique_path

router = APIRouter(prefix="/uploads", tags=["uploads"])

CHUNK_READ = 1024 * 1024


def file_response(path: Path, filename: str, range_header: str | None) -> StreamingResponse:
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail="文件不存在")
    size = path.stat().st_size
    start, end = 0, size - 1
    status_code = 200
    headers = {
        "Accept-Ranges": "bytes",
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}",
    }
    if range_header and range_header.startswith("bytes="):
        spec = range_header[6:].split(",")[0].strip()
        if "-" in spec:
            left, _, right = spec.partition("-")
            try:
                if left:
                    start = int(left)
                    end = int(right) if right else size - 1
                else:
                    length = int(right)
                    start = max(size - length, 0)
            except ValueError as exc:
                raise HTTPException(
                    status_code=416,
                    detail="范围无效",
                    headers={"Content-Range": f"bytes */{size}"},
                ) from exc
            if start < 0 or start >= size or start > end:
                raise HTTPException(
                    status_code=416,
                    detail="范围无效",
                    headers={"Content-Range": f"bytes */{size}"},
                )
            end = min(end, size - 1)
            status_code = 206
            headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    length = max(end - start + 1, 0)
    headers["Content-Length"] = str(length)

    def iterator():
        with path.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(CHUNK_READ, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    return StreamingResponse(
        iterator(),
        status_code=status_code,
        media_type="application/octet-stream",
        headers=headers,
    )


def _session_for(db: Session, upload_id: str, user: User) -> UploadSession:
    session = db.scalar(select(UploadSession).where(UploadSession.upload_id == upload_id))
    if session is None:
        raise HTTPException(status_code=404, detail="上传会话不存在")
    if user.role != "admin" and session.user_id != user.id:
        raise HTTPException(status_code=403, detail="无权操作该上传")
    return session


def _upload_dir(upload_id: str) -> Path:
    return settings.tmp_dir / "uploads" / upload_id


@router.post("", response_model=UploadOut)
def create_upload(
    payload: UploadInit,
    user: User = Depends(require_perm("upload")),
    db: Session = Depends(get_db),
) -> UploadOut:
    if payload.size <= 0:
        raise HTTPException(status_code=400, detail="文件大小无效")
    if payload.size > settings.max_upload_bytes:
        raise HTTPException(status_code=400, detail="文件超过上传大小限制")
    chunk_size = payload.chunk_size or settings.chunk_size_bytes
    chunk_size = max(1024 * 1024, min(chunk_size, 64 * 1024 * 1024))
    total_chunks = math.ceil(payload.size / chunk_size)
    upload_id = uuid.uuid4().hex
    session = UploadSession(
        upload_id=upload_id,
        user_id=user.id,
        file_name=safe_filename(payload.file_name),
        size=payload.size,
        chunk_size=chunk_size,
        total_chunks=total_chunks,
        received_chunks=[],
    )
    db.add(session)
    db.commit()
    _upload_dir(upload_id).mkdir(parents=True, exist_ok=True)
    return UploadOut(
        upload_id=upload_id,
        file_name=session.file_name,
        size=session.size,
        chunk_size=session.chunk_size,
        total_chunks=session.total_chunks,
        received_chunks=[],
        status=session.status,
    )


@router.get("/{upload_id}", response_model=UploadOut)
def upload_status(
    upload_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UploadOut:
    session = _session_for(db, upload_id, user)
    return UploadOut(
        upload_id=session.upload_id,
        file_name=session.file_name,
        size=session.size,
        chunk_size=session.chunk_size,
        total_chunks=session.total_chunks,
        received_chunks=sorted(session.received_chunks),
        status=session.status,
    )


@router.put("/{upload_id}/chunks/{index}", response_model=UploadOut)
async def upload_chunk(
    upload_id: str,
    index: int,
    file: UploadFile = File(...),
    user: User = Depends(require_perm("upload")),
    db: Session = Depends(get_db),
) -> UploadOut:
    session = _session_for(db, upload_id, user)
    if session.status != "uploading":
        raise HTTPException(status_code=400, detail="上传已结束")
    if index < 0 or index >= session.total_chunks:
        raise HTTPException(status_code=400, detail="分片索引无效")
    folder = _upload_dir(upload_id)
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"{index}.part"
    written = 0
    with target.open("wb") as handle:
        while chunk := await file.read(CHUNK_READ):
            written += len(chunk)
            if written > session.chunk_size:
                target.unlink(missing_ok=True)
                raise HTTPException(status_code=400, detail="分片超过大小限制")
            handle.write(chunk)
    received = set(session.received_chunks or [])
    received.add(index)
    session.received_chunks = sorted(received)
    db.commit()
    return UploadOut(
        upload_id=session.upload_id,
        file_name=session.file_name,
        size=session.size,
        chunk_size=session.chunk_size,
        total_chunks=session.total_chunks,
        received_chunks=session.received_chunks,
        status=session.status,
    )


@router.post("/{upload_id}/complete", response_model=UploadOut)
def complete_upload(
    upload_id: str,
    user: User = Depends(require_perm("upload")),
    db: Session = Depends(get_db),
) -> UploadOut:
    session = _session_for(db, upload_id, user)
    folder = _upload_dir(upload_id)
    missing = [
        index
        for index in range(session.total_chunks)
        if not (folder / f"{index}.part").exists()
    ]
    if missing:
        raise HTTPException(
            status_code=400, detail=f"缺少分片: {missing[:10]}"
        )
    assembled = folder / "assembled.bin"
    with assembled.open("wb") as output:
        for index in range(session.total_chunks):
            with (folder / f"{index}.part").open("rb") as source:
                shutil.copyfileobj(source, output)
    if assembled.stat().st_size != session.size:
        assembled.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="合并后大小不一致")
    settings.inbox_dir.mkdir(parents=True, exist_ok=True)
    target = unique_path(settings.inbox_dir / session.file_name)
    shutil.move(str(assembled), target)
    shutil.rmtree(folder, ignore_errors=True)
    session.status = "done"
    db.commit()
    jobs.enqueue(db, "scan_inbox", {}, priority=80, created_by=user.id)
    return UploadOut(
        upload_id=session.upload_id,
        file_name=session.file_name,
        size=session.size,
        chunk_size=session.chunk_size,
        total_chunks=session.total_chunks,
        received_chunks=session.received_chunks,
        status=session.status,
    )


@router.delete("/{upload_id}", response_model=OkResponse)
def cancel_upload(
    upload_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OkResponse:
    session = _session_for(db, upload_id, user)
    shutil.rmtree(_upload_dir(upload_id), ignore_errors=True)
    db.delete(session)
    db.commit()
    return OkResponse(message="上传已取消")
