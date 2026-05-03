from __future__ import annotations

import os
import re
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any
from uuid import uuid4

import jwt
from fastapi import Body, Depends, FastAPI, Header, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from openai import OpenAI
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

from .calculation import calculate_line_items
from .config import get_allowed_origins
from .db import get_connection, init_db
from .generated_text import combine_generated_text, split_generated_text
from .password_utils import hash_password, verify_password
from .products import PRODUCTS
from .quote_repository import create_quote, delete_quote, get_quote_by_id, get_quotes_by_user_id, update_quote
from .security import optional_user_id_from_auth_header, require_auth
from .vector_store import retrieve_relevant_products

app = FastAPI(title="Angebotsautomatisierung FastAPI")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_openai_client: OpenAI | None = None

PLACEHOLDER_SIGNATURE = {
    "name": "[Ihr Name]",
    "role": "[Ihre Position]",
    "email": "[Ihre E-Mail]",
    "phone": "[Ihre Telefonnummer]",
}


def get_openai_client() -> OpenAI:
    global _openai_client
    if _openai_client is None:
        _openai_client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
    return _openai_client


def get_generation_model() -> str:
    return (os.getenv("GENERATION_MODEL") or "gpt-4.1-mini").strip() or "gpt-4.1-mini"


def get_generation_fallback_model() -> str:
    fallback = (os.getenv("GENERATION_FALLBACK_MODEL") or "gpt-4.1").strip()
    if not fallback:
        return "gpt-4.1"
    return fallback


# Read primary generation temperature from env with sane defaults and bounds.
def get_primary_temperature() -> float:
    raw = (os.getenv("GENERATION_PRIMARY_TEMPERATURE") or "0.3").strip()
    try:
        value = float(raw)
    except ValueError:
        return 0.3
    return max(0.0, min(1.2, value))


# Read fallback generation temperature from env with sane defaults and bounds.
def get_fallback_temperature() -> float:
    raw = (os.getenv("GENERATION_FALLBACK_TEMPERATURE") or "0.4").strip()
    try:
        value = float(raw)
    except ValueError:
        return 0.4
    return max(0.0, min(1.2, value))


# Read max completion tokens from env to cap length/cost during inference.
def get_generation_max_tokens() -> int:
    raw = (os.getenv("GENERATION_MAX_TOKENS") or "800").strip()
    try:
        value = int(raw)
    except ValueError:
        return 800
    return max(200, min(2000, value))


# Parse optional request-level temperature override.
def parse_request_temperature(raw: Any) -> float | None:
    if raw is None:
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return max(0.0, min(1.2, value))


# Parse optional request-level max token override.
def parse_request_max_tokens(raw: Any) -> int | None:
    if raw is None:
        return None
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return max(200, min(2000, value))


# Resolve generation mode from request/env with a safe default.
def get_generation_mode(request_mode: str | None = None) -> str:
    mode = (request_mode or os.getenv("GENERATION_MODE") or "hybrid").strip().lower()
    if mode not in {"auto", "hybrid", "fine_tuned", "rag"}:
        return "hybrid"
    return mode


# Provide strict JSON schema so the model returns parseable section output.
def get_offer_response_format() -> dict[str, Any]:
    return {
        "type": "json_schema",
        "json_schema": {
            "name": "offer_sections",
            "strict": True,
            "schema": {
                "type": "object",
                "properties": {
                    "anschreiben": {"type": "string"},
                    "beschreibung": {"type": "string"},
                    "abschluss": {"type": "string"},
                },
                "required": ["anschreiben", "beschreibung", "abschluss"],
                "additionalProperties": False,
            },
        },
    }


# Keep chat prompt construction in one place for consistent model behavior.
def build_generation_messages(user_prompt: str) -> list[dict[str, str]]:
    return [
        {
            "role": "system",
            "content": "Du bist ein erfahrener Vertriebsmitarbeiter und erstellst professionelle Angebotstexte auf Deutsch.",
        },
        {"role": "user", "content": user_prompt},
    ]


# Normalize model output into the internal section format.
def normalize_generated_sections(text: str) -> dict[str, str]:
    sections = split_generated_text(text)
    return {
        "coverLetter": (sections.get("coverLetter") or "").strip(),
        "description": (sections.get("description") or "").strip(),
        "outro": (sections.get("outro") or "").strip(),
    }


# Enforce minimal quality so auto-routing can retry with fallback models.
def passes_quality_gate(sections: dict[str, str], required_product_names: list[str]) -> bool:
    cover_letter = sections.get("coverLetter", "")
    description = sections.get("description", "")
    outro = sections.get("outro", "")
    if not cover_letter or not description or not outro:
        return False

    total_len = len(cover_letter) + len(description) + len(outro)
    if total_len < 320:
        return False

    text = f"{cover_letter}\n{description}\n{outro}".lower()
    required_mentions = [name for name in required_product_names if name and name.lower() in text]
    minimum_mentions = 1 if len(required_product_names) <= 2 else 2
    return len(required_mentions) >= minimum_mentions


# Call one model and parse sections; retry once without schema if unsupported.
def generate_sections_with_model(model: str, user_prompt: str, temperature: float, max_tokens: int) -> dict[str, str]:
    client = get_openai_client()
    messages = build_generation_messages(user_prompt)

    try:
        completion = client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            response_format=get_offer_response_format(),
        )
    except Exception:
        completion = client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
        )

    generated_text = completion.choices[0].message.content or ""
    if not generated_text:
        raise ValueError(f"Empty response from model {model}")

    return normalize_generated_sections(generated_text)


