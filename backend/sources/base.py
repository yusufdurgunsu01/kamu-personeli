from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
import hashlib
from typing import Any

import httpx

from app.core.config import get_settings


def make_content_hash(source_slug: str, title: str, url: str, dedup_key: str | None = None) -> str:
    """Kaynak + başlık + link (veya özel dedup_key) bilgisinden benzersiz SHA-256 özeti üretir."""
    if dedup_key:
        normalized = f"{source_slug.strip().lower()}|{dedup_key.strip().lower()}"
    else:
        normalized = f"{source_slug.strip().lower()}|{title.strip().lower()}|{url.strip()}"
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


@dataclass
class RawAnnouncement:
    title: str
    url: str
    institution: str | None = None
    category: str | None = None
    city: str | None = None
    summary: str | None = None
    external_id: str | None = None
    dedup_key: str | None = None
    published_at: datetime | None = None
    deadline_at: datetime | None = None
    raw_metadata: dict[str, Any] = field(default_factory=dict)


class BaseSource(ABC):
    slug: str = ""
    name: str = ""
    base_url: str = ""
    fetch_type: str = "html"  # api | rss | html

    def create_http_client(self) -> httpx.AsyncClient:
        settings = get_settings()
        return httpx.AsyncClient(
            timeout=settings.http_timeout_seconds,
            follow_redirects=True,
            headers={
                "User-Agent": settings.user_agent,
                "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
            },
        )

    @abstractmethod
    async def fetch(self) -> list[RawAnnouncement]:
        """Kaynaktan güncel ilanları çeker ve standart RawAnnouncement listesi döndürür."""
        raise NotImplementedError