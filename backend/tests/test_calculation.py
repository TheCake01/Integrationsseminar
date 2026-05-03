from __future__ import annotations

from app.calculation import calculate_line_items
from app.products import PRODUCTS


def test_calculate_line_items_success() -> None:
    items = [
        {"productId": "p001", "quantity": 2, "sellingPrice": 299.0},
        {"productId": "p003", "quantity": 1, "sellingPrice": 79.0},
    ]

    result, error = calculate_line_items(items, PRODUCTS)

    assert error is None
    assert result is not None
    assert len(result["lineItems"]) == 2
    assert result["totalPrice"] == 677.0
    assert result["totalMargin"] > 0


def test_calculate_line_items_rejects_invalid_quantity() -> None:
    items = [{"productId": "p001", "quantity": 0, "sellingPrice": 299.0}]

    result, error = calculate_line_items(items, PRODUCTS)

    assert result is None
    assert error is not None
    assert error["status"] == 400
    assert "quantity" in error["error"]