# Put quoted products first, then add retrieved context ordered by similarity.
def build_product_context(line_item_names: list[str], relevant_products: list[dict[str, Any]], extra_limit: int = 3) -> str:
    product_by_name = {product["name"].strip().lower(): product for product in PRODUCTS}
    context_products: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for product_name in line_item_names:
        product = product_by_name.get(product_name.strip().lower())
        if not product:
            continue
        product_id = str(product.get("id"))
        if product_id in seen_ids:
            continue
        seen_ids.add(product_id)
        context_products.append({**product, "source": "angebot"})

    extras_added = 0
    for product in relevant_products:
        product_id = str(product.get("id") or "")
        if not product_id or product_id in seen_ids:
            continue
        seen_ids.add(product_id)
        context_products.append({**product, "source": "retrieval"})
        extras_added += 1
        if extras_added >= extra_limit:
            break

    lines: list[str] = []
    for product in context_products:
        score = product.get("similarityScore")
        score_text = f", Similarity: {float(score):.2f}" if isinstance(score, (int, float)) else ""
        lines.append(
            f"- {product['name']}: {product['description']} (Listenpreis: {product['listPrice']} EUR, Quelle: {product['source']}{score_text})"
        )

    return "\n".join(lines)


# Build a compact debug payload so frontend/dev tools can inspect inference decisions.
def build_inference_debug_metadata(
    mode: str,
    candidate_models: list[str],
    candidate_pipelines: list[str],
    selected_model: str | None,
    selected_pipeline: str,
    quality_gate_passed: bool,
    quality_fail_reasons: list[str],
    retrieval_query: str,
    retrieval_top_k: int,
    relevant_products: list[dict[str, Any]],
    generation_errors: list[str],
    primary_temperature: float,
    fallback_temperature: float,
    max_tokens: int,
) -> dict[str, Any]:
    retrieval_items: list[dict[str, Any]] = []
    for product in relevant_products:
        retrieval_items.append(
            {
                "id": product.get("id"),
                "name": product.get("name"),
                "similarityScore": product.get("similarityScore"),
            }
        )

    return {
        "mode": mode,
        "candidateModels": candidate_models,
        "candidatePipelines": candidate_pipelines,
        "selectedModel": selected_model,
        "selectedPipeline": selected_pipeline,
        "sampling": {
            "primaryTemperature": primary_temperature,
            "fallbackTemperature": fallback_temperature,
            "maxTokens": max_tokens,
        },
        "qualityGatePassed": quality_gate_passed,
        "qualityFailReasons": quality_fail_reasons,
        "retrieval": {
            "query": retrieval_query,
            "topK": retrieval_top_k,
            "results": retrieval_items,
        },
        "generationErrors": generation_errors,
    }


# Map model attempt order to human-readable pipeline labels for debugging.
def build_candidate_pipelines(mode: str, candidate_models: list[str], generation_model: str, fallback_model: str) -> list[str]:
    pipelines: list[str] = []
    for index, model in enumerate(candidate_models):
        if mode == "hybrid" and index == 0:
            pipelines.append("fine_tuned+rag")
            continue

        if model == fallback_model:
            pipelines.append("fallback")
        elif model == generation_model:
            pipelines.append("rag")
        else:
            pipelines.append("fine_tuned")

    return pipelines


def error_response(status_code: int, message: str, fields: list[str] | None = None) -> JSONResponse:
    payload: dict[str, Any] = {"error": message}
    if fields is not None:
        payload["fields"] = fields
    return JSONResponse(status_code=status_code, content=payload)


def with_generated_sections(quote: dict[str, Any]) -> dict[str, Any]:
    stored_cover_letter = quote.get("coverLetter")
    stored_description = quote.get("description")
    stored_outro = quote.get("outro")

    if any(isinstance(part, str) and part.strip() for part in [stored_cover_letter, stored_description, stored_outro]):
        return {
            **quote,
            "coverLetter": (stored_cover_letter or "").strip() if isinstance(stored_cover_letter, str) else "",
            "description": (stored_description or "").strip() if isinstance(stored_description, str) else "",
            "outro": (stored_outro or "").strip() if isinstance(stored_outro, str) else "",
        }

    sections = split_generated_text(quote.get("generatedText") or "")
    return {
        **quote,
        "coverLetter": sections["coverLetter"],
        "description": sections["description"],
        "outro": sections["outro"],
    }


