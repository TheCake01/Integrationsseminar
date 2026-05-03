from __future__ import annotations

import os
from typing import Any


def _resolve_min_margin_percent() -> float:
    raw = (os.getenv("MIN_MARGIN_PERCENT") or "20").strip()
    try:
        value = float(raw)
        if value < 0 or value >= 100:
            return 20.0
        return value
    except ValueError:
        return 20.0


MIN_MARGIN_PERCENT = _resolve_min_margin_percent()


def calculate_line_items(items: Any, products: list[dict[str, Any]]) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    if not isinstance(items, list) or len(items) == 0:
        return None, {"error": "At least one line item is required", "status": 400}

    calculated_items: list[dict[str, Any]] = []
    total_revenue = 0.0
    total_cost = 0.0

    for item in items:
        if not isinstance(item, dict):
            return None, {"error": "Each line item must be an object", "status": 400}

        product_id = item.get("productId")
        quantity = item.get("quantity")
        selling_price = item.get("sellingPrice")

        if not isinstance(product_id, str) or not product_id:
            return None, {"error": "Each line item must have a productId (string)", "status": 400}

        if not isinstance(quantity, int) or quantity < 1:
            return None, {"error": "Each line item must have a quantity (integer >= 1)", "status": 400}

        if not isinstance(selling_price, (int, float)) or float(selling_price) <= 0:
            return None, {"error": "Each line item must have a sellingPrice (number > 0)", "status": 400}

        product = next((p for p in products if p["id"] == product_id), None)
        if product is None:
            return None, {"error": f"Product not found: {product_id}", "status": 400}

        selling_price = float(selling_price)
        line_total = quantity * selling_price
        line_cost = quantity * float(product["purchasePrice"])
        margin_percent = ((selling_price - float(product["purchasePrice"])) / selling_price) * 100

        calculated_items.append(
            {
                "productId": product_id,
                "productName": product["name"],
                "quantity": quantity,
                "sellingPrice": selling_price,
                "lineTotal": line_total,
                "marginPercent": margin_percent,
            }
        )

        total_revenue += line_total
        total_cost += line_cost

    total_margin = ((total_revenue - total_cost) / total_revenue) * 100
    margin_warning = total_margin < MIN_MARGIN_PERCENT

    return (
        {
            "lineItems": calculated_items,
            "totalPrice": total_revenue,
            "totalMargin": total_margin,
            "marginWarning": margin_warning,
        },
        None,
    )
