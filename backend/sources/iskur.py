from __future__ import annotations

from urllib.parse import urljoin

from bs4 import BeautifulSoup

from sources.base import BaseSource, RawAnnouncement


def _tr_lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


class IskurSource(BaseSource):
    slug = "iskur"
    name = "İŞKUR"
    base_url = "https://www.iskur.gov.tr"
    announcements_url = "https://www.iskur.gov.tr/duyurular/"
    fetch_type = "html"

    async def fetch(self) -> list[RawAnnouncement]:
        async with self.create_http_client() as client:
            response = await client.get(self.announcements_url)
            response.raise_for_status()

        soup = BeautifulSoup(response.content, "html.parser")
        results: list[RawAnnouncement] = []
        seen_urls: set[str] = set()

        for anchor in soup.find_all("a", href=True):
            href = anchor["href"].strip()
            if not href.startswith("/duyurular/") or href == "/duyurular/":
                continue

            title = " ".join(anchor.get_text(" ", strip=True).split())
            if len(title) < 15:
                continue

            full_url = urljoin(self.base_url, href)
            if full_url in seen_urls:
                continue
            seen_urls.add(full_url)

            low = _tr_lower(title)
            is_job = any(k in low for k in ("personel", "alım", "sınav", "işçi", "memur", "ilan"))

            results.append(
                RawAnnouncement(
                    title=title[:500],
                    url=full_url[:1000],
                    institution="İŞKUR",
                    category="Personel / İlan" if is_job else "İŞKUR Duyurusu",
                )
            )

            if len(results) >= 30:
                break

        return results