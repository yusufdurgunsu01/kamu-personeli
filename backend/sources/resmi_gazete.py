from __future__ import annotations

from urllib.parse import urljoin

from bs4 import BeautifulSoup

from sources.base import BaseSource, RawAnnouncement

PERSONNEL_KEYWORDS = (
    "personel",
    "memur",
    "alım",
    "alim",
    "sınav",
    "sinav",
    "sözleşmeli",
    "sozlesmeli",
    "kadro",
    "öğretim",
    "ogretim",
    "atama",
    "işçi",
    "isci",
    "ilan",
)


class ResmiGazeteSource(BaseSource):
    slug = "resmi-gazete"
    name = "Resmî Gazete"
    base_url = "https://www.resmigazete.gov.tr"
    fetch_type = "html"

    async def fetch(self) -> list[RawAnnouncement]:
        async with self.create_http_client() as client:
            response = await client.get(self.base_url)
            response.raise_for_status()

        soup = BeautifulSoup(response.content, "html.parser")
        results: list[RawAnnouncement] = []
        seen_urls: set[str] = set()

        for anchor in soup.find_all("a", href=True):
            href = anchor["href"].strip()
            title = " ".join(anchor.get_text(" ", strip=True).split()).lstrip("–—- ").strip()

            if len(title) < 15:
                continue
            if not any(ext in href.lower() for ext in (".pdf", ".htm", ".html")):
                continue

            full_url = urljoin(self.base_url + "/", href)
            if full_url in seen_urls:
                continue
            seen_urls.add(full_url)

            lower_title = title.lower()
            is_personnel = any(keyword in lower_title for keyword in PERSONNEL_KEYWORDS)

            results.append(
                RawAnnouncement(
                    title=title[:500],
                    url=full_url[:1000],
                    institution="Resmî Gazete",
                    category="Personel / İlan" if is_personnel else "Resmî Gazete Duyurusu",
                    raw_metadata={"is_personnel_match": is_personnel},
                )
            )

            if len(results) >= 30:
                break

        return results