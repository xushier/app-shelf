from __future__ import annotations

import io
import mimetypes
import re
import secrets
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Body, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, require_admin, require_perm
from app.api.serializers import (
    app_detail,
    app_list_item,
    artifact_out,
    can_view,
    visibility_filter,
)
from app.api.routes.files import file_response
from app.config import settings
from app.constants import ARCHS, ARTIFACT_CATEGORIES, PLATFORMS
from app.db import get_db
from app.models import (
    App,
    AppShare,
    AppTag,
    AppVisibility,
    Artifact,
    FileEntry,
    LinkWatch,
    ShareLink,
    Tag,
    User,
)
from app.schemas import (
    AppDetail,
    AppListItem,
    AppShareOut,
    AppUpdate,
    ArtifactOut,
    ArtifactUpdate,
    BatchRequest,
    OkResponse,
    Page,
    RenamePreview,
    ReparseRequest,
)
from app.services import ai, jobs, naming, trash
from app.services.storage import resolve_rel

router = APIRouter(tags=["apps"])


def _load_app(db: Session, app_id: int) -> App | None:
    return db.scalar(
        select(App)
        .where(App.id == app_id)
        .options(
            selectinload(App.artifacts).selectinload(Artifact.file),
            selectinload(App.versions),
            selectinload(App.tags),
        )
    )


def _artifact(db: Session, artifact_id: int) -> Artifact:
    return db.scalar(
        select(Artifact)
        .where(Artifact.id == artifact_id)
        .options(
            selectinload(Artifact.file),
            selectinload(Artifact.app).selectinload(App.tags),
        )
    ) or _raise_404("产物不存在")


def _raise_404(message: str):
    raise HTTPException(status_code=404, detail=message)


def _check_artifact(db: Session, artifact_id: int, user: User) -> Artifact:
    artifact = _artifact(db, artifact_id)
    if not can_view(db, artifact.app_id, user):
        raise HTTPException(status_code=404, detail="产物不存在")
    return artifact