def get_user_signature(user_id: int | None) -> dict[str, str]:
    if not user_id:
        return PLACEHOLDER_SIGNATURE.copy()

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT signatureName, signatureRole, signatureEmail, signaturePhone
            FROM users
            WHERE id = ?
            """,
            (user_id,),
        ).fetchone()

    if row is None:
        return PLACEHOLDER_SIGNATURE.copy()

    return {
        "name": (row["signatureName"] or "").strip() or PLACEHOLDER_SIGNATURE["name"],
        "role": (row["signatureRole"] or "").strip() or PLACEHOLDER_SIGNATURE["role"],
        "email": (row["signatureEmail"] or "").strip() or PLACEHOLDER_SIGNATURE["email"],
        "phone": (row["signaturePhone"] or "").strip() or PLACEHOLDER_SIGNATURE["phone"],
    }


def get_signature_block(signature: dict[str, str]) -> str:
    return "\n".join([signature["name"], signature["role"], signature["email"], signature["phone"]])


def ensure_outro_with_signature(outro: str, signature: dict[str, str]) -> str:
    trimmed_outro = outro.strip()
    lines = trimmed_outro.split("\n") if trimmed_outro else []
    signature_start_index = -1

    for index, line in enumerate(lines):
        stripped = line.strip()
        is_signature_marker = (
            bool(re.search(r"@", stripped))
            or bool(re.search(r"\+?\d[\d\s\-()/]{5,}", stripped))
            or bool(re.search(r"\[Ihr Name\]", stripped, re.I))
            or bool(re.search(r"\[Ihre E-Mail\]", stripped, re.I))
            or bool(re.search(r"\[Ihre Telefonnummer\]", stripped, re.I))
        )
        if is_signature_marker:
            signature_start_index = max(0, index - 2)
            break

    if signature_start_index == -1:
        normalized_outro = trimmed_outro
    else:
        normalized_outro = "\n".join(lines[:signature_start_index]).strip()

    return "\n\n".join(part for part in [normalized_outro, get_signature_block(signature)] if part)


def format_currency(value: float) -> str:
    raw = f"{value:,.2f}"
    return f"{raw.replace(',', 'X').replace('.', ',').replace('X', '.')} EUR"


def strip_section_labels(text: str) -> str:
    return re.sub(
        r"(^|\n)\s*(Anschreiben|Cover\s*Letter|Beschreibung|Abschluss|Ende|Outro)\s*:\s*",
        r"\1",
        text,
        flags=re.I,
    ).strip()


def draw_wrapped_text(pdf: canvas.Canvas, text: str, x: float, y: float, width: float, font_name: str = "Helvetica", font_size: int = 10, line_gap: int = 4) -> float:
    pdf.setFont(font_name, font_size)
    lines = simpleSplit(text, font_name, font_size, width)
    current_y = y

    for line in lines:
        if current_y < 60:
            pdf.showPage()
            pdf.setFont(font_name, font_size)
            current_y = A4[1] - 50
        pdf.drawString(x, current_y, line)
        current_y -= font_size + line_gap

    return current_y


def build_pdf(body: dict[str, Any]) -> bytes:
    customer_data = body["customerData"]
    calculation_result = body["calculationResult"]
    generated_text = body.get("generatedText") or ""

    parsed_text = split_generated_text(generated_text)
    has_explicit_sections = bool((body.get("coverLetter") or "").strip() or (body.get("description") or "").strip() or (body.get("outro") or "").strip())

    cover_letter = ((body.get("coverLetter") or "").strip() or parsed_text["coverLetter"]).strip()
    description = ((body.get("description") or "").strip() or parsed_text["description"]).strip()
    outro = ((body.get("outro") or "").strip() or parsed_text["outro"]).strip()

    cover_letter = strip_section_labels(cover_letter)
    description = strip_section_labels(description)
    outro = strip_section_labels(outro)

    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    y = height - 50

    today = datetime.now().strftime("%d.%m.%Y")

    pdf.setFont("Helvetica-Bold", 20)
    pdf.drawCentredString(width / 2, y, "Angebot")
    y -= 24

    pdf.setFont("Helvetica", 10)
    pdf.drawRightString(width - 50, y, f"Datum: {today}")
    y -= 28

    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawString(50, y, "Kundendaten")
    y -= 6
    pdf.line(50, y, width - 50, y)
    y -= 18

    pdf.setFont("Helvetica", 10)
    customer_lines = [
        f"Firma: {customer_data['companyName']}",
        f"Ansprechpartner: {customer_data['contactName']}",
        f"Branche: {customer_data['industry']}",
        f"Kundensituation: {customer_data['customerSituation']}",
    ]
    for line in customer_lines:
        pdf.drawString(50, y, line)
        y -= 14

    y -= 12

    if cover_letter:
        y = draw_wrapped_text(pdf, cover_letter, 50, y, width - 100)
        y -= 14

    if y < 180:
        pdf.showPage()
        y = height - 50

    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawString(50, y, "Positionen")
    y -= 6
    pdf.line(50, y, width - 50, y)
    y -= 16

    col_product = 50
    col_qty = 300
    col_price = 365
    col_total = 455

    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(col_product, y, "Produkt")
    pdf.drawString(col_qty, y, "Menge")
    pdf.drawString(col_price, y, "VK-Preis")
    pdf.drawString(col_total, y, "Gesamt")
    y -= 8
    pdf.line(50, y, width - 50, y)
    y -= 12

    pdf.setFont("Helvetica", 9)
    for item in calculation_result["lineItems"]:
        if y < 70:
            pdf.showPage()
            y = height - 50
            pdf.setFont("Helvetica", 9)
        pdf.drawString(col_product, y, str(item["productName"])[:42])
        pdf.drawString(col_qty, y, str(item["quantity"]))
        pdf.drawString(col_price, y, format_currency(float(item["sellingPrice"])))
        pdf.drawString(col_total, y, format_currency(float(item["lineTotal"])))
        y -= 14

    y -= 4
    pdf.line(50, y, width - 50, y)
    y -= 16

    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawString(col_price, y, "Gesamtpreis:")
    pdf.drawString(col_total, y, format_currency(float(calculation_result["totalPrice"])))
    y -= 24

    if description:
        y = draw_wrapped_text(pdf, description, 50, y, width - 100)
        y -= 10

    if outro:
        draw_wrapped_text(pdf, outro, 50, y, width - 100)

    pdf.save()
    return buffer.getvalue()


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/products")
def get_products() -> dict[str, Any]:
    return {"products": PRODUCTS}


@app.post("/api/quote/calculate")
def quote_calculate(body: Any = Body(...)) -> Any:
    result, error = calculate_line_items(body, PRODUCTS)
    if error:
        return error_response(error["status"], error["error"])
    return result


@app.post("/api/quote/customer")
def quote_customer(body: Any = Body(...)) -> dict[str, Any]:
    if not isinstance(body, dict):
        return JSONResponse(status_code=400, content={"error": "Body must be a JSON object"})

    company_name = body.get("companyName")
    contact_name = body.get("contactName")
    industry = body.get("industry")
    customer_situation = body.get("customerSituation")

    missing: list[str] = []
    if not company_name:
        missing.append("companyName")
    if not contact_name:
        missing.append("contactName")
    if not industry:
        missing.append("industry")
    if not customer_situation:
        missing.append("customerSituation")

    if missing:
        return error_response(400, "Missing required fields", missing)

    customer_data = {
        "companyName": str(company_name),
        "contactName": str(contact_name),
        "industry": str(industry),
        "customerSituation": str(customer_situation),
    }
    return {"success": True, "customerData": customer_data}


@app.post("/api/quote/generate-text")
# Generate offer sections with retrieval context and mode-aware model routing.
def quote_generate_text(body: dict[str, Any] = Body(...), authorization: str | None = Header(default=None)) -> dict[str, Any]:
    customer_data = body.get("customerData")
    line_items = body.get("lineItems")
    calculation_result = body.get("calculationResult")

    if not customer_data or not line_items or not calculation_result:
        return JSONResponse(
            status_code=400,
            content={"error": "Missing required fields: customerData, lineItems, calculationResult"},
        )

    user_id = optional_user_id_from_auth_header(authorization)
    user_signature = get_user_signature(user_id)
    generation_mode = get_generation_mode(body.get("mode"))
    primary_temperature = parse_request_temperature(body.get("temperature"))
    fallback_temperature = parse_request_temperature(body.get("fallbackTemperature"))
    max_tokens = parse_request_max_tokens(body.get("maxTokens"))

    if primary_temperature is None:
        primary_temperature = get_primary_temperature()
    if fallback_temperature is None:
        fallback_temperature = get_fallback_temperature()
    if max_tokens is None:
        max_tokens = get_generation_max_tokens()

    fine_tuned_model_id = (os.getenv("FINE_TUNED_MODEL_ID") or "").strip()
    generation_model = get_generation_model()
    fallback_model = get_generation_fallback_model()

    if generation_mode in {"fine_tuned", "hybrid"} and not fine_tuned_model_id:
        return JSONResponse(status_code=400, content={"error": "FINE_TUNED_MODEL_ID is required for mode=fine_tuned or mode=hybrid"})

    try:
        line_items_text = "\n".join(
            [
                f"  - {item['productName']}: {item['quantity']} Stueck x {float(item['sellingPrice']):.2f} EUR = {float(item['lineTotal']):.2f} EUR (Marge: {float(item['marginPercent']):.1f}%)"
                for item in calculation_result["lineItems"]
            ]
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid calculationResult format: {exc}") from exc

    margin_note = (
        f"HINWEIS: Gesamtmarge von {float(calculation_result['totalMargin']):.1f}% liegt unter dem Schwellwert."
        if calculation_result.get("marginWarning")
        else f"Gesamtmarge: {float(calculation_result['totalMargin']):.1f}%"
    )

    retrieval_query = ""
    retrieval_top_k = 0

    # Retrieval is always executed so all generation modes use consistent product context.
    try:
        line_item_product_names = [str(item["productName"]).strip() for item in calculation_result["lineItems"]]
        product_names = ", ".join(line_item_product_names)
        retrieval_query = f"{customer_data['industry']} {customer_data['customerSituation']} {product_names}"
        retrieval_top_k = min(6, max(3, len(line_item_product_names) + 2))
        relevant_products = retrieve_relevant_products(retrieval_query, top_k=retrieval_top_k, min_similarity=0.28)
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Vector store retrieval failed: {exc}"})

    product_contexts = build_product_context(line_item_product_names, relevant_products)

    user_prompt = f"""Kundendaten:
