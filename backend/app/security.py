from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any

import jwt
from fastapi import Header, HTTPException

from .db import get_connection


DEMO_USER_EMAIL = "demo-user@local"


def _is_auth_required() -> bool:
    return (os.getenv("AUTH_REQUIRED") or "false").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def ensure_demo_user() -> int:
    with get_connection() as conn:
        row = conn.execute("SELECT id FROM users WHERE email = ?", (DEMO_USER_EMAIL,)).fetchone()
        if row is not None:
            return int(row["id"])

        now = datetime.now(timezone.utc).isoformat()
        cursor = conn.execute(
            "INSERT INTO users (email, passwordHash, createdAt) VALUES (?, ?, ?)",
            (DEMO_USER_EMAIL, "demo-mode", now),
        )
        conn.commit()
        return int(cursor.lastrowid)


def decode_token(token: str) -> dict[str, Any]:
    secret = os.getenv("JWT_SECRET")
    if not secret:
        raise HTTPException(status_code=500, detail="JWT_SECRET not configured")

    try:
        payload = jwt.decode(token, secret, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired token") from exc

    return payload


def optional_user_id_from_auth_header(authorization: str | None) -> int | None:
    if not authorization or not authorization.startswith("Bearer "):
        return None

    token = authorization[7:]
    try:
        payload = decode_token(token)
    except HTTPException:
        return None

    sub = payload.get("sub")
    try:
        user_id = int(sub)
    except (TypeError, ValueError):
        return None

    if user_id <= 0:
        return None

    return user_id


def require_auth(authorization: str | None = Header(default=None)) -> int:
    if not authorization or not authorization.startswith("Bearer "):
        if _is_auth_required():
            raise HTTPException(status_code=401, detail="Unauthorized")
        return ensure_demo_user()

    token = authorization[7:]
    payload = decode_token(token)

    try:
        user_id = int(payload.get("sub"))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=401, detail="Invalid token payload") from exc

    if user_id <= 0:
        raise HTTPException(status_code=401, detail="Invalid token payload")

    with get_connection() as conn:
        row = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=401, detail="User does not exist")

    return user_id
