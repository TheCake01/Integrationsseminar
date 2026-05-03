from __future__ import annotations


def test_get_generation_mode_defaults_to_hybrid(main_module: object) -> None:
    assert main_module.get_generation_mode(None) == "hybrid"
    assert main_module.get_generation_mode("invalid") == "hybrid"
    assert main_module.get_generation_mode("rag") == "rag"


def test_parse_request_controls_are_clamped(main_module: object) -> None:
    assert main_module.parse_request_temperature("2.5") == 1.2
    assert main_module.parse_request_temperature("-1") == 0.0
    assert main_module.parse_request_max_tokens(5000) == 2000
    assert main_module.parse_request_max_tokens(50) == 200


def test_build_candidate_pipelines_labels_hybrid(main_module: object) -> None:
    pipelines = main_module.build_candidate_pipelines(
        mode="hybrid",
        candidate_models=["ft-test-model", "gpt-4.1-mini", "gpt-4.1"],
        generation_model="gpt-4.1-mini",
        fallback_model="gpt-4.1",
    )

    assert pipelines == ["fine_tuned+rag", "rag", "fallback"]


def test_build_product_context_prioritizes_quoted_products(main_module: object) -> None:
    context = main_module.build_product_context(
        line_item_names=["CRM Professional", "Cloud-Hosting S"],
        relevant_products=[
            {"id": "p003", "name": "Cloud-Hosting S", "description": "D3", "listPrice": 79, "similarityScore": 0.82},
            {"id": "p020", "name": "Endpoint Security Suite", "description": "D20", "listPrice": 499, "similarityScore": 0.65},
        ],
        extra_limit=2,
    )

    first_line = context.splitlines()[0]
    assert "CRM Professional" in first_line
    assert "Quelle: angebot" in first_line
    assert "Endpoint Security Suite" in context
