from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from .db import get_connection


ALLOWED_STATUSES = {"draft", "completed", "sent"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# Convert a database row into the API shape used by the quote endpoints.
def _parse_row(row: Any) -> dict[str, Any]:
    return {
        "id": row["id"],
        "userId": row["userId"],
        "title": row["title"],
        "status": row["status"],
        "customerData": json.loads(row["customerData"]) if row["customerData"] else None,
        "lineItems": json.loads(row["lineItems"]) if row["lineItems"] else None,
        "calculationResult": json.loads(row["calculationResult"]) if row["calculationResult"] else None,
        "coverLetter": row["coverLetter"] if "coverLetter" in row.keys() else None,
        "description": row["description"] if "description" in row.keys() else None,
        "outro": row["outro"] if "outro" in row.keys() else None,
        "generatedText": row["generatedText"],
        "createdAt": row["createdAt"],
        "updatedAt": row["updatedAt"],
    }


# Insert a quote and return the freshly stored row.
def create_quote(input_data: dict[str, Any]) -> dict[str, Any]:
    now = _now_iso()
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO quotes (userId, title, status, customerData, lineItems, calculationResult, coverLetter, description, outro, generatedText, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                input_data["userId"],
                input_data["title"],
                input_data.get("status", "draft"),
                json.dumps(input_data["customerData"]) if input_data.get("customerData") is not None else None,
                json.dumps(input_data["lineItems"]) if input_data.get("lineItems") is not None else None,
                json.dumps(input_data["calculationResult"]) if input_data.get("calculationResult") is not None else None,
                input_data.get("coverLetter"),
                input_data.get("description"),
                input_data.get("outro"),
                input_data.get("generatedText"),
                now,
                now,
            ),
        )
        conn.commit()
        quote_id = cursor.lastrowid

    return get_quote_by_id(quote_id, input_data["userId"])


# Read a quote by ID while enforcing ownership at the repository layer.
def get_quote_by_id(quote_id: int, user_id: int) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM quotes WHERE id = ?", (quote_id,)).fetchone()
        if row is None or row["userId"] != user_id:
            return None
        return _parse_row(row)


# Return the most recently updated quotes for a user.
def get_quotes_by_user_id(user_id: int) -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM quotes WHERE userId = ? ORDER BY updatedAt DESC", (user_id,)
        ).fetchall()
        return [_parse_row(row) for row in rows]


# Update a draft quote only when it still belongs to the current user and is editable.
def update_quote(quote_id: int, user_id: int, input_data: dict[str, Any]) -> dict[str, Any] | None:
    existing = get_quote_by_id(quote_id, user_id)
    if existing is None:
        return None

    if existing["status"] != "draft":
        return None

    fields: list[str] = []
    values: list[Any] = []

    if "title" in input_data:
        fields.append("title = ?")
        values.append(input_data["title"])

    if "status" in input_data and input_data["status"] in ALLOWED_STATUSES:
        fields.append("status = ?")
        values.append(input_data["status"])

    if "customerData" in input_data:
        fields.append("customerData = ?")
        values.append(json.dumps(input_data["customerData"]) if input_data["customerData"] is not None else None)

    if "lineItems" in input_data:
        fields.append("lineItems = ?")
        values.append(json.dumps(input_data["lineItems"]) if input_data["lineItems"] is not None else None)

    if "calculationResult" in input_data:
        fields.append("calculationResult = ?")
        values.append(
            json.dumps(input_data["calculationResult"]) if input_data["calculationResult"] is not None else None
        )

    if "coverLetter" in input_data:
        fields.append("coverLetter = ?")
        values.append(input_data["coverLetter"])

    if "description" in input_data:
        fields.append("description = ?")
        values.append(input_data["description"])

    if "outro" in input_data:
        fields.append("outro = ?")
        values.append(input_data["outro"])

    if "generatedText" in input_data:
        fields.append("generatedText = ?")
        values.append(input_data["generatedText"])

    fields.append("updatedAt = ?")
    values.append(_now_iso())
    values.append(quote_id)

    with get_connection() as conn:
        conn.execute(f"UPDATE quotes SET {', '.join(fields)} WHERE id = ?", tuple(values))
        conn.commit()

    return get_quote_by_id(quote_id, user_id)


# Delete a quote after confirming the current user owns it.
def delete_quote(quote_id: int, user_id: int) -> bool:
    existing = get_quote_by_id(quote_id, user_id)
    if existing is None:
        return False

    with get_connection() as conn:
        conn.execute("DELETE FROM quotes WHERE id = ?", (quote_id,))
        conn.commit()

    return True
