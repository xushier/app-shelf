from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin
from app.constants import (
    ARCHS,
    ARTIFACT_CATEGORIES,
    CATEGORY_LABELS,
    DEFAULT_DIR_TEMPLATES,
    DEFAULT_FILENAME_TEMPLATES,
    JOB_STATUSES,
    JOB_TYPES,
    PERMISSION_LABELS,
    PLATFORMS,
    PLATFORM_LABELS,
    TEMPLATE_PLACEHOLDERS,
)
from app.db import get_db
from app.models import Setting, User
from app.schemas import AITestRequest, OkResponse, SettingsPayload
from app.security import encrypt_secret, mask_secret
from app.services import ai

router = APIRouter(tags=["settings"])

AI_KEY = "ai.config"
NAMING_KEY = "naming.templates"
DIR_KEY = "organize.templates"
SCANNER_KEY = "scanner.config"
SHARE_KEY = "share.defaults"
SYSTEM_KEY = "system.config"


def _value(db: Session, key: str, default):
    setting = db.get(Setting, key)
    return setting.value if setting is not None and setting.value is not None else default


def _set(db: Session, key: str, value) -> None:
    setting = db.get(Setting, key)
    if setting is None:
        db.add(Setting(key=key, value=value))
    else:
        setting.value = value


@router.get("/settings")
def get_settings(
    user: User = Depends(require_admin), db: Session = Depends(get_db)
) -> dict:
    ai_config = dict(_value(db, AI_KEY, {}))
    key_enc = ai_config.pop("api_key_enc", "")
    ai_config["has_key"] = bool(key_enc)
    ai_config["api_key_masked"] = mask_secret("saved") if key_enc else ""
    return {
        "naming_templates": _value(db, NAMING_KEY, DEFAULT_FILENAME_TEMPLATES),
        "dir_templates": _value(db, DIR_KEY, DEFAULT_DIR_TEMPLATES),
        "ai": ai_config,
        "scanner": _value(db, SCANNER_KEY, {}),
        "share": _value(db, SHARE_KEY, {"expires_in_days": 7, "max_downloads": None}),
        "system": _value(db, SYSTEM_KEY, {}),
    }


@router.put("/settings", response_model=OkResponse)
def update_settings(
    payload: SettingsPayload,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OkResponse:
    _set(db, NAMING_KEY, payload.naming_templates or DEFAULT_FILENAME_TEMPLATES)
    _set(db, DIR_KEY, payload.dir_templates or DEFAULT_DIR_TEMPLATES)
    _set(db, SCANNER_KEY, payload.scanner)
    _set(db, SHARE_KEY, payload.share)
    _set(db, SYSTEM_KEY, payload.system)
    ai_payload = dict(payload.ai or {})
    api_key = ai_payload.pop("api_key", None)
    current = dict(_value(db, AI_KEY, {}))
    current.update(ai_payload)
    if api_key:
        current["api_key_enc"] = encrypt_secret(api_key)
    _set(db, AI_KEY, current)
    db.commit()
    return OkResponse(message="设置已保存")


@router.post("/ai/test")
def test_ai(
    payload: AITestRequest,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    key = payload.api_key or None
    if not key and payload.use_saved_key:
        current = _value(db, AI_KEY, {})
        from app.security import decrypt_secret

        key = decrypt_secret(current.get("api_key_enc", "")) if current else None
    try:
        return ai.test_connection(db, payload.protocol, payload.base_url, payload.model, key)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/meta/options")
def meta_options(user: User = Depends(get_current_user)) -> dict:
    return {
        "categories": [
            {"value": key, "label": CATEGORY_LABELS[key]} for key in ARTIFACT_CATEGORIES
        ],
        "platforms": [
            {"value": key, "label": PLATFORM_LABELS.get(key, key)} for key in PLATFORMS
        ],
        "archs": ARCHS,
        "placeholders": TEMPLATE_PLACEHOLDERS,
        "default_filename_templates": DEFAULT_FILENAME_TEMPLATES,
        "default_dir_templates": DEFAULT_DIR_TEMPLATES,
        "job_statuses": JOB_STATUSES,
        "job_types": JOB_TYPES,
        "permissions": PERMISSION_LABELS,
    }
