from __future__ import annotations

import asyncio
import os
from pathlib import Path
import sys

import httpx

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from sources.registry import get_source_collector

CLOUD_API_URL = os.getenv("CLOUD_API_URL", "https://kamu-personeli-api.onrender.com").rstrip("/")
INGEST_API_KEY = os.getenv("INGEST_API_KEY", "").strip()
TR_ONLY_SLUGS = ("kariyer-kapisi", "bakanliklar", "universiteler", "belediyeler")


async def push_slug(client: httpx.AsyncClient, slug: str) -> dict:
    collector = get_source_collector(slug)
    if collector is None:
        return {"slug": slug, "status": "skipped"}

    items = await collector.fetch()
    payload = {
        "items": [
            {
                "title": item.title,
                "url": item.url,
                "institution": item.institution,
                "category": item.category,
                "city": item.city,
                "summary": item.summary,
                "external_id": item.external_id,
                "dedup_key": item.dedup_key,
                "published_at": item.published_at.isoformat() if item.published_at else None,
                "deadline_at": item.deadline_at.isoformat() if item.deadline_at else None,
                "raw_metadata": item.raw_metadata or None,
            }
            for item in items
        ]
    }

    headers = {"Content-Type": "application/json"}
    if INGEST_API_KEY:
        headers["X-Ingest-Key"] = INGEST_API_KEY

    all_items = payload["items"]
    total_inserted = 0
    chunk_size = 8

    for i in range(0, max(1, len(all_items)), chunk_size):
        chunk = all_items[i : i + chunk_size]
        last_exc: Exception | None = None
        for attempt in range(3):
            try:
                response = await client.post(
                    f"{CLOUD_API_URL}/api/v1/sources/{slug}/ingest",
                    json={"items": chunk},
                    headers=headers,
                )
                response.raise_for_status()
                data = response.json()
                total_inserted += int(data.get("items_inserted", 0))
                last_exc = None
                break
            except Exception as exc:
                last_exc = exc
                await asyncio.sleep(2 * (attempt + 1))
        if last_exc is not None:
            raise last_exc

    return {
        "slug": slug,
        "status": "success",
        "items_found": len(all_items),
        "items_inserted": total_inserted,
    }


async def main() -> None:
    print(f"Hedef bulut API: {CLOUD_API_URL}")
    async with httpx.AsyncClient(timeout=60) as client:
        for slug in TR_ONLY_SLUGS:
            try:
                res = await push_slug(client, slug)
                print(f"  [OK] {slug}: {res}")
            except Exception as exc:
                print(f"  [ERR] {slug}: {type(exc).__name__}: {exc}")


if __name__ == "__main__":
    asyncio.run(main())
