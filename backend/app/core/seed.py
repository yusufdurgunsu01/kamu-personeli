from sqlalchemy import select

from app.core.database import SessionLocal
from app.models.source import Source

DEFAULT_SOURCES = [
    {
        "slug": "kariyer-kapisi",
        "name": "Kariyer Kapısı",
        "base_url": "https://kariyerkapisi.gov.tr/isealim",
        "fetch_type": "api",
        "interval_minutes": 5,
    },
    {
        "slug": "osym",
        "name": "ÖSYM",
        "base_url": "https://www.osym.gov.tr",
        "fetch_type": "html",
        "interval_minutes": 5,
    },
    {
        "slug": "resmi-gazete",
        "name": "Resmî Gazete",
        "base_url": "https://www.resmigazete.gov.tr",
        "fetch_type": "html",
        "interval_minutes": 10,
    },
    {
        "slug": "iskur",
        "name": "İŞKUR",
        "base_url": "https://esube.iskur.gov.tr",
        "fetch_type": "api",
        "interval_minutes": 10,
    },
    {
        "slug": "bakanliklar",
        "name": "Bakanlıklar",
        "base_url": "https://kamuilan.sbb.gov.tr",
        "fetch_type": "html",
        "interval_minutes": 10,
    },
    {
        "slug": "universiteler",
        "name": "Üniversiteler",
        "base_url": "https://ilan.yok.gov.tr",
        "fetch_type": "html",
        "interval_minutes": 15,
    },
    {
        "slug": "belediyeler",
        "name": "Belediyeler",
        "base_url": "https://kamuilan.sbb.gov.tr",
        "fetch_type": "html",
        "interval_minutes": 15,
    },
]


def seed_sources() -> None:
    db = SessionLocal()
    added = 0
    try:
        for item in DEFAULT_SOURCES:
            existing = db.scalar(select(Source).where(Source.slug == item["slug"]))
            if existing is None:
                db.add(Source(**item))
                added += 1
            elif existing.slug == "kariyer-kapisi" and "cbiko.gov.tr" in existing.base_url:
                existing.base_url = item["base_url"]
        db.commit()
        print(f"Seed tamamlandi! Yeni eklenen kaynak sayisi: {added}")
    finally:
        db.close()