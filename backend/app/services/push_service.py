from __future__ import annotations

import logging
from typing import Any

import httpx
from sqlalchemy import select

from app.core.database import SessionLocal
from app.models.device import DeviceToken

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


async def send_new_announcement_pushes(
    source_slug: str,
    source_name: str,
    items: list[dict[str, Any]],
) -> dict[str, int]:
    """Kayıtlı Expo cihaz token'larına yeni ilan bildirimi gönderir."""
    if not items:
        return {"sent": 0, "deactivated": 0}

    db = SessionLocal()
    try:
        devices = db.scalars(
            select(DeviceToken).where(DeviceToken.is_active.is_(True))
        ).all()

        target_devices = [
            dev
            for dev in devices
            if not dev.subscribed_sources or source_slug in dev.subscribed_sources
        ]
        if not target_devices:
            return {"sent": 0, "deactivated": 0}

        first_item = items[0]
        title = (
            f"Yeni {source_name} İlanı"
            if len(items) == 1
            else f"{source_name}: {len(items)} Yeni İlan"
        )
        body = str(first_item.get("title", "Yeni kamu ilanı yayınlandı"))[:180]

        messages = [
            {
                "to": dev.expo_push_token,
                "sound": "default",
                "title": title,
                "body": body,
                "data": {
                    "source": source_slug,
                    "url": first_item.get("url"),
                    "announcement_id": first_item.get("id"),
                },
            }
            for dev in target_devices
        ]

        sent = 0
        deactivated = 0

        async with httpx.AsyncClient(timeout=15) as client:
            for i in range(0, len(messages), 100):
                chunk = messages[i : i + 100]
                response = await client.post(
                    EXPO_PUSH_URL,
                    json=chunk,
                    headers={
                        "Accept": "application/json",
                        "Content-Type": "application/json",
                    },
                )
                response.raise_for_status()
                payload = response.json()
                tickets = payload.get("data", [])

                for idx, ticket in enumerate(tickets):
                    if ticket.get("status") == "ok":
                        sent += 1
                    elif ticket.get("details", {}).get("error") == "DeviceNotRegistered":
                        bad_token = chunk[idx]["to"]
                        bad_dev = db.scalar(
                            select(DeviceToken).where(DeviceToken.expo_push_token == bad_token)
                        )
                        if bad_dev is not None:
                            bad_dev.is_active = False
                            deactivated += 1

        if deactivated > 0:
            db.commit()

        return {"sent": sent, "deactivated": deactivated}

    except Exception as exc:
        logger.warning("Expo push gönderimi sırasında hata: %s", exc)
        return {"sent": 0, "deactivated": 0}
    finally:
        db.close()