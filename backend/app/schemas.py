from __future__ import annotations

from datetime import datetime
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class OkResponse(BaseModel):
    ok: bool = True
    message: str | None = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    role: str
    permissions: dict = Field(default_factory=dict)
    is_active: bool
    last_login_at: datetime | None = None
    created_at: datetime


class UserCreate(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=6, max_length=128)
    role: str = "user"
    permissions: dict = Field(default_factory=dict)


class UserUpdate(BaseModel):
    username: str | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)
    role: str | None = None
    permissions: dict | None = None
    is_active: bool | None = None


class LoginRequest(BaseModel):
    username: str
    password: str


class PasswordChange(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class SetupStatus(BaseModel):
    initialized: bool
    mount_root: str
    data_dir: str
    source_path: str | None = None
    inbox_in_sync: bool = False
    library_in_sync: bool = False
    mount_writable: bool = False
    managed_dirs: dict[str, bool] = Field(default_factory=dict)


class SetupRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=6, max_length=128)
    source_path: str = "."
    source_name: str = "同步目录"
    scan_interval_minutes: int = 30


class SourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    path: str
    is_active: bool
    auto_rename: bool
    auto_organize: bool
    confidence_threshold: float
    category_filters: list = Field(default_factory=list)
    last_scan_at: datetime | None = None
    created_at: datetime
    inbox_in_sync: bool = False
    library_in_sync: bool = False
    exists: bool = True


class SourceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    path: str = "."
    is_active: bool = True
    auto_rename: bool = False
    auto_organize: bool = False
    confidence_threshold: float = 0.75
    category_filters: list[str] = Field(default_factory=list)


class SourceUpdate(BaseModel):
    name: str | None = None
    path: str | None = None
    is_active: bool | None = None
    auto_rename: bool | None = None
    auto_organize: bool | None = None
    confidence_threshold: float | None = None
    category_filters: list[str] | None = None


class StorageStatus(BaseModel):
    mount_root: str
    data_dir: str
    mount_writable: bool
    total_bytes: int
    free_bytes: int
    inbox_in_sync: bool
    library_in_sync: bool
    managed_dirs: dict[str, str]
    source_path: str | None = None


class TagOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    color: str | None = None


class AppListItem(BaseModel):
    id: int
    name: str
    developer: str | None = None
    category: str | None = None
    description: str | None = None
    icon_url: str | None = None
    latest_version: str | None = None
    artifact_count: int = 0
    categories: list[str] = Field(default_factory=list)
    platforms: list[str] = Field(default_factory=list)
    total_size: int = 0
    low_confidence: bool = False
    tags: list[str] = Field(default_factory=list)
    updated_at: datetime | None = None


class FileOut(BaseModel):
    id: int
    path: str
    size: int
    ext: str
    sha256: str | None = None
    exists: bool = True
    parse_status: str


class VersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    channel: str = "stable"
    is_latest: bool = False
    release_date: datetime | None = None


class ArtifactOut(BaseModel):
    id: int
    app_id: int
    version_id: int | None = None
    file_id: int | None = None
    entry_type: str
    category: str
    category_label: str = ""
    platform: str | None = None
    arch: str | None = None
    item_name: str | None = None
    credit: str | None = None
    origin: str | None = None
    variant: str | None = None
    version_label: str | None = None
    note: str | None = None
    source_url: str | None = None
    confidence: float = 0.0
    recognized_by: str = "auto"
    status: str = "active"
    naming_dirty: bool = False
    from_inbox: bool = False
    source_type: str = "local"
    source_label: str = ""
    display_name: str | None = None
    extra: dict = Field(default_factory=dict)
    file: FileOut | None = None
    download_url: str | None = None
    target_path: str | None = None
    updated_at: datetime | None = None


class AppDetail(BaseModel):
    id: int
    name: str
    developer: str | None = None
    category: str | None = None
    description: str | None = None
    install_guide: str | None = None
    screenshots: list[str] = Field(default_factory=list)
    icon_url: str | None = None
    latest_version: str | None = None
    tags: list[TagOut] = Field(default_factory=list)
    versions: list[VersionOut] = Field(default_factory=list)
    artifacts: list[ArtifactOut] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class AppUpdate(BaseModel):
    name: str | None = None
    developer: str | None = None
    category: str | None = None
    description: str | None = None
    install_guide: str | None = None
    screenshots: list[str] | None = None
    tags: list[str] | None = None


