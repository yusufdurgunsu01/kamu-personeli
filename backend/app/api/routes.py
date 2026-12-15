from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import RedirectResponse, Response
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import get_db
from app.models.announcement import Announcement
from app.models.device import DeviceToken
from app.models.source import Source
from app.schemas.announcement import (
    AnnouncementListResponse,
    AnnouncementOut,
    DeviceRegisterIn,
    IngestBatchIn,
    SourceOut,
)
from app.services.push_service import send_new_announcement_pushes
from app.services.sync_service import ingest_source_items, sync_all_sources, sync_source
from app.services.ws_manager import ws_manager
from sources.base import RawAnnouncement
from sources.kamu_ilan import SBB_BASE_URL, fetch_sbb_pdf

router = APIRouter()


def _to_announcement_out(item: Announcement) -> AnnouncementOut:
    return AnnouncementOut(
        id=item.id,
        source_slug=item.source.slug,
        source_name=item.source.name,
        title=item.title,
        institution=item.institution,
        category=item.category,
        city=item.city,
        summary=item.summary,
        url=item.url,
        published_at=item.published_at,
        deadline_at=item.deadline_at,
        created_at=item.created_at,
    )


@router.get("/api/v1/sources", response_model=list[SourceOut], tags=["Kaynaklar"])
def list_sources(db: Session = Depends(get_db)) -> list[SourceOut]:
    sources = db.scalars(select(Source).order_by(Source.id.asc())).all()
    counts_rows = db.execute(
        select(Announcement.source_id, func.count(Announcement.id)).group_by(Announcement.source_id)
    ).all()
    count_map = {source_id: count for source_id, count in counts_rows}

    result: list[SourceOut] = []
    for src in sources:
        data = SourceOut.model_validate(src)
        data.announcement_count = count_map.get(src.id, 0)
        result.append(data)
    return result


