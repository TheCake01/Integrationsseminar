from __future__ import annotations

from typing import Any


def test_health_endpoint(client: Any) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_products_endpoint_returns_catalog(client: Any) -> None:
    response = client.get("/api/products")
    payload = response.json()

    assert response.status_code == 200
    assert "products" in payload
    assert len(payload["products"]) == 30


def test_quote_customer_validation_error(client: Any) -> None:
    response = client.post("/api/quote/customer", json={"companyName": "ACME"})

    assert response.status_code == 400
    payload = response.json()
    assert payload["error"] == "Missing required fields"
    assert "contactName" in payload["fields"]


def test_quote_calculate_success(client: Any) -> None:
    response = client.post(
        "/api/quote/calculate",
        json=[
            {"productId": "p001", "quantity": 1, "sellingPrice": 299},
            {"productId": "p003", "quantity": 1, "sellingPrice": 79},
        ],
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["totalPrice"] == 378.0
    assert len(payload["lineItems"]) == 2


def test_quote_generate_text_returns_sections_and_debug(client: Any, main_module: Any, monkeypatch: Any) -> None:
    def fake_retrieve_relevant_products(query: str, top_k: int = 3, min_similarity: float = 0.25) -> list[dict[str, Any]]:
        return [
            {
                "id": "p001",
                "name": "CRM Professional",
                "description": "CRM desc",
                "listPrice": 299,
                "similarityScore": 0.91,
            },
            {
                "id": "p020",
                "name": "Endpoint Security Suite",
                "description": "Endpoint desc",
                "listPrice": 499,
                "similarityScore": 0.72,
            },
        ]

    def fake_generate_sections_with_model(model: str, user_prompt: str, temperature: float, max_tokens: int) -> dict[str, str]:
        return {
            "coverLetter": "Sehr geehrte Damen und Herren, wir empfehlen CRM Professional fuer Ihre Situation.",
            "description": (
                "CRM Professional verbessert Lead-Management und Transparenz in der Pipeline. "
                "Die Loesung passt zu Ihrem Einzelhandel und beschleunigt die Angebotsarbeit nachhaltig."
            ),
            "outro": "Bitte kontaktieren Sie uns fuer den Projektstart.",
        }

    monkeypatch.setattr(main_module, "retrieve_relevant_products", fake_retrieve_relevant_products)
    monkeypatch.setattr(main_module, "generate_sections_with_model", fake_generate_sections_with_model)

    response = client.post(
        "/api/quote/generate-text",
        json={
            "mode": "hybrid",
            "customerData": {
                "companyName": "ACME GmbH",
                "contactName": "Max Mustermann",
                "industry": "Einzelhandel",
                "customerSituation": "Mehr Struktur im Vertrieb",
            },
            "lineItems": [{"productId": "p001", "quantity": 1, "sellingPrice": 299}],
            "calculationResult": {
                "lineItems": [
                    {
                        "productId": "p001",
                        "productName": "CRM Professional",
                        "quantity": 1,
                        "sellingPrice": 299,
                        "lineTotal": 299,
                        "marginPercent": 59.9,
                    }
                ],
                "totalPrice": 299,
                "totalMargin": 59.9,
                "marginWarning": False,
            },
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["coverLetter"]
    assert payload["description"]
    assert payload["outro"]
    assert "[Ihr Name]" in payload["outro"]

    debug = payload["debug"]
    assert debug["mode"] == "hybrid"
    assert debug["selectedPipeline"] in {"fine_tuned+rag", "rag", "fallback", "fine_tuned"}
    assert isinstance(debug["retrieval"]["results"], list)


def test_quote_generate_text_requires_ft_model_for_hybrid(client: Any, main_module: Any, monkeypatch: Any) -> None:
    monkeypatch.setenv("FINE_TUNED_MODEL_ID", "")

    response = client.post(
        "/api/quote/generate-text",
        json={
            "mode": "hybrid",
            "customerData": {
                "companyName": "ACME GmbH",
                "contactName": "Max Mustermann",
                "industry": "Einzelhandel",
                "customerSituation": "Mehr Struktur im Vertrieb",
            },
            "lineItems": [{"productId": "p001", "quantity": 1, "sellingPrice": 299}],
            "calculationResult": {
                "lineItems": [
                    {
                        "productId": "p001",
                        "productName": "CRM Professional",
                        "quantity": 1,
                        "sellingPrice": 299,
                        "lineTotal": 299,
                        "marginPercent": 59.9,
                    }
                ],
                "totalPrice": 299,
                "totalMargin": 59.9,
                "marginWarning": False,
            },
        },
    )

    assert response.status_code == 400
    assert "FINE_TUNED_MODEL_ID" in response.json()["error"]
