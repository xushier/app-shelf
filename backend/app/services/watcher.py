from __future__ import annotations

import re
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlparse

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Artifact, LinkWatch, LinkWatchEvent
from app.services import scanner
from app.services.storage import safe_filename, unique_path


def _json_get(data, path: str | None):
    if not path:
        return None
    current = data
    for part in path.split("."):
        if not part:
            continue
        if isinstance(current, list):
            try:
                current = current[int(part)]
                continue
            except (ValueError, IndexError):
                return None
        if isinstance(current, dict):
            current = current.get(part)
        else:
            return None
        if current is None:
            return None
    return current


def _filename_from_headers(headers: dict, url: str, fallback: str) -> str:
    disposition = headers.get("content-disposition") or headers.get("Content-Disposition")
    if disposition:
        match = re.search(r"filename\*=UTF-8''([^;]+)", disposition, re.I)
        if match:
            return safe_filename(unquote(match.group(1)))
        match = re.search(r'filename="?([^";]+)"?', disposition, re.I)
        if match:
            return safe_filename(unquote(match.group(1).strip()))
    name = Path(urlparse(url).path).name
    return safe_filename(unquote(name) if name else fallback)


def _download(url: str, headers: dict, fallback_name: str) -> tuple[Path, str, dict]:
    folder = settings.tmp_dir / "watchers"
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / f"{uuid.uuid4().hex}.part"
    total = 0
    with httpx.stream(
        "GET", url, headers=headers, follow_redirects=True, timeout=120
    ) as response:
        response.raise_for_status()
        content_type = response.headers.get("content-type", "")
        if "text/html" in content_type:
            raise ValueError("链接返回 HTML 页面，v1 不支持网页抓取")
        name = _filename_from_headers(dict(response.headers), url, fallback_name)
        with tmp.open("wb") as handle:
            for chunk in response.iter_bytes(1024 * 1024):
                total += len(chunk)
                if total > settings.max_upload_bytes:
                    raise ValueError("下载文件超过大小限制")
                handle.write(chunk)
        meta = dict(response.headers)
    if total == 0:
        tmp.unlink(missing_ok=True)
        raise ValueError("下载内容为空")
    return tmp, name, meta


def import_url(db: Session, url: str) -> Artifact | None:
    """一次性链接导入：下载到收件箱并按普通上传文件解析，不建立监控。"""
    if urlparse(url).scheme not in {"http", "https"}:
        raise ValueError("链接必须是 http/https 地址")
    tmp, filename, _meta = _download(url, {}, "download")
    try:
        target = unique_path(settings.inbox_dir / safe_filename(filename))
        shutil.move(str(tmp), target)
        _file, artifact, _status = scanner.ingest_file(
            db, target, source_id=None, from_inbox=True, deep=False
        )
    finally:
        tmp.unlink(missing_ok=True)
    if artifact is not None:
        artifact.source_url = url
        artifact.from_inbox = True
        db.commit()
    return artifact


def _ingest_download(
    db: Session,
    watch: LinkWatch,
    tmp_path: Path,
    filename: str,
    version: str | None,
    url: str,
) -> Artifact | None:
    target = unique_path(settings.inbox_dir / safe_filename(filename))
    shutil.move(str(tmp_path), target)
    _file, artifact, _status = scanner.ingest_file(
        db, target, source_id=None, from_inbox=True, deep=False
    )
    if artifact is not None:
        if watch.app_id:
            artifact.app_id = watch.app_id
        artifact.source_url = url
        artifact.category = watch.category or artifact.category
        artifact.platform = watch.platform or artifact.platform
        if version:
            artifact.version_label = version
        db.commit()
    return artifact


def check_link(db: Session, watch_id: int | None, job_id: int | None = None) -> dict:
    watch = db.get(LinkWatch, watch_id) if watch_id else None
    if watch is None:
        raise ValueError("监控项不存在")
    headers = {str(k): str(v) for k, v in (watch.headers or {}).items()}
    now = datetime.now(timezone.utc)
    result = {"watch_id": watch.id, "status": "ok"}
    download_source = watch.url
    try:
        if watch.mode == "json":
            response = httpx.get(
                watch.url, headers=headers, follow_redirects=True, timeout=60
            )
            response.raise_for_status()
            data = response.json()
            version = _json_get(data, watch.json_path_version)
            download_url = _json_get(data, watch.json_path_url)
            version = str(version) if version is not None else None
            if not download_url:
                raise ValueError("JSON 中未找到下载地址")
            download_source = str(download_url)
            if version and version == watch.last_version:
                result["status"] = "not_modified"
                watch.last_checked_at = now
                db.commit()
                return result
            tmp, filename, _meta = _download(
                download_source, headers, f"{watch.name}{Path(urlparse(download_source).path).suffix}"
            )
        else:
            conditional = dict(headers)
            if watch.last_etag:
                conditional["If-None-Match"] = watch.last_etag
            if watch.last_modified:
                conditional["If-Modified-Since"] = watch.last_modified
            with httpx.stream(
                "GET", watch.url, headers=conditional, follow_redirects=True, timeout=120
            ) as response:
                if response.status_code == 304:
                    watch.last_checked_at = now
                    db.commit()
                    result["status"] = "not_modified"
                    return result
                response.raise_for_status()
                etag = response.headers.get("etag")
                last_modified = response.headers.get("last-modified")
                content_type = response.headers.get("content-type", "")
                if "text/html" in content_type:
                    raise ValueError("链接返回 HTML 页面，v1 不支持网页抓取")
                filename = _filename_from_headers(
                    dict(response.headers), watch.url, watch.name
                )
                folder = settings.tmp_dir / "watchers"
                folder.mkdir(parents=True, exist_ok=True)
                tmp = folder / f"{uuid.uuid4().hex}.part"
                total = 0
                with tmp.open("wb") as handle:
                    for chunk in response.iter_bytes(1024 * 1024):
                        total += len(chunk)
                        if total > settings.max_upload_bytes:
                            raise ValueError("下载文件超过大小限制")
                        handle.write(chunk)
            version = None
            watch.last_etag = etag
            watch.last_modified = last_modified

        artifact = _ingest_download(db, watch, tmp, filename, version, download_source)
        if artifact is not None and artifact.version_label:
            version = artifact.version_label
        watch.last_version = version or watch.last_version
        watch.last_checked_at = now
        db.add(
            LinkWatchEvent(
                watch_id=watch.id,
                version=version,
                download_url=download_source,
                file_id=artifact.file_id if artifact else None,
                status="downloaded",
                message=None,
            )
        )
        db.commit()
        result.update(
            {
                "status": "downloaded",
                "artifact_id": artifact.id if artifact else None,
                "version": version,
            }
        )
        return result
    except Exception as exc:  # noqa: BLE001
        watch.last_checked_at = now
        db.add(
            LinkWatchEvent(
                watch_id=watch.id,
                version=None,
                download_url=watch.url,
                status="error",
                message=str(exc)[:2000],
            )
        )
        db.commit()
        result.update({"status": "error", "message": str(exc)})
        return result
