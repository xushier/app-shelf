from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal
from app.models import Artifact, Job, Source
from app.services import scanner

logger = logging.getLogger(__name__)

Handler = Callable[[Session, Job], dict[str, Any]]
HANDLERS: dict[str, Handler] = {}


def register(job_type: str):
    def decorator(func: Handler) -> Handler:
        HANDLERS[job_type] = func
        return func

    return decorator


def enqueue(
    db: Session,
    job_type: str,
    payload: dict | None = None,
    priority: int = 100,
    created_by: int | None = None,
    max_attempts: int = 3,
) -> Job:
    job = Job(
        type=job_type,
        payload=payload or {},
        priority=priority,
        created_by=created_by,
        max_attempts=max_attempts,
    )
    db.add(job)
    db.commit()
    return job


def claim_job(db: Session) -> Job | None:
    while True:
        candidate = db.scalar(
            select(Job)
            .where(Job.status == "pending")
            .order_by(Job.priority, Job.created_at)
            .limit(1)
        )
        if candidate is None:
            return None
        result = db.execute(
            update(Job)
            .where(Job.id == candidate.id, Job.status == "pending")
            .values(
                status="running",
                started_at=datetime.now(timezone.utc),
                attempts=Job.attempts + 1,
            )
        )
        db.commit()
        if result.rowcount:
            db.refresh(candidate)
            return candidate


def run_job(db: Session, job: Job) -> None:
    handler = HANDLERS.get(job.type)
    if handler is None:
        job.status = "failed"
        job.error = f"未知任务类型: {job.type}"
        job.finished_at = datetime.now(timezone.utc)
        db.commit()
        return
    try:
        result = handler(db, job)
        job.result = result or {}
        job.status = "success"
        job.progress = job.total or job.progress
        job.error = None
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.exception("任务失败 #%s %s", job.id, job.type)
        db.refresh(job)
        job.error = str(exc)[:4000]
        if job.attempts < job.max_attempts:
            job.status = "pending"
        else:
            job.status = "failed"
    finally:
        job.finished_at = datetime.now(timezone.utc)
        db.commit()


class Worker(threading.Thread):
    def __init__(self) -> None:
        super().__init__(name="appmanager-worker", daemon=True)
        self._stop = threading.Event()

    def stop(self) -> None:
        self._stop.set()

    def run(self) -> None:
        logger.info("worker 已启动")
        while not self._stop.is_set():
            with SessionLocal() as db:
                job = claim_job(db)
                if job is None:
                    self._stop.wait(1.5)
                    continue
                run_job(db, job)
        logger.info("worker 已停止")


@register("scan_source")
def _handle_scan_source(db: Session, job: Job) -> dict:
    source_id = job.payload.get("source_id")
    source = db.get(Source, source_id) if source_id else None
    if source is None:
        raise ValueError("来源不存在")
    summary = scanner.scan_source(db, source, deep=bool(job.payload.get("deep")))
    auto_jobs = _enqueue_auto_actions(db, source, summary.artifact_ids)
    result = summary.as_dict()
    result["auto_jobs"] = auto_jobs
    return result


@register("scan_inbox")
def _handle_scan_inbox(db: Session, job: Job) -> dict:
    summary = scanner.scan_inbox(db, deep=bool(job.payload.get("deep")))
    return summary.as_dict()


@register("reconcile_library")
def _handle_reconcile(db: Session, job: Job) -> dict:
    return scanner.reconcile_library(db)


@register("parse_file")
def _handle_parse_file(db: Session, job: Job) -> dict:
    from app.models import FileEntry
    from app.services.parsers import parse_file
    from app.services.storage import resolve_rel, to_rel
    from app.services.scanner import ingest_file

    file_id = job.payload.get("file_id")
    file_entry = db.get(FileEntry, file_id)
    if file_entry is None:
        raise ValueError("文件不存在")
    path = resolve_rel(file_entry.path)
    if not path.exists():
        raise FileNotFoundError(file_entry.path)
    file_entry.parse_status = "pending"
    db.commit()
    _file, artifact, status = ingest_file(
        db, path, from_inbox=file_entry.path.startswith("inbox/"), deep=True
    )
    return {"status": status, "artifact_id": artifact.id if artifact else None}


@register("rename_artifact")
def _handle_rename(db: Session, job: Job) -> dict:
    from app.services.organizer import rename_artifact

    artifact = db.get(Artifact, job.payload.get("artifact_id"))
    if artifact is None:
        raise ValueError("产物不存在")
    return rename_artifact(db, artifact, actor_id=job.created_by, job_id=job.id)


