from __future__ import annotations

from typing import Any


def _register_and_login(client: Any, email: str, password: str) -> str:
    register_res = client.post("/api/auth/register", json={"email": email, "password": password})
    assert register_res.status_code == 200

    login_res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert login_res.status_code == 200
    token = login_res.json()["token"]
    assert token
    return token


def test_auth_register_login_and_duplicate_rejected(client: Any) -> None:
    email = "alice@example.com"
    password = "Secret123!"

    first_register = client.post("/api/auth/register", json={"email": email, "password": password})
    assert first_register.status_code == 200
    assert first_register.json()["email"] == email

    duplicate_register = client.post("/api/auth/register", json={"email": email, "password": password})
    assert duplicate_register.status_code == 409
    assert "E-Mail bereits vergeben" in duplicate_register.json()["error"]

    login = client.post("/api/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200
    payload = login.json()
    assert payload["token"]
    assert payload["user"]["email"] == email


def test_auth_reset_password_flow_updates_login_password(client: Any) -> None:
    email = "reset-flow@example.com"
    old_password = "OldSecret123!"
    new_password = "NewSecret123!"

    _register_and_login(client, email, old_password)

    reset_req = client.post("/api/auth/reset-password", json={"email": email})
    assert reset_req.status_code == 200
    token = reset_req.json()["token"]
    assert token

    reset_confirm = client.post(f"/api/auth/reset-password/{token}", json={"password": new_password})
    assert reset_confirm.status_code == 200

    old_login = client.post("/api/auth/login", json={"email": email, "password": old_password})
    assert old_login.status_code == 401

    new_login = client.post("/api/auth/login", json={"email": email, "password": new_password})
    assert new_login.status_code == 200


def test_auth_reset_password_unknown_email_returns_neutral_response(client: Any) -> None:
    response = client.post("/api/auth/reset-password", json={"email": "unknown@example.com"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["token"] is None


def test_quote_export_pdf_requires_valid_customer_data(client: Any) -> None:
    response = client.post(
        "/api/quote/export-pdf",
        json={
            "customerData": {"companyName": "ACME"},
            "calculationResult": {"lineItems": []},
            "generatedText": "Hallo",
        },
    )

    assert response.status_code == 400
    assert "customerData" in response.json()["error"]


def test_quote_export_pdf_returns_pdf_bytes(client: Any) -> None:
    response = client.post(
        "/api/quote/export-pdf",
        json={
            "customerData": {
                "companyName": "ACME GmbH",
                "contactName": "Max Mustermann",
                "industry": "Einzelhandel",
                "customerSituation": "Mehr Struktur im Vertrieb",
            },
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
            "generatedText": "Sehr geehrte Damen und Herren\n\nBeschreibung\n\nMit freundlichen Gruessen",
        },
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers.get("content-disposition", "").startswith("attachment;")
    assert response.content.startswith(b"%PDF")


def test_quote_export_pdf_uses_stored_quote_generated_text_when_missing(client: Any, main_module: Any, monkeypatch: Any) -> None:
    quote_create = client.post(
        "/api/quotes",
        json={
            "title": "Testangebot",
            "status": "draft",
            "customerData": {
                "companyName": "Stored Text GmbH",
                "contactName": "Eva Export",
                "industry": "Dienstleistung",
                "customerSituation": "Braucht PDF-Export",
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
            "generatedText": "Sehr geehrte Damen und Herren\n\nAus gespeicherten Daten\n\nMit freundlichen Gruessen",
        },
    )
    assert quote_create.status_code == 201
    quote_id = quote_create.json()["id"]
    user_id = quote_create.json()["userId"]

    monkeypatch.setattr(main_module, "optional_user_id_from_auth_header", lambda _: user_id)

    pdf_res = client.post(
        "/api/quote/export-pdf",
        json={
            "quoteId": quote_id,
            "customerData": {
                "companyName": "Stored Text GmbH",
                "contactName": "Eva Export",
                "industry": "Dienstleistung",
                "customerSituation": "Braucht PDF-Export",
            },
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
            "generatedText": "",
        },
    )

    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF")


def test_build_pdf_keeps_single_text_block_as_cover_letter(main_module: Any, monkeypatch: Any) -> None:
    calls: list[dict[str, float | str]] = []

    def fake_draw_wrapped_text(
        pdf: Any,
        text: str,
        x: float,
        y: float,
        width: float,
        font_name: str = "Helvetica",
        font_size: int = 10,
        line_gap: int = 4,
    ) -> float:
        calls.append({"text": text, "y": y})
        return y - 12

    monkeypatch.setattr(main_module, "draw_wrapped_text", fake_draw_wrapped_text)

    pdf_bytes = main_module.build_pdf(
        {
            "customerData": {
                "companyName": "ACME GmbH",
                "contactName": "Max Mustermann",
                "industry": "Einzelhandel",
                "customerSituation": "Mehr Struktur im Vertrieb",
            },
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
            "generatedText": "Sehr geehrte Damen und Herren, vielen Dank fuer Ihr Interesse.",
            "coverLetter": "",
            "description": "",
            "outro": "",
        }
    )

    assert pdf_bytes.startswith(b"%PDF")
    assert len(calls) == 1
    assert calls[0]["text"] == "Sehr geehrte Damen und Herren, vielen Dank fuer Ihr Interesse."
    assert float(calls[0]["y"]) > 600