- Firma: {customer_data['companyName']}
- Ansprechpartner: {customer_data['contactName']}
- Branche: {customer_data['industry']}
- Kundensituation: {customer_data['customerSituation']}

Angebotspositionen:
{line_items_text}

Gesamtpreis: {float(calculation_result['totalPrice']):.2f} EUR
{margin_note}

Relevante Produktinformationen aus unserem Katalog (RAG-Kontext):
{product_contexts}

Erstelle die Antwort als JSON mit genau diesen Feldern:
{{
  \"anschreiben\": \"...\",
  \"beschreibung\": \"...\",
  \"abschluss\": \"...\"
}}

Regeln:
- anschreiben: persoenliches Anschreiben ohne Ueberschrift und ohne Verabschiedung/Signatur
- beschreibung: fachliche Loesungsbeschreibung mit Fliesstext (ohne Ueberschrift im Feld)
- abschluss: kurze Verabschiedung/Schlussteil des Briefs (ohne Ueberschrift und ohne Signaturdaten)
- Nutze den Produktkontext aus dem Katalog explizit fuer Leistungsumfang und Nutzenargumentation.
- Achte strikt auf korrekte deutsche Grammatik, Rechtschreibung und Zeichensetzung.
- Nur gueltiges JSON, keine Markdown-Codebloecke."""

    if generation_mode == "hybrid":
        primary_model = fine_tuned_model_id or generation_model
    elif generation_mode == "fine_tuned":
        primary_model = fine_tuned_model_id
    elif generation_mode == "rag":
        primary_model = generation_model
    else:
        primary_model = fine_tuned_model_id or generation_model

    candidate_models: list[str] = []
    for model in [primary_model, generation_model, fallback_model]:
        if model and model not in candidate_models:
            candidate_models.append(model)

    candidate_pipelines = build_candidate_pipelines(generation_mode, candidate_models, generation_model, fallback_model)

    best_sections: dict[str, str] | None = None
    selected_model: str | None = None
    selected_pipeline = "unknown"
    quality_gate_passed = False
    quality_fail_reasons: list[str] = []
    generation_errors: list[str] = []

    # Evaluate generated sections and return concise reasons for failed quality checks.
    def evaluate_quality(sections: dict[str, str], required_product_names: list[str]) -> tuple[bool, list[str]]:
        reasons: list[str] = []
        cover_letter = sections.get("coverLetter", "").strip()
        description = sections.get("description", "").strip()
        outro = sections.get("outro", "").strip()

        if not cover_letter:
            reasons.append("missing_coverLetter")
        if not description:
            reasons.append("missing_description")
        if not outro:
            reasons.append("missing_outro")

        total_len = len(cover_letter) + len(description) + len(outro)
        if total_len < 320:
            reasons.append("too_short")

        full_text = f"{cover_letter}\n{description}\n{outro}".lower()
        mentions = [name for name in required_product_names if name and name.lower() in full_text]
        minimum_mentions = 1 if len(required_product_names) <= 2 else 2
        if len(mentions) < minimum_mentions:
            reasons.append("insufficient_product_mentions")

        return len(reasons) == 0, reasons

    for index, model in enumerate(candidate_models):
        temperature = primary_temperature if index == 0 else fallback_temperature
        try:
            sections = generate_sections_with_model(model, user_prompt, temperature, max_tokens)
        except Exception as exc:
            generation_errors.append(f"{model}: {exc}")
            continue

        quality_ok = passes_quality_gate(sections, line_item_product_names)
        quality_ok_details, reasons = evaluate_quality(sections, line_item_product_names)
        if quality_ok != quality_ok_details:
            quality_ok = quality_ok_details

        if best_sections is None:
            best_sections = sections
            selected_model = model
            selected_pipeline = candidate_pipelines[index] if index < len(candidate_pipelines) else "unknown"
            quality_fail_reasons = reasons
        if quality_ok:
            best_sections = sections
            selected_model = model
            selected_pipeline = candidate_pipelines[index] if index < len(candidate_pipelines) else "unknown"
            quality_gate_passed = True
            quality_fail_reasons = []
            break

        selected_model = model
        selected_pipeline = candidate_pipelines[index] if index < len(candidate_pipelines) else "unknown"
        quality_fail_reasons = reasons

        # In explicit modes, keep trying fallback model only once if quality is weak.
        if generation_mode in {"rag", "fine_tuned"} and index >= 1:
            break

    if best_sections is None:
        return JSONResponse(
            status_code=500,
            content={"error": f"Textgenerierung fehlgeschlagen ({'; '.join(generation_errors)})"},
        )

    sections = best_sections
    outro_with_signature = ensure_outro_with_signature(sections["outro"], user_signature)

    debug_metadata = build_inference_debug_metadata(
        mode=generation_mode,
        candidate_models=candidate_models,
        candidate_pipelines=candidate_pipelines,
        selected_model=selected_model,
        selected_pipeline=selected_pipeline,
        quality_gate_passed=quality_gate_passed,
        quality_fail_reasons=quality_fail_reasons,
        retrieval_query=retrieval_query,
        retrieval_top_k=retrieval_top_k,
        relevant_products=relevant_products,
        generation_errors=generation_errors,
        primary_temperature=primary_temperature,
        fallback_temperature=fallback_temperature,
        max_tokens=max_tokens,
    )

    return {
        "coverLetter": sections["coverLetter"],
        "description": sections["description"],
        "outro": outro_with_signature,
        "generatedText": combine_generated_text(sections["coverLetter"], sections["description"], outro_with_signature),
        "debug": debug_metadata,
    }


@app.post("/api/auth/register")
def auth_register(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    email = body.get("email")
    password = body.get("password")

    if not isinstance(email, str) or not isinstance(password, str):
        return JSONResponse(status_code=400, content={"error": "Ungueltige Eingabe"})

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing is not None:
            return JSONResponse(status_code=409, content={"error": "E-Mail bereits vergeben"})

        password_hash = hash_password(password)
        now = datetime.now(timezone.utc).isoformat()
        cursor = conn.execute(
            "INSERT INTO users (email, passwordHash, createdAt) VALUES (?, ?, ?)",
            (email, password_hash, now),
        )
        conn.commit()
        return {"id": cursor.lastrowid, "email": email}


@app.post("/api/auth/login")
def auth_login(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    email = body.get("email")
    password = body.get("password")

    if not isinstance(email, str) or not isinstance(password, str):
        return JSONResponse(status_code=400, content={"error": "Ungueltige Eingabe"})

    with get_connection() as conn:
        user = conn.execute("SELECT id, email, passwordHash FROM users WHERE email = ?", (email,)).fetchone()

    if user is None or not verify_password(password, user["passwordHash"]):
        return JSONResponse(status_code=401, content={"error": "Ungueltige Anmeldedaten"})

    secret = os.getenv("JWT_SECRET")
    if not secret:
        return JSONResponse(status_code=500, content={"error": "JWT_SECRET not configured"})

    token = jwt.encode(
        {
            "sub": user["id"],
            "email": user["email"],
            "exp": datetime.now(timezone.utc) + timedelta(days=7),
        },
        secret,
        algorithm="HS256",
    )

    return {"token": token, "user": {"id": user["id"], "email": user["email"]}}


@app.post("/api/auth/reset-password")
def auth_reset_password_request(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    email = body.get("email")
    if not isinstance(email, str):
        return JSONResponse(status_code=400, content={"error": "Ungueltige Eingabe"})

    with get_connection() as conn:
        user = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()

        if user is None:
            return {"message": "Token generiert (Demo-Modus)", "token": None}

        conn.execute("DELETE FROM password_resets WHERE userId = ?", (user["id"],))

        token = str(uuid4())
        expires_at = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()

        conn.execute(
            "INSERT INTO password_resets (userId, token, expiresAt) VALUES (?, ?, ?)",
            (user["id"], token, expires_at),
        )
        conn.commit()

    return {
        "message": "Token generiert (Demo-Modus - in Produktion per E-Mail versendet)",
        "token": token,
    }


@app.post("/api/auth/reset-password/{token}")
def auth_reset_password_confirm(token: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    password = body.get("password")
    if not isinstance(password, str) or len(password) < 8:
        return JSONResponse(status_code=400, content={"error": "Passwort zu kurz (min. 8 Zeichen)"})

    with get_connection() as conn:
        reset = conn.execute(
            "SELECT id, userId, expiresAt FROM password_resets WHERE token = ?",
            (token,),
        ).fetchone()

        if reset is None:
            return JSONResponse(status_code=400, content={"error": "Ungueltiger oder abgelaufener Token"})

        if datetime.fromisoformat(reset["expiresAt"]) < datetime.now(timezone.utc):
            conn.execute("DELETE FROM password_resets WHERE id = ?", (reset["id"],))
            conn.commit()
            return JSONResponse(status_code=400, content={"error": "Ungueltiger oder abgelaufener Token"})

        password_hash = hash_password(password)
        conn.execute("UPDATE users SET passwordHash = ? WHERE id = ?", (password_hash, reset["userId"]))
        conn.execute("DELETE FROM password_resets WHERE id = ?", (reset["id"],))
        conn.commit()

    return {"message": "Passwort erfolgreich zurueckgesetzt"}


@app.get("/api/profile/signature")
def profile_signature_get(user_id: int = Depends(require_auth)) -> dict[str, str]:
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT signatureName, signatureRole, signatureEmail, signaturePhone
            FROM users
            WHERE id = ?
            """,
            (user_id,),
        ).fetchone()

    if row is None:
        raise HTTPException(status_code=404, detail="User not found")

    return {
        "signatureName": row["signatureName"] or "",
        "signatureRole": row["signatureRole"] or "",
        "signatureEmail": row["signatureEmail"] or "",
        "signaturePhone": row["signaturePhone"] or "",
    }


