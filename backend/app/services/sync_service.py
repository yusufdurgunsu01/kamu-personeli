from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import time
from typing import Any

from sqlalchemy import select

from app.core.database import SessionLocal
from app.models.announcement import Announcement
from app.models.fetch_log import FetchLog
from app.models.source import Source
from app.services.push_service import send_new_announcement_pushes
from app.services.ws_manager import ws_manager
from sources.base import RawAnnouncement, make_content_hash
from sources.registry import SOURCE_REGISTRY, get_source_collector


async def ingest_source_items(slug: str, raw_items: list[RawAnnouncement]) -> dict[str, Any]:
    """Dışarıdan (ör. Türkiye IP'li toplayıcıdan) gönderilen ilanları kaydeder, loglar ve yayınlar."""
    started_at = time.perf_counter()
    now = datetime.now(timezone.utc)
    db = SessionLocal()

    try:
        source = db.scalar(select(Source).where(Source.slug == slug))
        if source is None:
            return {"slug": slug, "status": "error", "error": "Kaynak veritabanında bulunamadı"}

        new_records: list[Announcement] = []
        seen_hashes: set[str] = set()
        seen_urls: set[str] = set()

        for item in raw_items:
            content_hash = make_content_hash(slug, item.title, item.url, dedup_key=item.dedup_key)
            if content_hash in seen_hashes or item.url in seen_urls:
                continue
            seen_hashes.add(content_hash)
            seen_urls.add(item.url)

            existing = db.scalar(
                select(Announcement).where(
                    (Announcement.content_hash == content_hash) | (Announcement.url == item.url)
                )
            )
            if existing is not None:
                if existing.url != item.url and item.dedup_key:
                    url_taken = db.scalar(select(Announcement.id).where(Announcement.url == item.url))
                    if url_taken is None:
                        existing.url = item.url
                        existing.external_id = item.external_id
                if item.deadline_at is not None and existing.deadline_at != item.deadline_at:
                    existing.deadline_at = item.deadline_at
                if item.published_at is not None and existing.published_at != item.published_at:
                    existing.published_at = item.published_at
                continue

            record = Announcement(
                source_id=source.id,
                external_id=item.external_id,
                content_hash=content_hash,
                title=item.title,
                institution=item.institution or source.name,
                category=item.category,
                city=item.city,
                summary=item.summary,
                url=item.url,
                published_at=item.published_at or now,
                deadline_at=item.deadline_at,
                raw_metadata=item.raw_metadata or None,
            )
            db.add(record)
            new_records.append(record)

        duration_ms = int((time.perf_counter() - started_at) * 1000)
        source.last_checked_at = now
        source.last_status = "success"
        source.last_error = None

        db.add(
            FetchLog(
                source_id=source.id,
                status="success",
                items_found=len(raw_items),
                items_inserted=len(new_records),
                duration_ms=duration_ms,
            )
        )
        db.commit()

        if new_records:
            broadcast_items = [
                {
                    "id": rec.id,
                    "source_slug": source.slug,
                    "source_name": source.name,
                    "title": rec.title,
                    "institution": rec.institution,
                    "category": rec.category,
                    "url": rec.url,
                    "published_at": rec.published_at.isoformat() if rec.published_at else None,
                    "deadline_at": rec.deadline_at.isoformat() if rec.deadline_at else None,
                    "created_at": rec.created_at.isoformat() if rec.created_at else now.isoformat(),
                }
                for rec in new_records
            ]
            await ws_manager.broadcast(
                {
                    "type": "new_announcements",
                    "source": source.slug,
                    "source_name": source.name,
                    "count": len(broadcast_items),
                    "items": broadcast_items,
                }
            )
            await send_new_announcement_pushes(
                source_slug=source.slug,
                source_name=source.name,
                items=broadcast_items,
            )

        return {
            "slug": slug,
            "status": "success",
            "items_found": len(raw_items),
            "items_inserted": len(new_records),
            "duration_ms": duration_ms,
        }
    except Exception as exc:
        db.rollback()
        return {"slug": slug, "status": "error", "error": f"{type(exc).__name__}: {exc}"}
    finally:
        db.close()


