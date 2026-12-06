from __future__ import annotations

import base64
import json
import logging
from pathlib import Path

import httpx
from sqlalchemy.orm import Session

from app.constants import ARTIFACT_CATEGORIES, ARCHS, PLATFORMS
from app.models import Artifact, Setting
from app.security import decrypt_secret, encrypt_secret

logger = logging.getLogger(__name__)

AI_SETTING_KEY = "ai.config"
DEFAULT_PROMPT = (
    "你是软件安装包识别助手。根据文件名与元数据判断应用名称、开发商、版本、平台、"
    "架构与类别（official_installer/official_portable/third_party_portable/cracked/"
    "plugin/skin/auxiliary/other）。只输出 JSON，不要输出解释。"
)


def get_ai_config(db: Session) -> dict:
    setting = db.get(Setting, AI_SETTING_KEY)
    config = setting.value if setting and isinstance(setting.value, dict) else {}
    return dict(config)


def save_ai_config(db: Session, config: dict) -> None:
    setting = db.get(Setting, AI_SETTING_KEY)
    if setting is None:
        setting = Setting(key=AI_SETTING_KEY, value=config)
        db.add(setting)
    else:
        setting.value = config
    db.commit()


def _api_key(db: Session, override: str | None = None) -> str:
    if override:
        return override
    config = get_ai_config(db)
    return decrypt_secret(config.get("api_key_enc", "")) if config.get("api_key_enc") else ""


def _extract_json(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.startswith("json"):
            cleaned = cleaned[4:]
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        cleaned = cleaned[start : end + 1]
    return json.loads(cleaned)


def _image_data(artifact: Artifact) -> str | None:
    icon = artifact.app.icon_path if artifact.app else None
    if not icon:
        return None
    path = Path(icon)
    from app.config import settings

    full = path if path.is_absolute() else settings.icon_dir / path
    if not full.exists():
        return None
    ext = full.suffix.lstrip(".").lower() or "png"
    mime = "image/png" if ext == "png" else "image/x-icon"
    encoded = base64.b64encode(full.read_bytes()).decode("utf-8")
    return f"data:{mime};base64,{encoded}"


def _build_prompt(artifact: Artifact) -> str:
    file_entry = artifact.file
    config = artifact.app
    detected = artifact.extra if isinstance(artifact.extra, dict) else {}
    detected = {
        key: detected.get(key)
        for key in ("product_name", "company", "version", "platform", "arch", "description")
        if detected.get(key)
    }
    payload = {
        "app": config.name if config else None,
        "developer": config.developer if config else None,
        "filename": file_entry.path if file_entry else None,
        "size": file_entry.size if file_entry else None,
        "current_category": artifact.category,
        "current_platform": artifact.platform,
        "current_version": artifact.version_label,
        "detected": detected,
    }
    return f"{DEFAULT_PROMPT}\n\n信息：{json.dumps(payload, ensure_ascii=False)}"


def _call_openai(config: dict, key: str, prompt: str, image: str | None) -> dict:
    base = (config.get("base_url") or "https://api.openai.com/v1").rstrip("/")
    content: list | str = prompt
    if image:
        content = [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": image}},
        ]
    payload = {
        "model": config.get("model") or "gpt-4o-mini",
        "messages": [{"role": "user", "content": content}],
        "temperature": 0.1,
    }
    if not image:
        payload["response_format"] = {"type": "json_object"}
    response = httpx.post(
        f"{base}/chat/completions",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        json=payload,
        timeout=float(config.get("timeout") or 60),
    )
    response.raise_for_status()
    return _extract_json(response.json()["choices"][0]["message"]["content"])


def _call_anthropic(config: dict, key: str, prompt: str, image: str | None) -> dict:
    base = (config.get("base_url") or "https://api.anthropic.com").rstrip("/")
    content: list = [{"type": "text", "text": prompt}]
    if image:
        header, _, data = image.partition(",")
        media_type = header.split(";")[0].split(":")[1]
        content.append(
            {
                "type": "image",
                "source": {"type": "base64", "media_type": media_type, "data": data},
            }
        )
    payload = {
        "model": config.get("model") or "claude-3-5-sonnet-latest",
        "max_tokens": 1024,
        "messages": [{"role": "user", "content": content}],
    }
    response = httpx.post(
        f"{base}/v1/messages",
        headers={
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        json=payload,
        timeout=float(config.get("timeout") or 60),
    )
    response.raise_for_status()
    return _extract_json(response.json()["content"][0]["text"])


def call_ai(db: Session, config: dict, prompt: str, image: str | None, key_override: str | None = None) -> dict:
    key = _api_key(db, key_override)
    if not key:
        raise ValueError("未配置 API Key")
    if config.get("protocol") == "anthropic":
        return _call_anthropic(config, key, prompt, image)
    return _call_openai(config, key, prompt, image)


def test_connection(db: Session, protocol: str, base_url: str, model: str, key: str | None = None) -> dict:
    config = {
        "protocol": protocol,
        "base_url": base_url,
        "model": model,
        "timeout": 30,
    }
    result = call_ai(
        db,
        config,
        '只输出 JSON：{"ok": true}',
        None,
        key_override=key,
    )
    return {"ok": bool(result.get("ok")), "response": result}


def recognize_artifact(
    db: Session, artifact: Artifact, apply: bool = False, use_icon: bool = True
) -> dict:
    config = get_ai_config(db)
    if not config.get("enabled"):
        raise ValueError("AI 识别未启用")
    prompt = _build_prompt(artifact)
    image = _image_data(artifact) if use_icon and config.get("use_icon", True) else None
    data = call_ai(db, config, prompt, image)
    if data.get("category") not in ARTIFACT_CATEGORIES:
        data.pop("category", None)
    if data.get("platform") not in PLATFORMS:
        data.pop("platform", None)
    if data.get("arch") not in ARCHS:
        data.pop("arch", None)
    if apply:
        for field in (
            "category",
            "platform",
            "arch",
            "item_name",
            "credit",
            "origin",
            "variant",
            "note",
        ):
            value = data.get(field)
            if value not in (None, ""):
                setattr(artifact, field, str(value)[:255])
        if data.get("version"):
            artifact.version_label = str(data["version"])[:64]
        artifact.recognized_by = "ai"
        artifact.naming_dirty = True
        db.commit()
    return {"suggestion": data, "applied": apply}


def auto_recognize(db: Session, artifact: Artifact) -> None:
    """内置识别完成后按同样时机自动执行 AI 识别，失败不影响主流程。"""
    if artifact.recognized_by == "manual":
        return
    config = get_ai_config(db)
    if not config.get("enabled"):
        return
    try:
        recognize_artifact(
            db,
            artifact,
            apply=True,
            use_icon=bool(config.get("use_icon", True)),
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("AI 自动识别失败 artifact=%s: %s", artifact.id, exc)


def encode_key(key: str) -> str:
    return encrypt_secret(key)