@app.patch("/api/profile/signature")
def profile_signature_patch(body: dict[str, Any] = Body(...), user_id: int = Depends(require_auth)) -> dict[str, str]:
    signature_name = body.get("signatureName", "")
    signature_role = body.get("signatureRole", "")
    signature_email = body.get("signatureEmail", "")
    signature_phone = body.get("signaturePhone", "")

    signature_name = signature_name.strip() if isinstance(signature_name, str) else ""
    signature_role = signature_role.strip() if isinstance(signature_role, str) else ""
    signature_email = signature_email.strip() if isinstance(signature_email, str) else ""
    signature_phone = signature_phone.strip() if isinstance(signature_phone, str) else ""

    with get_connection() as conn:
        conn.execute(
            """
            UPDATE users
            SET signatureName = ?,
                signatureRole = ?,
                signatureEmail = ?,
                signaturePhone = ?
            WHERE id = ?
            """,
            (
                signature_name or None,
                signature_role or None,
                signature_email or None,
                signature_phone or None,
                user_id,
            ),
        )
        conn.commit()

    return {
        "signatureName": signature_name,
        "signatureRole": signature_role,
        "signatureEmail": signature_email,
        "signaturePhone": signature_phone,
    }


@app.patch("/api/profile/password")
def profile_password_patch(body: dict[str, Any] = Body(...), user_id: int = Depends(require_auth)) -> dict[str, str]:
    current_password = body.get("currentPassword")
    new_password = body.get("newPassword")

    if not isinstance(current_password, str) or not isinstance(new_password, str):
        return JSONResponse(status_code=400, content={"error": "Ungueltige Eingabe"})

    if len(new_password) < 8:
        return JSONResponse(status_code=400, content={"error": "Passwort zu kurz (min. 8 Zeichen)"})

    with get_connection() as conn:
        row = conn.execute("SELECT passwordHash FROM users WHERE id = ?", (user_id,)).fetchone()

        if row is None:
            raise HTTPException(status_code=404, detail="User not found")

        if not verify_password(current_password, row["passwordHash"]):
            return JSONResponse(status_code=401, content={"error": "Aktuelles Passwort ist nicht korrekt"})

        password_hash = hash_password(new_password)
        conn.execute("UPDATE users SET passwordHash = ? WHERE id = ?", (password_hash, user_id))
        conn.commit()

    return {"message": "Passwort erfolgreich aktualisiert"}


