from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from urllib.parse import parse_qs, urljoin, urlparse

from bs4 import BeautifulSoup
import httpx

from app.core.config import get_settings
from sources.base import BaseSource, RawAnnouncement

SBB_BASE_URL = "https://kamuilan.sbb.gov.tr"
TR_TZ = timezone(timedelta(hours=3))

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

SBB_DATE_RANGE_RE = re.compile(
    r"(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)(?:\s+(20\d{2}))?\s*[-–—]\s*(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)(?:\s+(20\d{2}))?"
)


def tr_lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


def parse_sbb_dates(title: str) -> tuple[datetime | None, datetime | None]:
    """'11 Aralık - 25 Aralık' gibi tarih aralığından (published_at, deadline_at) ayıklar."""
    matches = list(SBB_DATE_RANGE_RE.finditer(title))
    if not matches:
        return None, None

    match = matches[-1]
    s_day_s, s_month_s, s_year_s, e_day_s, e_month_s, e_year_s = match.groups()
    s_month = TR_MONTHS.get(tr_lower(s_month_s))
    e_month = TR_MONTHS.get(tr_lower(e_month_s))
    if s_month is None or e_month is None:
        return None, None

    now = datetime.now(timezone.utc)
    if s_year_s and e_year_s:
        s_year, e_year = int(s_year_s), int(e_year_s)
    elif e_year_s:
        e_year = int(e_year_s)
        s_year = e_year - 1 if e_month < s_month else e_year
    elif s_year_s:
        s_year = int(s_year_s)
        e_year = s_year + 1 if e_month < s_month else s_year
    else:
        if e_month < s_month:
            if now.month <= 2:
                s_year, e_year = now.year - 1, now.year
            else:
                s_year, e_year = now.year, now.year + 1
        else:
            s_year = e_year = now.year

    try:
        published_at = datetime(s_year, s_month, int(s_day_s), 0, 0, 0, tzinfo=TR_TZ)
        deadline_at = datetime(e_year, e_month, int(e_day_s), 23, 59, 0, tzinfo=TR_TZ)
        return published_at, deadline_at
    except ValueError:
        return None, None


def classify_sbb_bucket(title: str) -> str:
    low = tr_lower(title)
    if "belediye" in low:
        return "belediyeler"
    if "üniversite" in low or "yüksek teknoloji enstitü" in low:
        return "universiteler"
    return "bakanliklar"


async def fetch_sbb_pdf(stored_url: str, title: str) -> tuple[bytes | None, str]:
    """
    kamuilan.sbb.gov.tr ilanDetay.aspx?kod=... adresleri yalnızca Referer başlığı
    https://kamuilan.sbb.gov.tr/ olduğunda PDF döndürür; aksi halde 404 verir.
    Kayıtlı kod süresi dolduysa güncel ana sayfadan aynı başlığın taze linkini bulur.
    """
    settings = get_settings()
    base_headers = {
        "User-Agent": settings.user_agent,
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        "Referer": f"{SBB_BASE_URL}/",
    }

    try:
        async with httpx.AsyncClient(
            timeout=settings.http_timeout_seconds,
            follow_redirects=True,
            headers=base_headers,
        ) as client:
            # 1) Önce kayıtlı URL'yi Referer ile dene
            if stored_url.startswith(SBB_BASE_URL):
                resp = await client.get(stored_url)
                if resp.status_code == 200 and resp.content.startswith(b"%PDF"):
                    return resp.content, stored_url

            # 2) Kod dönmüş/süresi dolmuşsa ana sayfadan aynı ilanın güncel kodunu bul
            index_resp = await client.get(SBB_BASE_URL)
            index_resp.raise_for_status()
            soup = BeautifulSoup(index_resp.content, "html.parser")
            target_norm = tr_lower(" ".join(title.split()))

            matched_url: str | None = None
            for anchor in soup.find_all("a", href=True):
                href = anchor["href"].strip()
                if "ilandetay.aspx" not in href.lower():
                    continue
                cand_title = " ".join(anchor.get_text(" ", strip=True).split())
                cand_norm = tr_lower(cand_title)
                if cand_norm == target_norm or target_norm[:60] in cand_norm or cand_norm[:60] in target_norm:
                    matched_url = urljoin(SBB_BASE_URL + "/", href)
                    break

            if matched_url:
                fresh_resp = await client.get(matched_url)
                if fresh_resp.status_code == 200 and fresh_resp.content.startswith(b"%PDF"):
                    return fresh_resp.content, matched_url
    except Exception:
        return None, stored_url

    return None, stored_url


class _BaseSbbSource(BaseSource):
    base_url = SBB_BASE_URL
    fetch_type = "html"
    bucket: str = ""
    default_category: str = "Kamu İlanı"

    async def fetch(self) -> list[RawAnnouncement]:
        async with self.create_http_client() as client:
            response = await client.get(self.base_url)
            response.raise_for_status()

        soup = BeautifulSoup(response.content, "html.parser")
        results: list[RawAnnouncement] = []
        seen_titles: set[str] = set()

        for anchor in soup.find_all("a", href=True):
            href = anchor["href"].strip()
            if "ilandetay.aspx" not in href.lower():
                continue

            title = " ".join(anchor.get_text(" ", strip=True).split())
            if len(title) < 15:
                continue

            if classify_sbb_bucket(title) != self.bucket:
                continue

            norm_title = tr_lower(title)
            if norm_title in seen_titles:
                continue
            seen_titles.add(norm_title)

            full_url = urljoin(self.base_url + "/", href)
            kod = parse_qs(urlparse(full_url).query).get("kod", [None])[0]
            published_at, deadline_at = parse_sbb_dates(title)

            results.append(
                RawAnnouncement(
                    title=title[:500],
                    url=full_url[:1000],
                    institution=self.name,
                    category=self.default_category,
                    external_id=kod[:255] if kod else None,
                    dedup_key=norm_title,
                    published_at=published_at,
                    deadline_at=deadline_at,
                )
            )

        return results


class BakanliklarSource(_BaseSbbSource):
    slug = "bakanliklar"
    name = "Bakanlıklar"
    bucket = "bakanliklar"
    default_category = "Bakanlık / Kamu Kurumu"


class UniversitelerSource(_BaseSbbSource):
    slug = "universiteler"
    name = "Üniversiteler"
    bucket = "universiteler"
    default_category = "Üniversite Personel / Akademik"


class BelediyelerSource(_BaseSbbSource):
    slug = "belediyeler"
    name = "Belediyeler"
    bucket = "belediyeler"
    default_category = "Belediye Alımı"