@register("organize_artifact")
def _handle_organize(db: Session, job: Job) -> dict:
    from app.services.organizer import organize_artifact

    artifact = db.get(Artifact, job.payload.get("artifact_id"))
    if artifact is None:
        raise ValueError("产物不存在")
    return organize_artifact(db, artifact, actor_id=job.created_by, job_id=job.id)


@register("check_link")
def _handle_check_link(db: Session, job: Job) -> dict:
    from app.services.watcher import check_link

    return check_link(db, job.payload.get("watch_id"), job_id=job.id)


@register("purge_trash")
def _handle_purge_trash(db: Session, job: Job) -> dict:
    from app.services.trash import purge_expired

    return purge_expired(db)


FINISHED_JOB_STATUSES = ("success", "failed", "canceled")


def cleanup_finished_jobs(db: Session, retention_days: int | None = None) -> dict:
    days = settings.job_retention_days if retention_days is None else retention_days
    if days <= 0:
        return {"deleted": 0}
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    result = db.execute(
        delete(Job).where(
            Job.status.in_(FINISHED_JOB_STATUSES),
            Job.finished_at.is_not(None),
            Job.finished_at < cutoff,
        )
    )
    db.commit()
    return {"deleted": result.rowcount or 0}


@register("cleanup_jobs")
def _handle_cleanup_jobs(db: Session, job: Job) -> dict:
    return cleanup_finished_jobs(db)


def _enqueue_auto_actions(db: Session, source: Source, artifact_ids: list[int]) -> int:
    if not (source.auto_rename or source.auto_organize):
        return 0
    created = 0
    for artifact_id in artifact_ids:
        artifact = db.get(Artifact, artifact_id)
        if artifact is None or artifact.entry_type != "file":
            continue
        if artifact.confidence < source.confidence_threshold:
            continue
        if source.category_filters and artifact.category not in source.category_filters:
            continue
        action = "organize_artifact" if source.auto_organize else "rename_artifact"
        enqueue(db, action, {"artifact_id": artifact.id}, priority=50)
        created += 1
    return created


def _scheduled_scans() -> None:
    with SessionLocal() as db:
        for source in db.scalars(select(Source).where(Source.is_active.is_(True))).all():
            enqueue(db, "scan_source", {"source_id": source.id}, priority=200)
        enqueue(db, "scan_inbox", {}, priority=200)


def _scheduled_links() -> None:
    from datetime import timedelta

    from app.models import LinkWatch

    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        watches = db.scalars(select(LinkWatch).where(LinkWatch.enabled.is_(True))).all()
        for watch in watches:
            last = watch.last_checked_at
            if last and last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
            if last is None or now - last >= timedelta(minutes=watch.interval_minutes):
                enqueue(db, "check_link", {"watch_id": watch.id}, priority=300)


def _scheduled_purge() -> None:
    with SessionLocal() as db:
        enqueue(db, "purge_trash", {}, priority=900)


def _scheduled_cleanup_jobs() -> None:
    with SessionLocal() as db:
        enqueue(db, "cleanup_jobs", {}, priority=900)


def _scan_interval_minutes() -> int:
    from app.models import Setting

    with SessionLocal() as db:
        setting = db.get(Setting, "scanner.config")
        value = setting.value if setting is not None else None
        if isinstance(value, dict):
            try:
                return max(int(value.get("interval_minutes", settings.scan_interval_minutes)), 1)
            except (TypeError, ValueError):
                pass
    return max(settings.scan_interval_minutes, 1)


def build_scheduler() -> BackgroundScheduler:
    scheduler = BackgroundScheduler(timezone="Asia/Shanghai")
    scheduler.add_job(
        _scheduled_scans,
        "interval",
        minutes=_scan_interval_minutes(),
        id="scan-all",
        replace_existing=True,
    )
    scheduler.add_job(
        _scheduled_links, "interval", minutes=1, id="links", replace_existing=True
    )
    scheduler.add_job(
        _scheduled_purge, "cron", hour=3, minute=30, id="purge", replace_existing=True
    )
    scheduler.add_job(
        _scheduled_cleanup_jobs,
        "cron",
        hour=4,
        minute=0,
        id="cleanup-jobs",
        replace_existing=True,
    )
    return scheduler