def _parse_customer_body(body: Any) -> dict[str, str] | None:
    if not isinstance(body, dict):
        return None

    company_name = body.get("companyName")
    contact_name = body.get("contactName")
    industry = body.get("industry")
    customer_situation = body.get("customerSituation")

    if not all(isinstance(v, str) for v in [company_name, contact_name, industry, customer_situation]):
        return None

    company_name = company_name.strip()
    contact_name = contact_name.strip()
    industry = industry.strip()
    customer_situation = customer_situation.strip()

    if not company_name or not contact_name or not industry or not customer_situation:
        return None

    return {
        "companyName": company_name,
        "contactName": contact_name,
        "industry": industry,
        "customerSituation": customer_situation,
    }


@app.get("/api/customers")
def customers_get(user_id: int = Depends(require_auth)) -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, userId, companyName, contactName, industry, customerSituation, createdAt, updatedAt
            FROM customers
            WHERE userId = ?
            ORDER BY updatedAt DESC
            """,
            (user_id,),
        ).fetchall()

    return [
        {
            "id": row["id"],
            "userId": row["userId"],
            "companyName": row["companyName"],
            "contactName": row["contactName"],
            "industry": row["industry"],
            "customerSituation": row["customerSituation"],
            "createdAt": row["createdAt"],
            "updatedAt": row["updatedAt"],
        }
        for row in rows
    ]


@app.post("/api/customers")
def customers_post(body: Any = Body(...), user_id: int = Depends(require_auth)) -> Any:
    customer_data = _parse_customer_body(body)
    if customer_data is None:
        return JSONResponse(status_code=400, content={"error": "Ungueltige Kundendaten"})

    now = datetime.now(timezone.utc).isoformat()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO customers (
              userId,
              companyName,
              contactName,
              industry,
              customerSituation,
              createdAt,
              updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(userId, companyName, contactName, industry, customerSituation)
            DO UPDATE SET updatedAt = excluded.updatedAt
            """,
            (
                user_id,
                customer_data["companyName"],
                customer_data["contactName"],
                customer_data["industry"],
                customer_data["customerSituation"],
                now,
                now,
            ),
        )

        row = conn.execute(
            """
            SELECT id, userId, companyName, contactName, industry, customerSituation, createdAt, updatedAt
            FROM customers
            WHERE userId = ? AND companyName = ? AND contactName = ? AND industry = ? AND customerSituation = ?
            """,
            (
                user_id,
                customer_data["companyName"],
                customer_data["contactName"],
                customer_data["industry"],
                customer_data["customerSituation"],
            ),
        ).fetchone()
        conn.commit()

    payload = (
        {
            "id": row["id"],
            "userId": row["userId"],
            "companyName": row["companyName"],
            "contactName": row["contactName"],
            "industry": row["industry"],
            "customerSituation": row["customerSituation"],
            "createdAt": row["createdAt"],
            "updatedAt": row["updatedAt"],
        }
        if row
        else {"success": True}
    )

    status_code = 201 if cursor.lastrowid else 200
    return JSONResponse(content=payload, status_code=status_code)


