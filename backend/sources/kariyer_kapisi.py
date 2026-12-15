from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sources.base import BaseSource, RawAnnouncement

TR_TZ = timezone(timedelta(hours=3))


def _parse_iso_dt(raw: str | None) -> datetime | None:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=TR_TZ)
        return dt
    except ValueError:
        return None


class KariyerKapisiSource(BaseSource):
    slug = "kariyer-kapisi"
    name = "Kariyer Kapısı"
    base_url = "https://kariyerkapisi.gov.tr/isealim"
    api_url = "https://api.kariyerkapisi.gov.tr/api/ilan/GetIseAlimPage"
    fetch_type = "api"

    async def fetch(self) -> list[RawAnnouncement]:
        payload = {
            "krM_ID": 0,
            "searchText": "",
            "il": "0",
            "ilanTuru": "0",
        }
        async with self.create_http_client() as client:
            response = await client.post(
                self.api_url,
                json=payload,
                headers={
                    "Origin": "https://kariyerkapisi.gov.tr",
                    "Referer": "https://kariyerkapisi.gov.tr/isealim",
                    "Content-Type": "application/json",
                },
            )
            response.raise_for_status()
            data = response.json()

        raw_list = data.get("searchIlan") or []
        now = datetime.now(timezone.utc)
        results: list[RawAnnouncement] = []
        seen_guids: set[str] = set()

        for item in raw_list:
            guid = str(item.get("guid") or "").strip()
            title = " ".join(str(item.get("ilanBaslik") or "").split())
            if not title:
                continue

            deadline_at = _parse_iso_dt(item.get("bitTarih"))
            if deadline_at is not None and deadline_at.date() < now.date():
                continue

            ilan_tipi = item.get("ilanTipi")
            basvuru_linki = str(item.get("basvuruLinki") or "").strip()
            if ilan_tipi == 1 or not basvuru_linki:
                if not guid:
                    continue
                url = f"https://kariyerkapisi.gov.tr/IlanDetay?i={guid}"
            else:
                url = basvuru_linki

            dedup_id = guid or url
            if dedup_id in seen_guids:
                continue
            seen_guids.add(dedup_id)

            kurum = " ".join(str(item.get("kurumAdi") or "").split()) or self.name
            birim = " ".join(str(item.get("birimAdi") or "").split())
            summary = f"{kurum} — {birim}" if birim and birim.lower() != kurum.lower() else kurum

            results.append(
                RawAnnouncement(
                    title=title[:500],
                    url=url[:1000],
                    institution=kurum[:255],
                    category=str(item.get("ilanTuru") or "Kariyer Kapısı İlanı")[:100],
                    summary=summary,
                    external_id=guid[:255] if guid else None,
                    dedup_key=guid if guid else None,
                    published_at=_parse_iso_dt(item.get("basTarih")) or _parse_iso_dt(item.get("onayDate")),
                    deadline_at=deadline_at,
                    raw_metadata={
                        "ilanTipi": ilan_tipi,
                        "sonDurumu": item.get("sonDurumu"),
                    },
                )
            )

        return results
