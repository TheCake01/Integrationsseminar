from __future__ import annotations

from app.generated_text import combine_generated_text, split_generated_text


def test_split_generated_text_parses_json_sections() -> None:
    raw = '{"anschreiben":"A", "beschreibung":"B", "abschluss":"C"}'

    sections = split_generated_text(raw)

    assert sections["coverLetter"] == "A"
    assert sections["description"] == "B"
    assert sections["outro"] == "C"


def test_split_generated_text_handles_plain_blocks() -> None:
    raw = "Block 1\n\nBlock 2\n\nBlock 3"

    sections = split_generated_text(raw)

    assert sections["coverLetter"] == "Block 1"
    assert sections["description"] == "Block 2"
    assert sections["outro"] == "Block 3"


def test_combine_generated_text_joins_non_empty_parts() -> None:
    text = combine_generated_text("A", "", "C")

    assert text == "A\n\nC"
