from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[2]
load_dotenv(ROOT_DIR / ".env")


def resolve_db_path() -> Path:
    default_path = Path(__file__).resolve().parents[1] / "data" / "app.db"
    configured_path = (os.getenv("DB_PATH") or "").strip()

    if not configured_path:
        return default_path

    configured = Path(configured_path)
    if not configured.is_absolute():
        return default_path

    if "/absolute/path/to" in configured_path:
        return default_path

    return configured


def get_allowed_origins() -> list[str]:
    origins = os.getenv("CORS_ORIGINS", "http://localhost:3000")
    return [origin.strip() for origin in origins.split(",") if origin.strip()]
