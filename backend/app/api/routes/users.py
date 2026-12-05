from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.constants import DEFAULT_PERMISSIONS, ROLES
from app.db import get_db
from app.models import User
from app.schemas import OkResponse, UserCreate, UserOut, UserUpdate
from app.security import hash_password

router = APIRouter(prefix="/users", tags=["users"])


def _admin_count(db: Session) -> int:
    return db.scalar(select(func.count(User.id)).where(User.role == "admin")) or 0


@router.get("", response_model=list[UserOut])
def list_users(
    _admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> list[UserOut]:
    users = db.scalars(select(User).order_by(User.id)).all()
    return [UserOut.model_validate(user) for user in users]


@router.post("", response_model=UserOut)
def create_user(
    payload: UserCreate,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserOut:
    if payload.role not in ROLES:
        raise HTTPException(status_code=400, detail="角色无效")
    if db.scalar(select(User).where(User.username == payload.username)):
        raise HTTPException(status_code=400, detail="用户名已存在")
    permissions = dict(DEFAULT_PERMISSIONS)
    permissions.update(payload.permissions or {})
    user = User(
        username=payload.username,
        password_hash=hash_password(payload.password),
        role=payload.role,
        permissions=permissions,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    payload: UserUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserOut:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    if payload.role is not None and payload.role not in ROLES:
        raise HTTPException(status_code=400, detail="角色无效")
    if user.role == "admin" and user.is_active and payload.role == "user":
        if _admin_count(db) <= 1:
            raise HTTPException(status_code=400, detail="至少保留一个管理员")
    if payload.role == "admin" and user.role != "admin":
        user.role = "admin"
    elif payload.role == "user" and user.role != "user":
        if _admin_count(db) <= 1:
            raise HTTPException(status_code=400, detail="至少保留一个管理员")
        user.role = "user"
    if payload.username:
        exists = db.scalar(
            select(User).where(User.username == payload.username, User.id != user.id)
        )
        if exists:
            raise HTTPException(status_code=400, detail="用户名已存在")
        user.username = payload.username
    if payload.password:
        user.password_hash = hash_password(payload.password)
    if payload.permissions is not None:
        permissions = dict(user.permissions or {})
        permissions.update(payload.permissions)
        user.permissions = permissions
    if payload.is_active is not None:
        if not payload.is_active and user.id == admin.id:
            raise HTTPException(status_code=400, detail="不能禁用当前登录账号")
        user.is_active = payload.is_active
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@router.delete("/{user_id}", response_model=OkResponse)
def delete_user(
    user_id: int,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OkResponse:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    if user.id == admin.id:
        raise HTTPException(status_code=400, detail="不能删除当前登录账号")
    if user.role == "admin" and _admin_count(db) <= 1:
        raise HTTPException(status_code=400, detail="至少保留一个管理员")
    db.delete(user)
    db.commit()
    return OkResponse(message="用户已删除")