@router.get("/api/v1/announcements", response_model=AnnouncementListResponse, tags=["İlanlar"])
def list_announcements(
    source: str | None = Query(default=None, description="Kaynak slug filtresi (örn: osym, bakanliklar)"),
    q: str | None = Query(default=None, min_length=2, description="Başlık, kurum veya kategori araması"),
    sort: str = Query(default="deadline", description="Sıralama: deadline (en yakın son başvuru) veya newest"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> AnnouncementListResponse:
    base_query = (
        select(Announcement)
        .join(Announcement.source)
        .options(joinedload(Announcement.source))
        .where(Announcement.is_active.is_(True))
    )
    count_query = (
        select(func.count(Announcement.id))
        .join(Announcement.source)
        .where(Announcement.is_active.is_(True))
    )

    if source:
        base_query = base_query.where(Source.slug == source)
        count_query = count_query.where(Source.slug == source)

    if q:
        pattern = f"%{q.strip()}%"
        search_filter = or_(
            Announcement.title.ilike(pattern),
            Announcement.institution.ilike(pattern),
            Announcement.category.ilike(pattern),
        )
        base_query = base_query.where(search_filter)
        count_query = count_query.where(search_filter)

    total = db.scalar(count_query) or 0

    if sort == "newest":
        order_clauses = (
            Announcement.published_at.desc().nullslast(),
            Announcement.id.desc(),
        )
    else:
        tr_tz = timezone(timedelta(hours=3))
        now_start = datetime.now(tr_tz).replace(hour=0, minute=0, second=0, microsecond=0)
        is_upcoming = and_(Announcement.deadline_at.is_not(None), Announcement.deadline_at >= now_start)
        deadline_bucket = case(
            (is_upcoming, 0),
            (Announcement.deadline_at.is_(None), 1),
            else_=2,
        )
        upcoming_deadline_asc = case(
            (is_upcoming, Announcement.deadline_at),
            else_=None,
        )
        order_clauses = (
            deadline_bucket.asc(),
            upcoming_deadline_asc.asc().nullslast(),
            Announcement.published_at.desc().nullslast(),
            Announcement.id.desc(),
        )

    rows = db.scalars(
        base_query.order_by(*order_clauses)
        .offset(offset)
        .limit(limit)
    ).all()

    return AnnouncementListResponse(
        total=total,
        limit=limit,
        offset=offset,
        items=[_to_announcement_out(row) for row in rows],
    )


@router.get("/api/v1/announcements/{announcement_id}", response_model=AnnouncementOut, tags=["İlanlar"])
def get_announcement(announcement_id: int, db: Session = Depends(get_db)) -> AnnouncementOut:
    item = db.scalar(
        select(Announcement)
        .options(joinedload(Announcement.source))
        .where(Announcement.id == announcement_id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="İlan bulunamadı")
    return _to_announcement_out(item)


@router.get("/api/v1/announcements/{announcement_id}/open", tags=["İlanlar"])
async def open_announcement(announcement_id: int, db: Session = Depends(get_db)):
    """
    İlanın resmî sayfasını veya PDF belgesini 404 almadan açar.
    kamuilan.sbb.gov.tr ilanları Referer korumalı PDF olduğu için backend üzerinden sunulur.
    """
    item = db.scalar(select(Announcement).where(Announcement.id == announcement_id))
    if item is None:
        raise HTTPException(status_code=404, detail="İlan bulunamadı")

    if SBB_BASE_URL in item.url:
        pdf_bytes, fresh_url = await fetch_sbb_pdf(item.url, item.title)
        if pdf_bytes:
            if fresh_url != item.url:
                url_taken = db.scalar(select(Announcement.id).where(Announcement.url == fresh_url))
                if url_taken is None:
                    item.url = fresh_url
                    db.commit()
            return Response(
                content=pdf_bytes,
                media_type="application/pdf",
                headers={"Content-Disposition": 'inline; filename="kamu-ilani.pdf"'},
            )
        return RedirectResponse(url=SBB_BASE_URL, status_code=302)

    return RedirectResponse(url=item.url, status_code=302)


@router.post("/api/v1/sources/sync-all", tags=["Kaynaklar"])
async def trigger_sync_all() -> dict[str, Any]:
    results = await sync_all_sources()
    return {"results": results}


@router.post("/api/v1/sources/{slug}/sync", tags=["Kaynaklar"])
async def trigger_sync_source(slug: str) -> dict[str, Any]:
    return await sync_source(slug)


@router.post("/api/v1/sources/{slug}/ingest", tags=["Kaynaklar"])
async def ingest_source(
    slug: str,
    payload: IngestBatchIn,
    x_ingest_key: str | None = Header(default=None),
) -> dict[str, Any]:
    """Türkiye lokasyonlu toplayıcıdan gelen ilanları güvenli şekilde içeri aktarır."""
    expected_key = get_settings().ingest_api_key
    if expected_key and x_ingest_key != expected_key:
        raise HTTPException(status_code=401, detail="Geçersiz ingest anahtarı")

    raw_items = [
        RawAnnouncement(
            title=item.title,
            url=item.url,
            institution=item.institution,
            category=item.category,
            city=item.city,
            summary=item.summary,
            external_id=item.external_id,
            dedup_key=item.dedup_key,
            published_at=item.published_at,
            deadline_at=item.deadline_at,
            raw_metadata=item.raw_metadata or {},
        )
        for item in payload.items
    ]
    return await ingest_source_items(slug, raw_items)


@router.post("/api/v1/devices/register", tags=["Bildirimler"])
def register_device(payload: DeviceRegisterIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    device = db.scalar(
        select(DeviceToken).where(DeviceToken.expo_push_token == payload.expo_push_token)
    )
    if device is None:
        device = DeviceToken(
            expo_push_token=payload.expo_push_token,
            platform=payload.platform,
            subscribed_sources=payload.subscribed_sources,
            is_active=True,
        )
        db.add(device)
    else:
        device.platform = payload.platform or device.platform
        device.subscribed_sources = payload.subscribed_sources
        device.is_active = True

    db.commit()
    return {"status": "registered", "expo_push_token": device.expo_push_token}


@router.websocket("/ws/announcements")
async def announcements_ws(websocket: WebSocket) -> None:
    await ws_manager.connect(websocket)
    await websocket.send_json(
        {"type": "connected", "message": "Canlı kamu ilanı akışına bağlanıldı"}
    )
    try:
        while True:
            text = await websocket.receive_text()
            if text.strip().lower() == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)


@router.post("/api/v1/test/broadcast", tags=["Test"])
async def trigger_test_broadcast() -> dict[str, Any]:
    """Veritabanını kirletmeden WebSocket + Push canlı bildirim testi gönderir."""
    now = datetime.now(timezone.utc).isoformat()
    sample_item = {
        "id": 999999,
        "source_slug": "osym",
        "source_name": "ÖSYM (Test)",
        "title": "Test Bildirimi: KPSS 2026/2 Tercih Kılavuzu Yayınlandı",
        "institution": "ÖSYM",
        "category": "KPSS / Yerleştirme",
        "url": "https://www.osym.gov.tr/Duyurular/Index",
        "published_at": now,
        "created_at": now,
    }
    await ws_manager.broadcast(
        {
            "type": "new_announcements",
            "source": "osym",
            "source_name": "ÖSYM (Test)",
            "count": 1,
            "items": [sample_item],
        }
    )
    push_result = await send_new_announcement_pushes("osym", "ÖSYM (Test)", [sample_item])
    return {"status": "broadcasted", "push": push_result}