class ReparseRequest(BaseModel):
    artifact_id: int | None = None


class AppShareOut(BaseModel):
    token: str
    url: str


class ArtifactUpdate(BaseModel):
    category: str | None = None
    platform: str | None = None
    arch: str | None = None
    item_name: str | None = None
    credit: str | None = None
    origin: str | None = None
    variant: str | None = None
    version_label: str | None = None
    note: str | None = None
    source_url: str | None = None
    extra: dict | None = None


class RenamePreview(BaseModel):
    artifact_id: int
    filename: str
    current_name: str | None = None
    target_dir: str | None = None
    target_path: str | None = None
    changed: bool = False
    naming_dirty: bool = False


class BatchRequest(BaseModel):
    action: str
    ids: list[int]
    tag: str | None = None


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    type: str
    status: str
    priority: int
    payload: dict = Field(default_factory=dict)
    result: dict = Field(default_factory=dict)
    progress: int = 0
    total: int = 0
    error: str | None = None
    attempts: int = 0
    max_attempts: int = 3
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None


class ScanRequest(BaseModel):
    target: str = "inbox"
    source_id: int | None = None


class UploadInit(BaseModel):
    file_name: str
    size: int
    chunk_size: int | None = None


class UploadOut(BaseModel):
    upload_id: str
    file_name: str
    size: int
    chunk_size: int
    total_chunks: int
    received_chunks: list[int] = Field(default_factory=list)
    status: str


class ShareCreate(BaseModel):
    artifact_id: int
    password: str | None = None
    expires_in_days: int | None = 7
    max_downloads: int | None = None


class ShareOut(BaseModel):
    id: int
    token: str
    artifact_id: int
    url: str
    has_password: bool = False
    expires_at: datetime | None = None
    max_downloads: int | None = None
    download_count: int = 0
    created_at: datetime | None = None


class SharePublicInfo(BaseModel):
    token: str
    app_name: str
    display_name: str | None = None
    size: int = 0
    requires_password: bool = False
    expires_at: datetime | None = None
    remaining_downloads: int | None = None
    valid: bool = True


class ShareUnlock(BaseModel):
    password: str


class ShareTicket(BaseModel):
    ticket: str


class LinkImportRequest(BaseModel):
    url: str


class LinkCreate(BaseModel):
    name: str
    url: str
    app_id: int | None = None
    mode: str = "direct"
    category: str = "official_installer"
    platform: str | None = None
    json_path_version: str | None = None
    json_path_url: str | None = None
    headers: dict = Field(default_factory=dict)
    interval_minutes: int = 1440
    enabled: bool = True


class LinkUpdate(BaseModel):
    name: str | None = None
    url: str | None = None
    app_id: int | None = None
    mode: str | None = None
    category: str | None = None
    platform: str | None = None
    json_path_version: str | None = None
    json_path_url: str | None = None
    headers: dict | None = None
    interval_minutes: int | None = None
    enabled: bool | None = None


class LinkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    url: str
    app_id: int | None = None
    mode: str
    category: str
    platform: str | None = None
    json_path_version: str | None = None
    json_path_url: str | None = None
    headers: dict = Field(default_factory=dict)
    interval_minutes: int
    enabled: bool
    last_checked_at: datetime | None = None
    last_version: str | None = None
    created_at: datetime


class TrashItem(BaseModel):
    id: int
    artifact_id: int | None = None
    app_name: str | None = None
    name: str
    path: str | None = None
    size: int = 0
    deleted_at: datetime | None = None


class SettingsPayload(BaseModel):
    naming_templates: dict[str, str] = Field(default_factory=dict)
    dir_templates: dict[str, str] = Field(default_factory=dict)
    ai: dict = Field(default_factory=dict)
    scanner: dict = Field(default_factory=dict)
    share: dict = Field(default_factory=dict)
    system: dict = Field(default_factory=dict)


class AITestRequest(BaseModel):
    protocol: str = "openai"
    base_url: str
    model: str
    api_key: str | None = None
    use_saved_key: bool = True


class AIRecognizeRequest(BaseModel):
    apply: bool = False
    use_icon: bool = True


class DashboardStats(BaseModel):
    apps: int
    artifacts: int
    total_size: int
    missing: int
    low_confidence: int
    pending_jobs: int
