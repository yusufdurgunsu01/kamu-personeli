from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class SourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    base_url: str
    fetch_type: str
    interval_minutes: int
    is_active: bool
    last_checked_at: datetime | None = None
    last_status: str | None = None
    last_error: str | None = None
    announcement_count: int = 0


class AnnouncementOut(BaseModel):
    id: int
    source_slug: str
    source_name: str
    title: str
    institution: str | None = None
    category: str | None = None
    city: str | None = None
    summary: str | None = None
    url: str
    published_at: datetime | None = None
    deadline_at: datetime | None = None
    created_at: datetime


class AnnouncementListResponse(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[AnnouncementOut]


class DeviceRegisterIn(BaseModel):
    expo_push_token: str = Field(..., min_length=10, max_length=255)
    platform: str | None = Field(default=None, max_length=20)
    subscribed_sources: list[str] | None = None


class IngestAnnouncementIn(BaseModel):
    title: str = Field(..., min_length=5, max_length=500)
    url: str = Field(..., min_length=5, max_length=1000)
    institution: str | None = Field(default=None, max_length=255)
    category: str | None = Field(default=None, max_length=100)
    city: str | None = Field(default=None, max_length=100)
    summary: str | None = None
    external_id: str | None = Field(default=None, max_length=255)
    dedup_key: str | None = None
    published_at: datetime | None = None
    deadline_at: datetime | None = None
    raw_metadata: dict | None = None


class IngestBatchIn(BaseModel):
    items: list[IngestAnnouncementIn]