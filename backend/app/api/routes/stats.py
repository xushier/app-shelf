from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.serializers import visibility_filter
from app.db import get_db
from app.models import App, Artifact, FileEntry, Job, User
from app.schemas import DashboardStats

router = APIRouter(tags=["stats"])


@router.get("/dashboard/stats", response_model=DashboardStats)
def stats(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> DashboardStats:
    visible = select(App.id).where(visibility_filter(user)).subquery()
    apps = db.scalar(select(func.count()).select_from(visible)) or 0
    artifacts = (
        db.scalar(
            select(func.count(Artifact.id)).where(
                Artifact.app_id.in_(select(visible.c.id)), Artifact.status != "trashed"
            )
        )
        or 0
    )
    total_size = (
        db.scalar(
            select(func.coalesce(func.sum(FileEntry.size), 0)).where(
                FileEntry.id.in_(
                    select(Artifact.file_id).where(
                        Artifact.app_id.in_(select(visible.c.id)),
                        Artifact.status != "trashed",
                    )
                )
            )
        )
        or 0
    )
    missing = (
        db.scalar(
            select(func.count(Artifact.id)).where(
                Artifact.app_id.in_(select(visible.c.id)), Artifact.status == "missing"
            )
        )
        or 0
    )
    low = (
        db.scalar(
            select(func.count(Artifact.id)).where(
                Artifact.app_id.in_(select(visible.c.id)),
                Artifact.status != "trashed",
                Artifact.confidence < 0.65,
            )
        )
        or 0
    )
    pending = db.scalar(select(func.count(Job.id)).where(Job.status == "pending")) or 0
    return DashboardStats(
        apps=apps,
        artifacts=artifacts,
        total_size=total_size,
        missing=missing,
        low_confidence=low,
        pending_jobs=pending,
    )
