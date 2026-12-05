from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from app.api.routes import auth, files, jobs, links, shares, sources, stats, trash, users
from app.api.routes import apps as apps_routes
from app.api.routes import settings as settings_routes
from app.config import settings
from app.db import init_db
from app.services.jobs import Worker, build_scheduler

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.ensure_dirs()
    init_db()
    worker = None
    scheduler = None
    if settings.worker_enabled:
        worker = Worker()
        worker.start()
        scheduler = build_scheduler()
        scheduler.start()
        logger.info("后台任务与调度已启动")
    logger.info("App Manager 启动，挂载目录: %s", settings.mount_root)
    yield
    if scheduler:
        scheduler.shutdown(wait=False)
    if worker:
        worker.stop()
    logger.info("App Manager 已停止")


app = FastAPI(
    title="App Manager",
    version=settings.version,
    lifespan=lifespan,
    # 关闭 FastAPI 0.165 默认启用的 OpenTelemetry 遥测，避免额外依赖与日志开销
    telemetry={"tracing": False, "metrics": False, "logs": False},
)

if settings.cors_origin_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

API_PREFIX = "/api"
for router in (
    auth.setup_router,
    auth.auth_router,
    sources.router,
    apps_routes.router,
    files.router,
    jobs.router,
    settings_routes.router,
    users.router,
    shares.router,
    links.router,
    trash.router,
    stats.router,
):
    app.include_router(router, prefix=API_PREFIX)


@app.get(f"{API_PREFIX}/health", tags=["health"])
def health() -> dict:
    return {"ok": True, "version": app.version}


STATIC_ROOT = (
    settings.static_dir
    if settings.static_dir
    else Path(__file__).resolve().parents[1] / "static"
)


@app.get("/{full_path:path}", include_in_schema=False)
def spa(full_path: str):
    if full_path.startswith("api/") or full_path == "api":
        raise HTTPException(status_code=404, detail="Not Found")
    if full_path:
        candidate = (STATIC_ROOT / full_path).resolve()
        try:
            candidate.relative_to(STATIC_ROOT.resolve())
        except ValueError:
            raise HTTPException(status_code=404, detail="Not Found")
        if candidate.is_file():
            return FileResponse(candidate)
    index = STATIC_ROOT / "index.html"
    if index.exists():
        return FileResponse(index)
    return {
        "detail": "前端尚未构建",
        "hint": "开发环境请运行 frontend 的 npm run dev；生产镜像会内置构建产物",
        "api": "/api/health",
    }
