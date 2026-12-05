from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="APP_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    env: str = "development"
    version: str = "0.0.0"
    secret_key: str = "dev-insecure-change-me"
    data_dir: Path = Field(default_factory=lambda: Path("data").resolve())
    mount_root: Path = Field(default_factory=lambda: Path("data/mount").resolve())
    database_url: str = ""

    host: str = "0.0.0.0"
    port: int = 8000
    cors_origins: str = ""
    cookie_secure: bool = False
    session_token_days: int = 7

    worker_enabled: bool = True
    scan_interval_minutes: int = 30
    sync_hash_limit_mb: int = 64
    max_upload_mb: int = 20480
    chunk_size_mb: int = 8
    trash_retention_days: int = 30
    job_retention_days: int = 7
    seven_zip_bin: str = "7zz"
    static_dir: Path | None = None

    @model_validator(mode="after")
    def _fill_paths(self) -> "Settings":
        self.data_dir = self.data_dir.expanduser().resolve()
        self.mount_root = self.mount_root.expanduser().resolve()
        if not self.database_url:
            db_path = self.data_dir / "db" / "appmanager.db"
            self.database_url = f"sqlite:///{db_path.as_posix()}"
        if self.static_dir is not None:
            self.static_dir = self.static_dir.expanduser().resolve()
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def db_dir(self) -> Path:
        return self.data_dir / "db"

    @property
    def tmp_dir(self) -> Path:
        return self.data_dir / "tmp"

    @property
    def icon_dir(self) -> Path:
        return self.data_dir / "icons"

    @property
    def inbox_dir(self) -> Path:
        return self.mount_root / "inbox"

    @property
    def library_dir(self) -> Path:
        return self.mount_root / "Z"

    @property
    def internal_dir(self) -> Path:
        return self.mount_root / ".appmanager"

    @property
    def trash_dir(self) -> Path:
        return self.internal_dir / "trash"

    @property
    def sync_hash_limit_bytes(self) -> int:
        return self.sync_hash_limit_mb * 1024 * 1024

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def chunk_size_bytes(self) -> int:
        return self.chunk_size_mb * 1024 * 1024

    def ensure_dirs(self) -> None:
        for path in (
            self.data_dir,
            self.db_dir,
            self.tmp_dir,
            self.icon_dir,
            self.mount_root,
            self.inbox_dir,
            self.library_dir,
            self.internal_dir,
            self.trash_dir,
        ):
            path.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
