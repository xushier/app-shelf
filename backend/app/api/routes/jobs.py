from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin
from app.db import get_db
from app.models import Job, User
from app.schemas import JobOut, OkResponse, Page

router = APIRouter(prefix="/jobs", tags=["jobs"])


@router.get("", response_model=Page[JobOut])
def list_jobs(
    status_filter: str | None = None,
    type_filter: str | None = None,
    page: int = 1,
    page_size: int = 30,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Page[JobOut]:
    page = max(page, 1)
    page_size = max(1, min(page_size, 100))
    query = select(Job)
    if status_filter:
        query = query.where(Job.status == status_filter)
    if type_filter:
        query = query.where(Job.type == type_filter)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    jobs = db.scalars(
        query.order_by(Job.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return Page[JobOut](
        items=[JobOut.model_validate(job) for job in jobs],
        total=total,
        page=page,
        page_size=page_size,
    )


FINISHED_STATUSES = ("success", "failed", "canceled")


@router.delete("", response_model=OkResponse)
def clear_finished_jobs(
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OkResponse:
    result = db.execute(delete(Job).where(Job.status.in_(FINISHED_STATUSES)))
    db.commit()
    return OkResponse(message=f"已清除 {result.rowcount or 0} 条已结束任务")


@router.delete("/{job_id}", response_model=OkResponse)
def delete_job(
    job_id: int,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OkResponse:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="任务不存在")
    if job.status not in FINISHED_STATUSES:
        raise HTTPException(status_code=400, detail="等待中或运行中的任务不能删除")
    db.delete(job)
    db.commit()
    return OkResponse(message="任务记录已删除")


@router.get("/{job_id}", response_model=JobOut)
def get_job(
    job_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JobOut:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="任务不存在")
    return JobOut.model_validate(job)


@router.post("/{job_id}/cancel", response_model=OkResponse)
def cancel_job(
    job_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OkResponse:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="任务不存在")
    if job.status != "pending":
        raise HTTPException(status_code=400, detail="只能取消等待中的任务")
    job.status = "canceled"
    db.commit()
    return OkResponse(message="任务已取消")
