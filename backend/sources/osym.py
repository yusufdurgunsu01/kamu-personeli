from __future__ import annotations

from datetime import datetime, timezone
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from sources.base import BaseSource, RawAnnouncement

TR_MONTHS = {
    "ocak": 1,
    "şubat": 2,
    "mart": 3,
    "nisan": 4,
    "mayıs": 5,
    "haziran": 6,
    "temmuz": 7,
    "ağustos": 8,
    "eylül": 9,
    "ekim": 10,
    "kasım": 11,
    "aralık": 12,
}

DATE_PREFIX_RE = re.compile(
    r"^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(20\d{2})\s+(.+)$"
)


def _tr_lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


class OsymSource(BaseSource):
    slug = "osym"
    name = "ÖSYM"
    base_url = "https://www.osym.gov.tr"
    announcements_url = "https://www.osym.gov.tr/Duyurular/Index"
    fetch_type = "html"

    async def fetch(self) -> list[RawAnnouncement]:
        async with self.create_http_client() as client:
            response = await client.get(self.announcements_url)
            response.raise_for_status()

        soup = BeautifulSoup(response.content, "html.parser")
        results: list[RawAnnouncement] = []
        seen_urls: set[str] = set()

        for anchor in soup.find_all("a", href=True):
            raw_text = " ".join(anchor.get_text(" ", strip=True).split())
            match = DATE_PREFIX_RE.match(raw_text)
            if not match:
                continue

            day_str, month_str, year_str, clean_title = match.groups()
            month = TR_MONTHS.get(_tr_lower(month_str))
            if month is None:
                continue

            href = anchor["href"].strip()
            full_url = urljoin(self.base_url + "/", href)
            if full_url in seen_urls:
                continue
            seen_urls.add(full_url)

            published_at = datetime(int(year_str), month, int(day_str), tzinfo=timezone.utc)
            low = _tr_lower(clean_title)
            if any(k in low for k in ("kpss", "ekpss", "yerleştirme", "tercih")):
                category = "KPSS / Yerleştirme"
            elif any(k in low for k in ("sonuç", "başvuru", "kılavuz")):
                category = "Sınav / Başvuru"
            else:
                category = "ÖSYM Duyurusu"

            results.append(
                RawAnnouncement(
                    title=clean_title[:500],
                    url=full_url[:1000],
                    institution="ÖSYM",
                    category=category,
                    published_at=published_at,
                )
            )

            if len(results) >= 40:
                break

        return results