@app.patch("/api/customers/{customer_id}")
def customers_patch(customer_id: int, body: Any = Body(...), user_id: int = Depends(require_auth)) -> Any:
    if customer_id <= 0:
        return JSONResponse(status_code=400, content={"error": "Ungueltige Kunden-ID"})

    customer_data = _parse_customer_body(body)
    if customer_data is None:
        return JSONResponse(status_code=400, content={"error": "Ungueltige Kundendaten"})

    with get_connection() as conn:
        existing = conn.execute(
            """
            SELECT id FROM customers
            WHERE userId = ? AND id = ?
            """,
            (user_id, customer_id),
        ).fetchone()

        if existing is None:
            return JSONResponse(status_code=404, content={"error": "Kunde nicht gefunden"})

        now = datetime.now(timezone.utc).isoformat()

        try:
            conn.execute(
                """
                UPDATE customers
                SET companyName = ?,
                    contactName = ?,
                    industry = ?,
                    customerSituation = ?,
                    updatedAt = ?
                WHERE id = ? AND userId = ?
                """,
                (
                    customer_data["companyName"],
                    customer_data["contactName"],
                    customer_data["industry"],
                    customer_data["customerSituation"],
                    now,
                    customer_id,
                    user_id,
                ),
            )
        except Exception as exc:
            if "UNIQUE constraint failed" in str(exc):
                return JSONResponse(status_code=409, content={"error": "Ein Kunde mit diesen Daten existiert bereits"})
            raise

        updated = conn.execute(
            """
            SELECT id, userId, companyName, contactName, industry, customerSituation, createdAt, updatedAt
            FROM customers
            WHERE userId = ? AND id = ?
            """,
            (user_id, customer_id),
        ).fetchone()
        conn.commit()

    return (
        {
            "id": updated["id"],
            "userId": updated["userId"],
            "companyName": updated["companyName"],
            "contactName": updated["contactName"],
            "industry": updated["industry"],
            "customerSituation": updated["customerSituation"],
            "createdAt": updated["createdAt"],
            "updatedAt": updated["updatedAt"],
        }
        if updated
        else {"success": True}
    )


