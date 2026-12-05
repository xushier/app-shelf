from __future__ import annotations

import logging

from app.config import settings
from app.db import init_db
from app.services.jobs import Worker, build_scheduler

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s"
)

if __name__ == "__main__":
    settings.ensure_dirs()
    init_db()
    scheduler = build_scheduler()
    scheduler.start()
    Worker().run()