@router.get("/apps", response_model=Page[AppListItem])
def list_apps(
    q: str | None = None,
    category: str | None = None,
    app_category: str | None = None,
    platform: str | None = None,
    tag: str | None = None,
    status_filter: str | None = None,
    sort: str = "name",
    page: int = 1,
    page_size: int = 50,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Page[AppListItem]:
    page = max(page, 1)
    page_size = max(1, min(page_size, 200))
    query = select(App).where(visibility_filter(user))
    if q:
        like = f"%{q.strip()}%"
        query = query.where(
            or_(App.name.ilike(like), App.developer.ilike(like), App.description.ilike(like))
        )
    if category:
        query = query.where(
            App.id.in_(
                select(Artifact.app_id).where(
                    Artifact.category == category, Artifact.status != "trashed"
                )
            )
        )
    if app_category:
        if app_category == "__none__":
            query = query.where(
                or_(App.category.is_(None), func.trim(App.category) == "")
            )
        else:
            query = query.where(func.trim(App.category) == app_category)
    if platform:
        query = query.where(
            App.id.in_(
                select(Artifact.app_id).where(
                    Artifact.platform == platform, Artifact.status != "trashed"
                )
            )
        )
    if status_filter == "missing":
        query = query.where(
            App.id.in_(select(Artifact.app_id).where(Artifact.status == "missing"))
        )
    if status_filter == "low_confidence":
        query = query.where(
            App.id.in_(
                select(Artifact.app_id).where(
                    Artifact.confidence < 0.65, Artifact.status != "trashed"
                )
            )
        )
    if tag:
        query = query.join(AppTag, AppTag.app_id == App.id).join(
            Tag, Tag.id == AppTag.tag_id
        ).where(Tag.name == tag)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    if sort == "updated":
        query = query.order_by(App.updated_at.desc())
    elif sort == "created":
        query = query.order_by(App.created_at.desc())
    else:
        query = query.order_by(App.sort_name, App.name)
    apps = (
        db.scalars(
            query.options(
                selectinload(App.artifacts).selectinload(Artifact.file),
                selectinload(App.tags),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .unique()
        .all()
    )
    return Page[AppListItem](
        items=[AppListItem(**app_list_item(app)) for app in apps],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/apps/facets")
def app_facets(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.execute(
        select(App.category, func.count(App.id))
        .where(visibility_filter(user))
        .group_by(App.category)
    ).all()
    merged: dict[str, int] = {}
    for value, count in rows:
        key = (value or "").strip()
        merged[key] = merged.get(key, 0) + count
    categories = [
        {
            "value": key or "__none__",
            "label": key or "未分类",
            "count": count,
        }
        for key, count in merged.items()
    ]
    categories.sort(key=lambda item: (-item["count"], item["label"]))
    developer_rows = db.execute(
        select(App.developer)
        .where(visibility_filter(user), App.developer.is_not(None))
        .distinct()
    ).all()
    developers = sorted(
        {(value or "").strip() for (value,) in developer_rows if (value or "").strip()},
        key=str.casefold,
    )
    return {
        "total": sum(merged.values()),
        "categories": categories,
        "developers": developers,
    }


@router.get("/apps/{app_id}", response_model=AppDetail)
def get_app(
    app_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AppDetail:
    app = _load_app(db, app_id)
    if app is None or not can_view(db, app_id, user):
        raise HTTPException(status_code=404, detail="应用不存在")
    return AppDetail(**app_detail(db, app))


@router.patch("/apps/{app_id}", response_model=OkResponse)
def update_app(
    app_id: int,
    payload: AppUpdate,
    user: User = Depends(require_perm("edit")),
    db: Session = Depends(get_db),
) -> OkResponse:
    app = _load_app(db, app_id)
    if app is None:
        raise HTTPException(status_code=404, detail="应用不存在")
    naming_changed = False
    for field in ("name", "developer", "category", "description", "install_guide", "screenshots"):
        value = getattr(payload, field)
        if value is not None:
            if field == "screenshots":
                value = [item.strip() for item in value if item and item.strip()]
            if field in {"name", "developer", "category"} and value != getattr(app, field):
                naming_changed = True
            setattr(app, field, value)
    if naming_changed:
        for item in app.artifacts:
            item.naming_dirty = True
    if payload.name:
        from app.services.scanner import normalize_name

        app.sort_name = normalize_name(payload.name)
    if payload.tags is not None:
        tags = []
        for name in payload.tags:
            name = name.strip()
            if not name:
                continue
            tag = db.scalar(select(Tag).where(Tag.name == name))
            if tag is None:
                tag = Tag(name=name)
                db.add(tag)
                db.flush()
            tags.append(tag)
        app.tags = tags
    db.commit()
    return OkResponse(message="已保存")


@router.post("/apps/{app_id}/reparse", response_model=OkResponse)
def reparse_app(
    app_id: int,
    payload: ReparseRequest | None = None,
    user: User = Depends(require_perm("edit")),
    db: Session = Depends(get_db),
) -> OkResponse:
    from app.services.parsers import parse_file
    from app.services.parsers.filename import clean_product_name
    from app.services.scanner import _get_or_create_version, normalize_name, save_icon

    app = _load_app(db, app_id)
    if app is None or not can_view(db, app_id, user):
        raise HTTPException(status_code=404, detail="应用不存在")
    candidates = [
        item
        for item in app.artifacts
        if item.entry_type == "file" and item.file and item.status == "active"
    ]
    artifact = None
    if payload and payload.artifact_id is not None:
        artifact = next((item for item in candidates if item.id == payload.artifact_id), None)
        if artifact is None:
            raise HTTPException(status_code=400, detail="该文件不可用于识别")
    else:
        artifact = max(candidates, key=lambda item: item.id, default=None)
    if artifact is None or artifact.file is None:
        raise HTTPException(status_code=400, detail="没有可用于识别的安装包文件")
    path = resolve_rel(artifact.file.path)
    if not path.exists():
        raise HTTPException(status_code=400, detail="安装包文件不存在")

    result = parse_file(path, artifact.file.path, deep=True)
    if (
        result.extra.get("parse_error")
        and not result.product_name
        and not result.version
        and not result.icon_bytes
    ):
        raise HTTPException(status_code=400, detail=f"识别失败：{result.extra['parse_error']}")

    incoming_name = clean_product_name(result.product_name or "")
    if incoming_name and normalize_name(incoming_name) != normalize_name(app.name):
        app.name = incoming_name
        app.sort_name = normalize_name(incoming_name)
        for item in app.artifacts:
            item.naming_dirty = True
    if result.company:
        app.developer = result.company
    if result.description:
        app.description = result.description
    if result.icon_bytes:
        app.icon_path = save_icon(app, result.icon_bytes, result.icon_ext)

    if result.category_hint:
        artifact.category = result.category_hint
    if result.platform:
        artifact.platform = result.platform
    if result.arch:
        artifact.arch = result.arch
    if result.version:
        artifact.version_label = result.version
        version = _get_or_create_version(db, app, result.version)
        artifact.version_id = version.id
    artifact.confidence = result.confidence
    artifact.extra = {**artifact.extra, **result.extra}
    artifact.recognized_by = "auto"

    file_entry = artifact.file
    file_entry.parse_status = "parsed"
    file_entry.parse_error = result.extra.get("parse_error")
    file_entry.parse_metadata = result.extra
    file_entry.parsed_at = datetime.now(timezone.utc)
    ai.auto_recognize(db, artifact)
    db.commit()
    return OkResponse(message=f"已重新识别：{app.name}")


@router.post("/artifacts/{artifact_id}/reparse", response_model=OkResponse)
def reparse_artifact(
    artifact_id: int,
    user: User = Depends(require_perm("edit")),
    db: Session = Depends(get_db),
) -> OkResponse:
    from app.services.parsers import parse_file
    from app.services.parsers.filename import clean_product_name
    from app.services.scanner import _get_or_create_version, normalize_name, save_icon

    artifact = _artifact(db, artifact_id)
    if not can_view(db, artifact.app_id, user):
        raise HTTPException(status_code=404, detail="产物不存在")
    if artifact.entry_type != "file" or artifact.file is None:
        raise HTTPException(status_code=400, detail="该产物不是文件，无法识别")
    path = resolve_rel(artifact.file.path)
    if not path.exists():
        raise HTTPException(status_code=400, detail="安装包文件不存在")

    result = parse_file(path, artifact.file.path, deep=True)
    if (
        result.extra.get("parse_error")
        and not result.product_name
        and not result.version
        and not result.icon_bytes
    ):
        raise HTTPException(status_code=400, detail=f"识别失败：{result.extra['parse_error']}")

    app = artifact.app
    incoming_name = clean_product_name(result.product_name or "")
    if incoming_name and normalize_name(incoming_name) != normalize_name(app.name):
        app.name = incoming_name
        app.sort_name = normalize_name(incoming_name)
        db.execute(
            update(Artifact)
            .where(Artifact.app_id == app.id)
            .values(naming_dirty=True)
        )
    if result.company:
        app.developer = result.company
    if result.description:
        app.description = result.description
    if result.icon_bytes:
        app.icon_path = save_icon(app, result.icon_bytes, result.icon_ext)

    if result.category_hint:
        artifact.category = result.category_hint
    if result.platform:
        artifact.platform = result.platform
    if result.arch:
        artifact.arch = result.arch
    if result.version:
        artifact.version_label = result.version
        version = _get_or_create_version(db, app, result.version)
        artifact.version_id = version.id
    artifact.confidence = result.confidence
    artifact.extra = {**artifact.extra, **result.extra}
    artifact.recognized_by = "auto"
    artifact.naming_dirty = True

    file_entry = artifact.file
    file_entry.parse_status = "parsed"
    file_entry.parse_error = result.extra.get("parse_error")
    file_entry.parse_metadata = result.extra
    file_entry.parsed_at = datetime.now(timezone.utc)
    ai.auto_recognize(db, artifact)
    db.commit()
    return OkResponse(message=f"已重新识别：{app.name}")


@router.delete("/apps/{app_id}", response_model=OkResponse)
def delete_app(
    app_id: int,
    user: User = Depends(require_perm("delete")),
    db: Session = Depends(get_db),
) -> OkResponse:
    app = _load_app(db, app_id)
    if app is None or not can_view(db, app_id, user):
        raise HTTPException(status_code=404, detail="应用不存在")
    if any(item.status != "trashed" for item in app.artifacts):
        raise HTTPException(status_code=400, detail="请先删除该软件的全部下载资源")

    name = app.name
    icon_folder = settings.icon_dir / str(app.id)
    screenshots = list(app.screenshots or [])
    artifact_ids = [item.id for item in app.artifacts]
    file_ids = {item.file_id for item in app.artifacts if item.file_id}

    for item in app.artifacts:
        if item.file is None:
            continue
        path = resolve_rel(item.file.path)
        try:
            path.relative_to(settings.trash_dir)
        except ValueError:
            continue
        path.unlink(missing_ok=True)

    if artifact_ids:
        db.execute(delete(ShareLink).where(ShareLink.artifact_id.in_(artifact_ids)))
    db.execute(delete(AppShare).where(AppShare.app_id == app_id))
    db.execute(delete(AppVisibility).where(AppVisibility.app_id == app_id))
    db.execute(update(LinkWatch).where(LinkWatch.app_id == app_id).values(app_id=None))
    db.execute(delete(Artifact).where(Artifact.app_id == app_id))
    for file_id in file_ids:
        remaining = db.scalar(select(func.count(Artifact.id)).where(Artifact.file_id == file_id))
        if not remaining:
            db.execute(delete(FileEntry).where(FileEntry.id == file_id))
    db.expire_all()
    db.delete(app)
    db.commit()

    shutil.rmtree(icon_folder, ignore_errors=True)
    screenshot_dir = (settings.data_dir / "screenshots").resolve()
    for url in screenshots:
        filename = str(url).rsplit("/", 1)[-1]
        if not re.fullmatch(r"[0-9a-f]{32}\.png", filename):
            continue
        path = (screenshot_dir / filename).resolve()
        try:
            path.relative_to(screenshot_dir)
        except ValueError:
            continue
        path.unlink(missing_ok=True)
    return OkResponse(message=f"已删除「{name}」")


def _icon_response(app: App | None):
    if app is None or not app.icon_path:
        raise HTTPException(status_code=404, detail="图标不存在")
    path = (settings.icon_dir / app.icon_path).resolve()
    try:
        path.relative_to(settings.icon_dir.resolve())
    except ValueError:
        raise HTTPException(status_code=404, detail="图标不存在")
    if not path.exists():
        raise HTTPException(status_code=404, detail="图标不存在")
    media = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(path, media_type=media, headers={"Cache-Control": "max-age=3600"})


SCREENSHOT_LIMIT = 15 * 1024 * 1024


@router.post("/apps/{app_id}/screenshots")
async def upload_screenshot(
    app_id: int,
    file: UploadFile = File(...),
    user: User = Depends(require_perm("edit")),
    db: Session = Depends(get_db),
) -> dict:
    app = db.get(App, app_id)
    if app is None or not can_view(db, app_id, user):
        raise HTTPException(status_code=404, detail="应用不存在")
    data = await file.read(SCREENSHOT_LIMIT + 1)
    if len(data) > SCREENSHOT_LIMIT:
        raise HTTPException(status_code=400, detail="图片不能超过 15MB")
    try:
        from PIL import Image

        image = Image.open(io.BytesIO(data))
        image.load()
        if image.mode not in {"RGB", "RGBA"}:
            image = image.convert("RGBA")
        image.thumbnail((2400, 2400))
        folder = settings.data_dir / "screenshots"
        folder.mkdir(parents=True, exist_ok=True)
        name = f"{uuid.uuid4().hex}.png"
        image.save(folder / name, "PNG", optimize=True)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail="无法读取该图片") from exc
    return {"url": f"/api/media/screenshots/{name}"}


@router.get("/media/screenshots/{filename}")
def media_screenshot(filename: str):
    if not re.fullmatch(r"[0-9a-f]{32}\.png", filename):
        raise HTTPException(status_code=404, detail="图片不存在")
    folder = (settings.data_dir / "screenshots").resolve()
    path = (folder / filename).resolve()
    try:
        path.relative_to(folder)
    except ValueError:
        raise HTTPException(status_code=404, detail="图片不存在")
    if not path.exists():
        raise HTTPException(status_code=404, detail="图片不存在")
    return FileResponse(
        path,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@router.get("/apps/{app_id}/icon")
def app_icon(
    app_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    app = db.get(App, app_id)
    if app is None or not can_view(db, app_id, user):
        raise HTTPException(status_code=404, detail="图标不存在")
    return _icon_response(app)


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _valid_app_share(db: Session, token: str) -> AppShare:
    share = db.scalar(select(AppShare).where(AppShare.token == token))
    if share is None or share.revoked_at is not None:
        raise HTTPException(status_code=404, detail="分享不存在或已撤销")
    expires = _aware(share.expires_at)
    if expires and expires < datetime.now(timezone.utc):
        raise HTTPException(status_code=410, detail="分享已过期")
    return share


@router.post("/apps/{app_id}/share", response_model=AppShareOut)
def share_app(
    app_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AppShareOut:
    app = db.get(App, app_id)
    if app is None or not can_view(db, app_id, user):
        raise HTTPException(status_code=404, detail="应用不存在")
    share = db.scalar(
        select(AppShare).where(
            AppShare.app_id == app_id, AppShare.revoked_at.is_(None)
        )
    )
    expires = _aware(share.expires_at) if share else None
    if share is not None and expires and expires < datetime.now(timezone.utc):
        share.revoked_at = datetime.now(timezone.utc)
        db.commit()
        share = None
    if share is None:
        share = AppShare(
            token=secrets.token_urlsafe(24),
            app_id=app_id,
            created_by=user.id,
        )
        db.add(share)
        db.commit()
        db.refresh(share)
    return AppShareOut(token=share.token, url=f"/s/{share.token}")


@router.get("/public/apps/{token}", response_model=AppDetail)
def public_app(
    token: str,
    db: Session = Depends(get_db),
) -> AppDetail:
    share = _valid_app_share(db, token)
    app = _load_app(db, share.app_id)
    if app is None:
        raise HTTPException(status_code=404, detail="应用不存在")
    return AppDetail(**app_detail(db, app, public_token=token))


@router.get("/public/apps/{token}/icon")
def public_app_icon(token: str, db: Session = Depends(get_db)):
    share = _valid_app_share(db, token)
    return _icon_response(db.get(App, share.app_id))


@router.get("/public/apps/{token}/download/{artifact_id}")
def public_app_download(
    token: str,
    artifact_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    share = _valid_app_share(db, token)
    artifact = db.get(Artifact, artifact_id)
    if (
        artifact is None
        or artifact.app_id != share.app_id
        or artifact.entry_type != "file"
        or artifact.status != "active"
        or not artifact.file
    ):
        raise HTTPException(status_code=404, detail="文件不可用")
    path = resolve_rel(artifact.file.path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="文件不存在")
    return file_response(
        path, Path(artifact.file.path).name, request.headers.get("range")
    )


@router.get("/apps/{app_id}/visibility")
def app_visibility(
    app_id: int,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(
        select(AppVisibility).where(
            AppVisibility.app_id == app_id, AppVisibility.hidden.is_(True)
        )
    ).all()
    return {"hidden_user_ids": [row.user_id for row in rows]}


@router.put("/apps/{app_id}/visibility/{user_id}", response_model=OkResponse)
def set_visibility(
    app_id: int,
    user_id: int,
    hidden: bool = Body(embed=True),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OkResponse:
    row = db.get(AppVisibility, (app_id, user_id))
    if hidden:
        if row is None:
            db.add(AppVisibility(app_id=app_id, user_id=user_id, hidden=True))
        else:
            row.hidden = True
    elif row is not None:
        db.delete(row)
    db.commit()
    return OkResponse(message="可见性已更新")


@router.post("/apps/batch", response_model=OkResponse)
def batch_artifacts(
    payload: BatchRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OkResponse:
    if payload.action in {"rename", "organize"}:
        from app.security import has_permission

        if not has_permission(user, payload.action):
            raise HTTPException(status_code=403, detail="没有该操作权限")
    count = 0
    for artifact_id in payload.ids:
        artifact = _check_artifact(db, artifact_id, user)
        if payload.action == "rename":
            jobs.enqueue(db, "rename_artifact", {"artifact_id": artifact.id}, created_by=user.id)
            count += 1
        elif payload.action == "organize":
            jobs.enqueue(
                db, "organize_artifact", {"artifact_id": artifact.id}, created_by=user.id
            )
            count += 1
        elif payload.action == "delete":
            from app.security import has_permission

            if not has_permission(user, "delete"):
                raise HTTPException(status_code=403, detail="没有删除权限")
            trash.trash_artifact(db, artifact, actor_id=user.id)
            count += 1
        elif payload.action == "tag" and payload.tag:
            tag = db.scalar(select(Tag).where(Tag.name == payload.tag))
            if tag is None:
                tag = Tag(name=payload.tag)
                db.add(tag)
                db.flush()
            if tag not in artifact.app.tags:
                artifact.app.tags.append(tag)
            count += 1
        else:
            raise HTTPException(status_code=400, detail="不支持的批量操作")
    db.commit()
    return OkResponse(message=f"已提交 {count} 个操作")


@router.get("/artifacts/{artifact_id}", response_model=ArtifactOut)
def get_artifact(
    artifact_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ArtifactOut:
    artifact = _check_artifact(db, artifact_id, user)
    return ArtifactOut(**artifact_out(db, artifact, True))


@router.patch("/artifacts/{artifact_id}", response_model=OkResponse)
def update_artifact(
    artifact_id: int,
    payload: ArtifactUpdate,
    user: User = Depends(require_perm("edit")),
    db: Session = Depends(get_db),
) -> OkResponse:
    artifact = _check_artifact(db, artifact_id, user)
    values = payload.model_dump(exclude_unset=True)
    if "category" in values and values["category"] not in ARTIFACT_CATEGORIES:
        raise HTTPException(status_code=400, detail="类别无效")
    if values.get("platform") and values["platform"] not in PLATFORMS:
        raise HTTPException(status_code=400, detail="平台无效")
    if values.get("arch") and values["arch"] not in ARCHS:
        raise HTTPException(status_code=400, detail="架构无效")
    changed = False
    for field, value in values.items():
        setattr(artifact, field, value)
        changed = True
    if changed:
        artifact.recognized_by = "manual"
        artifact.naming_dirty = True
    db.commit()
    return OkResponse(message="已保存，建议重新命名" if changed else "无修改")


@router.post("/artifacts/{artifact_id}/rename-preview", response_model=RenamePreview)
def rename_preview(
    artifact_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RenamePreview:
    artifact = _check_artifact(db, artifact_id, user)
    return RenamePreview(**naming.preview(db, artifact))


@router.post("/artifacts/{artifact_id}/rename", response_model=OkResponse)
def rename_artifact(
    artifact_id: int,
    user: User = Depends(require_perm("rename")),
    db: Session = Depends(get_db),
) -> OkResponse:
    artifact = _check_artifact(db, artifact_id, user)
    if artifact.entry_type != "file":
        raise HTTPException(status_code=400, detail="外链产物不支持重命名")
    job = jobs.enqueue(
        db, "rename_artifact", {"artifact_id": artifact.id}, created_by=user.id
    )
    return OkResponse(message=f"重命名任务 #{job.id} 已入队")


@router.post("/artifacts/{artifact_id}/organize", response_model=OkResponse)
def organize_artifact(
    artifact_id: int,
    user: User = Depends(require_perm("organize")),
    db: Session = Depends(get_db),
) -> OkResponse:
    artifact = _check_artifact(db, artifact_id, user)
    if artifact.entry_type != "file":
        raise HTTPException(status_code=400, detail="外链产物不支持整理")
    job = jobs.enqueue(
        db, "organize_artifact", {"artifact_id": artifact.id}, created_by=user.id
    )
    return OkResponse(message=f"整理任务 #{job.id} 已入队")


@router.post("/artifacts/{artifact_id}/ai-recognize")
def ai_recognize(
    artifact_id: int,
    apply: bool = Body(default=False, embed=True),
    use_icon: bool = Body(default=True, embed=True),
    user: User = Depends(require_perm("edit")),
    db: Session = Depends(get_db),
) -> dict:
    artifact = _check_artifact(db, artifact_id, user)
    try:
        return ai.recognize_artifact(db, artifact, apply=apply, use_icon=use_icon)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/artifacts/{artifact_id}", response_model=OkResponse)
def delete_artifact(
    artifact_id: int,
    user: User = Depends(require_perm("delete")),
    db: Session = Depends(get_db),
) -> OkResponse:
    artifact = _check_artifact(db, artifact_id, user)
    result = trash.trash_artifact(db, artifact, actor_id=user.id)
    return OkResponse(message=f"已移入回收站（{result.get('status')}）")


@router.get("/artifacts/{artifact_id}/download")
def download_artifact(
    artifact_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    artifact = _check_artifact(db, artifact_id, user)
    if artifact.entry_type != "file" or not artifact.file:
        raise HTTPException(status_code=400, detail="该产物不是文件")
    if artifact.status != "active":
        raise HTTPException(status_code=404, detail="文件不可用")
    path = resolve_rel(artifact.file.path)
    return file_response(path, Path(artifact.file.path).name, request.headers.get("range"))
