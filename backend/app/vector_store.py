from __future__ import annotations

import json
import math
import os
from datetime import datetime, timezone
from typing import Any

from openai import OpenAI

from .db import get_connection
from .products import PRODUCTS

EMBEDDING_MODEL = "text-embedding-3-large"
_client: OpenAI | None = None
_initialized = False


def _embedding_version() -> str:
    return (os.getenv("EMBEDDING_VERSION") or "v1").strip() or "v1"


def get_client() -> OpenAI:
    global _client
    if _client is None:
        _client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
    return _client


def get_embedding(text: str) -> list[float]:
    response = get_client().embeddings.create(model=EMBEDDING_MODEL, input=text)
    return list(response.data[0].embedding)


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if len(a) != len(b) or not a:
        return -1.0

    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))

    if norm_a == 0 or norm_b == 0:
        return -1.0

    return dot / (norm_a * norm_b)


def ensure_embeddings() -> None:
    global _initialized
    if _initialized:
        return

    # Build the product embedding cache on demand so retrieval can stay fast at runtime.
    with get_connection() as conn:
        version = _embedding_version()
        row = conn.execute(
            "SELECT COUNT(*) AS count FROM product_embeddings WHERE embeddingVersion = ?",
            (version,),
        ).fetchone()
        count = int(row["count"]) if row else 0

        if count < len(PRODUCTS):
            conn.execute("DELETE FROM product_embeddings")
            now = datetime.now(timezone.utc).isoformat()
            for product in PRODUCTS:
                text = f"{product['name']}: {product['description']}"
                embedding = get_embedding(text)
                conn.execute(
                    "INSERT INTO product_embeddings (productId, embedding, embeddingVersion, updatedAt) VALUES (?, ?, ?, ?)",
                    (product["id"], json.dumps(embedding), version, now),
                )
            conn.commit()

    _initialized = True


# Retrieve the most relevant products in ranked order and drop weak matches.
# If the threshold would return no result, fall back to the best top_k matches.
def retrieve_relevant_products(query: str, top_k: int = 3, min_similarity: float = 0.25) -> list[dict[str, Any]]:
    ensure_embeddings()
    query_embedding = get_embedding(query)

    with get_connection() as conn:
        rows = conn.execute("SELECT productId, embedding FROM product_embeddings").fetchall()

    scored: list[tuple[float, str]] = []
    for row in rows:
        product_id = row["productId"]
        embedding = json.loads(row["embedding"])
        score = _cosine_similarity(query_embedding, embedding)
        scored.append((score, product_id))

    scored.sort(key=lambda entry: entry[0], reverse=True)
    thresholded = [(score, product_id) for score, product_id in scored if score >= min_similarity]
    selected = thresholded[:top_k] if thresholded else scored[:top_k]

    product_by_id = {product["id"]: product for product in PRODUCTS}
    ranked_products: list[dict[str, Any]] = []
    for score, product_id in selected:
        product = product_by_id.get(product_id)
        if product is None:
            continue
        ranked_products.append({**product, "similarityScore": round(score, 4)})

    return ranked_products
