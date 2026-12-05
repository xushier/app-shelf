from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import Setting, Source, User
from app.schemas import (
    LoginRequest,
    OkResponse,
    PasswordChange,
    SetupRequest,
    SetupStatus,
    TokenResponse,
    UserOut,
)
from app.security import (
    COOKIE_NAME,
    create_access_token,
    hash_password,
    verify_password,
)
from app.api.deps import get_current_user
from app.services import scanner, storage

setup_router = APIRouter(prefix="/setup", tags=["setup"])
auth_router = APIRouter(prefix="/auth", tags=["auth"])


def _set_session(response: Response, user: User) -> str:
    token = create_access_token(user.id)
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_token_days * 86400,
        path="/",
    )
    return token


@setup_router.get("/status", response_model=SetupStatus)
def setup_status(db: Session = Depends(get_db)) -> SetupStatus:
    count = db.scalar(select(func.count(User.id))) or 0
    source = db.scalar(
        select(Source).where(Source.is_active.is_(True)).order_by(Source.id)
    )
    return SetupStatus(
        initialized=count > 0,
        mount_root=str(settings.mount_root),
        data_dir=str(settings.data_dir),
        source_path=source.path if source else None,
        inbox_in_sync=storage.inbox_in_sync(source.path if source else None),
        library_in_sync=storage.library_in_sync(source.path if source else None),
        mount_writable=storage.mount_writable(),
        managed_dirs=storage.directory_status(),
    )


@setup_router.post("", response_model=TokenResponse)
def setup(
    payload: SetupRequest, response: Response, db: Session = Depends(get_db)
) -> TokenResponse:
    count = db.scalar(select(func.count(User.id))) or 0
    if count > 0:
        raise HTTPException(status_code=400, detail="系统已初始化")
    if db.scalar(select(User).where(User.username == payload.username)):
        raise HTTPException(status_code=400, detail="用户名已存在")
    try:
        source_path = storage.validate_source_path(payload.source_path)
    except storage.StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    settings.ensure_dirs()
    permissions = {
        "upload": True,
        "edit": True,
        "rename": True,
        "organize": True,
        "delete": True,
        "manage_links": True,
        "manage_users": True,
        "manage_settings": True,
    }
    user = User(
        username=payload.username,
        password_hash=hash_password(payload.password),
        role="admin",
        permissions=permissions,
    )
    db.add(user)
    db.flush()
    source = Source(
        name=payload.source_name or "同步目录",
        path=source_path,
        is_active=True,
    )
    db.add(source)
    db.add(
        Setting(
            key="scanner.config",
            value={"interval_minutes": payload.scan_interval_minutes},
        )
    )
    db.commit()
    db.refresh(user)
    token = _set_session(response, user)
    scanner.ensure_managed_dirs()
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@auth_router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest, response: Response, db: Session = Depends(get_db)
) -> TokenResponse:
    user = db.scalar(select(User).where(User.username == payload.username))
    if user is None or not user.is_active or not verify_password(
        payload.password, user.password_hash
    ):
        raise HTTPException(status_code=401, detail="用户名或密码错误")
    from app.db import utcnow

    user.last_login_at = utcnow()
    db.commit()
    token = _set_session(response, user)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@auth_router.post("/logout", response_model=OkResponse)
def logout(response: Response) -> OkResponse:
    response.delete_cookie(COOKIE_NAME, path="/")
    return OkResponse()


@auth_router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(user)


@auth_router.post("/password", response_model=OkResponse)
def change_password(
    payload: PasswordChange,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OkResponse:
    if not verify_password(payload.old_password, user.password_hash):
        raise HTTPException(status_code=400, detail="原密码错误")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return OkResponse(message="密码已更新")