async def sync_source(slug: str) -> dict[str, Any]:
    """Tek bir kaynağı izole şekilde tarar, yeni ilanları kaydeder, loglar ve WebSocket + Push ile yayınlar."""
    collector = get_source_collector(slug)
    if collector is None:
        return {"slug": slug, "status": "skipped", "reason": "Toplayıcı henüz tanımlı değil"}

    started_at = time.perf_counter()
    now = datetime.now(timezone.utc)
    db = SessionLocal()

    try:
        source = db.scalar(select(Source).where(Source.slug == slug))
        if source is None:
            return {"slug": slug, "status": "error", "error": "Kaynak veritabanında bulunamadı"}
        if not source.is_active:
            return {"slug": slug, "status": "skipped", "reason": "Kaynak pasif"}

        raw_items = await collector.fetch()

        new_records: list[Announcement] = []
        seen_hashes: set[str] = set()
        seen_urls: set[str] = set()

        for item in raw_items:
            content_hash = make_content_hash(slug, item.title, item.url, dedup_key=item.dedup_key)
            if content_hash in seen_hashes or item.url in seen_urls:
                continue
            seen_hashes.add(content_hash)
            seen_urls.add(item.url)

            existing = db.scalar(
                select(Announcement).where(
                    (Announcement.content_hash == content_hash) | (Announcement.url == item.url)
                )
            )
            if existing is not None:
                if existing.url != item.url and item.dedup_key:
                    url_taken = db.scalar(select(Announcement.id).where(Announcement.url == item.url))
                    if url_taken is None:
                        existing.url = item.url
                        existing.external_id = item.external_id
                if item.deadline_at is not None and existing.deadline_at != item.deadline_at:
                    existing.deadline_at = item.deadline_at
                if item.published_at is not None and existing.published_at != item.published_at:
                    existing.published_at = item.published_at
                continue

            record = Announcement(
                source_id=source.id,
                external_id=item.external_id,
                content_hash=content_hash,
                title=item.title,
                institution=item.institution or source.name,
                category=item.category,
                city=item.city,
                summary=item.summary,
                url=item.url,
                published_at=item.published_at or now,
                deadline_at=item.deadline_at,
                raw_metadata=item.raw_metadata or None,
            )
            db.add(record)
            new_records.append(record)

        duration_ms = int((time.perf_counter() - started_at) * 1000)
        source.last_checked_at = now
        source.last_status = "success"
        source.last_error = None

        db.add(
            FetchLog(
                source_id=source.id,
                status="success",
                items_found=len(raw_items),
                items_inserted=len(new_records),
                duration_ms=duration_ms,
            )
        )
        db.commit()

        if new_records:
            broadcast_items = [
                {
                    "id": rec.id,
                    "source_slug": source.slug,
                    "source_name": source.name,
                    "title": rec.title,
                    "institution": rec.institution,
                    "category": rec.category,
                    "url": rec.url,
                    "published_at": rec.published_at.isoformat() if rec.published_at else None,
                    "created_at": rec.created_at.isoformat() if rec.created_at else now.isoformat(),
                }
                for rec in new_records
            ]
            await ws_manager.broadcast(
                {
                    "type": "new_announcements",
                    "source": source.slug,
                    "source_name": source.name,
                    "count": len(broadcast_items),
                    "items": broadcast_items,
                }
            )
            await send_new_announcement_pushes(
                source_slug=source.slug,
                source_name=source.name,
                items=broadcast_items,
            )

        return {
            "slug": slug,
            "status": "success",
            "items_found": len(raw_items),
            "items_inserted": len(new_records),
            "duration_ms": duration_ms,
        }

    except Exception as exc:
        db.rollback()
        duration_ms = int((time.perf_counter() - started_at) * 1000)
        error_text = f"{type(exc).__name__}: {exc}"

        source = db.scalar(select(Source).where(Source.slug == slug))
        if source is not None:
            source.last_checked_at = now
            source.last_status = "error"
            source.last_error = error_text
            db.add(
                FetchLog(
                    source_id=source.id,
                    status="error",
                    items_found=0,
                    items_inserted=0,
                    duration_ms=duration_ms,
                    error_message=error_text,
                )
            )
            db.commit()

        return {
            "slug": slug,
            "status": "error",
            "error": error_text,
            "duration_ms": duration_ms,
        }
    finally:
        db.close()


async def sync_all_sources() -> list[dict[str, Any]]:
    """Kayıtlı tüm kaynakları birbirinden bağımsız (izole) şekilde tarar."""
    tasks = [sync_source(slug) for slug in SOURCE_REGISTRY]
    return list(await asyncio.gather(*tasks))