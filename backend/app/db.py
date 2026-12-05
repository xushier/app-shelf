from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if settings.is_sqlite else {},
)

if settings.is_sqlite:

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_connection, _connection_record):  # noqa: ANN001
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, class_=Session)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_columns() -> None:
    """为没有迁移工具的旧库补充新增列。"""
    from sqlalchemy import inspect, text

    inspector = inspect(engine)
    if "apps" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("apps")}
    statements = []
    if "screenshots" not in columns:
        statements.append("ALTER TABLE apps ADD COLUMN screenshots JSON")
    if "install_guide" not in columns:
        statements.append("ALTER TABLE apps ADD COLUMN install_guide TEXT")
    if statements:
        with engine.begin() as connection:
            for statement in statements:
                connection.execute(text(statement))


def init_db() -> None:
    from app import models  # noqa: F401

    settings.ensure_dirs()
    Base.metadata.create_all(bind=engine)
    _ensure_columns()