@app.get("/api/quotes")
def quotes_get(user_id: int = Depends(require_auth)) -> list[dict[str, Any]]:
    return [
        {
            "id": quote["id"],
            "title": quote["title"],
            "status": quote["status"],
            "createdAt": quote["createdAt"],
            "updatedAt": quote["updatedAt"],
        }
        for quote in get_quotes_by_user_id(user_id)
    ]


@app.post("/api/quotes", status_code=201)
def quotes_post(body: dict[str, Any] = Body(...), user_id: int = Depends(require_auth)) -> dict[str, Any]:
    status = body.get("status")
    quote = create_quote(
        {
            "userId": user_id,
            "title": body["title"] if isinstance(body.get("title"), str) else "Entwurf",
            "status": status if status in {"completed", "sent"} else "draft",
            "customerData": body.get("customerData") if isinstance(body.get("customerData"), dict) else None,
            "lineItems": body.get("lineItems") if isinstance(body.get("lineItems"), list) else None,
            "calculationResult": body.get("calculationResult") if isinstance(body.get("calculationResult"), dict) else None,
            "coverLetter": body.get("coverLetter") if isinstance(body.get("coverLetter"), str) else None,
            "description": body.get("description") if isinstance(body.get("description"), str) else None,
            "outro": body.get("outro") if isinstance(body.get("outro"), str) else None,
            "generatedText": body.get("generatedText") if isinstance(body.get("generatedText"), str) else None,
        }
    )
    return with_generated_sections(quote)


@app.get("/api/quotes/{quote_id}")
def quotes_get_by_id(quote_id: int, user_id: int = Depends(require_auth)) -> dict[str, Any]:
    quote = get_quote_by_id(quote_id, user_id)
    if quote is None:
        return JSONResponse(status_code=403, content={"error": "Forbidden"})
    return with_generated_sections(quote)


@app.patch("/api/quotes/{quote_id}")
def quotes_patch(quote_id: int, body: dict[str, Any] = Body(...), user_id: int = Depends(require_auth)) -> dict[str, Any]:
    updated = update_quote(quote_id, user_id, body)
    if updated is None:
        return JSONResponse(status_code=403, content={"error": "Forbidden"})
    return with_generated_sections(updated)


@app.delete("/api/quotes/{quote_id}", status_code=204)
def quotes_delete(quote_id: int, user_id: int = Depends(require_auth)) -> Response:
    success = delete_quote(quote_id, user_id)
    if not success:
        return JSONResponse(status_code=403, content={"error": "Forbidden"})
    return Response(status_code=204)


@app.post("/api/quote/export-pdf")
def quote_export_pdf(body: dict[str, Any] = Body(...), authorization: str | None = Header(default=None)) -> Response:
    customer_data = body.get("customerData")
    calculation_result = body.get("calculationResult")
    generated_text = body.get("generatedText")
    quote_id = body.get("quoteId")

    if not isinstance(customer_data, dict) or not all(
        customer_data.get(field) for field in ["companyName", "contactName", "industry", "customerSituation"]
    ):
        return JSONResponse(status_code=400, content={"error": "customerData with all fields is required"})

    if not isinstance(calculation_result, dict) or not isinstance(calculation_result.get("lineItems"), list):
        return JSONResponse(status_code=400, content={"error": "calculationResult with lineItems is required"})

    resolved_generated_text = generated_text if isinstance(generated_text, str) else ""

    if not resolved_generated_text.strip() and isinstance(quote_id, int) and quote_id > 0:
        user_id = optional_user_id_from_auth_header(authorization)
        if user_id:
            stored_quote = get_quote_by_id(quote_id, user_id)
            if stored_quote and isinstance(stored_quote.get("generatedText"), str) and stored_quote["generatedText"].strip():
                resolved_generated_text = stored_quote["generatedText"]

    pdf_body = {
        "quoteId": quote_id,
        "customerData": customer_data,
        "lineItems": body.get("lineItems") if isinstance(body.get("lineItems"), list) else calculation_result["lineItems"],
        "calculationResult": calculation_result,
        "generatedText": resolved_generated_text,
        "coverLetter": body.get("coverLetter") if isinstance(body.get("coverLetter"), str) else "",
        "description": body.get("description") if isinstance(body.get("description"), str) else "",
        "outro": body.get("outro") if isinstance(body.get("outro"), str) else "",
    }

    try:
        pdf_buffer = build_pdf(pdf_body)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"PDF generation failed: {exc}") from exc

    date_str = datetime.now().strftime("%Y-%m-%d")
    safe_name = re.sub(r"[^a-zA-Z0-9\-]", "-", customer_data["companyName"])
    filename = f"angebot-{safe_name}-{date_str}.pdf"

    return Response(
        content=pdf_buffer,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(len(pdf_buffer)),
        },
    )
