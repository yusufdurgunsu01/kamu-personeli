from __future__ import annotations

import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import select

from app.core.database import SessionLocal
from app.models.source import Source
from app.services.sync_service import sync_source
from sources.registry import SOURCE_REGISTRY

logger = logging.getLogger(__name__)

scheduler = AsyncIOScheduler(timezone="Europe/Istanbul")


def start_scheduler() -> None:
    """Her aktif kaynak için bağımsız periyodik tarama görevi başlatır."""
    if scheduler.running:
        return

    db = SessionLocal()
    try:
        sources = db.scalars(select(Source).where(Source.is_active.is_(True))).all()
        for source in sources:
            if source.slug not in SOURCE_REGISTRY:
                continue
            scheduler.add_job(
                sync_source,
                trigger="interval",
                minutes=max(1, source.interval_minutes),
                args=[source.slug],
                id=f"sync_{source.slug}",
                name=f"Tarama: {source.name}",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )
            logger.info("Zamanlayıcı görevi eklendi: %s (%d dk)", source.slug, source.interval_minutes)
    finally:
        db.close()

    scheduler.start()


def stop_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)