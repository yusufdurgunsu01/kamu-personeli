from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select

from app.api.routes import router as api_router
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, check_db_connection, engine
from app.core.scheduler import scheduler, start_scheduler, stop_scheduler
from app.core.seed import seed_sources
import app.models  # noqa: F401  # Modellerin Base'e kaydolması için
from app.models.announcement import Announcement
from app.services.sync_service import sync_all_sources

logger = logging.getLogger(__name__)
settings = get_settings()


async def _initial_sync_if_empty() -> None:
    db = SessionLocal()
    try:
        total = db.scalar(select(func.count(Announcement.id))) or 0
    finally:
        db.close()

    if total == 0:
        logger.info("Veritabanı boş — 7 kaynak için ilk tarama arka planda başlatılıyor...")
        results = await sync_all_sources()
        logger.info("İlk tarama tamamlandı: %s", results)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    seed_sources()
    start_scheduler()
    initial_task = asyncio.create_task(_initial_sync_if_empty())
    try:
        yield
    finally:
        if not initial_task.done():
            initial_task.cancel()
        stop_scheduler()


app = FastAPI(
    title="Kamu Personeli API",
    description="Kamu personeli ilan ve duyuru takip sistemi",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/")
def home():
    return {
        "message": "Kamu Personeli API çalışıyor!",
        "status": "active",
        "docs": "/docs",
    }


@app.get("/health")
def health_check():
    db_ok, db_error = check_db_connection()
    return {
        "status": "healthy" if db_ok else "degraded",
        "database": "connected" if db_ok else "error",
        "database_error": db_error,
        "scheduler_running": scheduler.running,
        "scheduled_jobs": len(scheduler.get_jobs()),
        "server_time": datetime.now(timezone.utc).isoformat(),
    }
