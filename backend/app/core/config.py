from functools import lru_cache
import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")


def _normalize_database_url(raw_url: str) -> str:
    """Ensure SQLAlchemy uses the installed psycopg (v3) driver."""
    if raw_url.startswith("postgres://"):
        return raw_url.replace("postgres://", "postgresql+psycopg://", 1)
    if raw_url.startswith("postgresql://"):
        return raw_url.replace("postgresql://", "postgresql+psycopg://", 1)
    return raw_url


class Settings:
    def __init__(self) -> None:
        raw_db_url = os.getenv(
            "DATABASE_URL",
            "postgresql+psycopg://postgres:postgres@localhost:5432/kamu_personeli",
        )
        self.database_url: str = _normalize_database_url(raw_db_url)
        self.app_env: str = os.getenv("APP_ENV", "development")
        self.ingest_api_key: str = os.getenv("INGEST_API_KEY", "").strip()
        self.http_timeout_seconds: float = float(os.getenv("HTTP_TIMEOUT_SECONDS", "20"))
        self.user_agent: str = os.getenv(
            "USER_AGENT",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )

        raw_origins = os.getenv("CORS_ORIGINS", "*").strip()
        if raw_origins == "*":
            self.cors_origins: list[str] = ["*"]
        else:
            self.cors_origins = [
                origin.strip() for origin in raw_origins.split(",") if origin.strip()
            ]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
