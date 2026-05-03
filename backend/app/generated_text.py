from __future__ import annotations

import json
import re


def strip_code_fence(text: str) -> str:
    return re.sub(r"\s*```$", "", re.sub(r"^```(?:json)?\s*", "", text.strip(), flags=re.I)).strip()


def extract_json_object_candidate(text: str) -> str | None:
    first = text.find("{")
    last = text.rfind("}")
    if first == -1 or last == -1 or last <= first:
        return None
    return text[first : last + 1].strip()


def extract_balanced_json_objects(text: str) -> list[str]:
    objects: list[str] = []
    depth = 0
    start_idx = -1
    in_string = False
    escaped = False

    for idx, char in enumerate(text):
        if in_string:
            if escaped:
                escaped = False
                continue
            if char == "\\":
                escaped = True
                continue
            if char == '"':
                in_string = False
            continue

        if char == '"':
            in_string = True
            continue

        if char == "{":
            if depth == 0:
                start_idx = idx
            depth += 1
            continue

        if char == "}":
            if depth == 0:
                continue
            depth -= 1
            if depth == 0 and start_idx != -1:
                candidate = text[start_idx : idx + 1].strip()
                if candidate:
                    objects.append(candidate)
                start_idx = -1

    return objects


def normalize_extracted_value(raw: str) -> str:
    trimmed = re.sub(r",$", "", raw.strip()).strip()
    if trimmed.startswith('"') and trimmed.endswith('"'):
        try:
            return json.loads(trimmed)
        except json.JSONDecodeError:
            return (
                trimmed[1:-1]
                .replace("\\n", "\n")
                .replace('\\"', '"')
                .replace("\\\\", "\\")
                .strip()
            )
    return trimmed


def extract_value_by_key(text: str, key: str, next_keys: list[str]) -> str:
    if next_keys:
        next_pattern = "|".join(next_keys)
        pattern = rf'"{re.escape(key)}"\s*:\s*([\s\S]*?)(?=,\s*"(?:{next_pattern})"\s*:)' 
    else:
        pattern = rf'"{re.escape(key)}"\s*:\s*([\s\S]*?)(?=\s*\}}\s*$)'

    match = re.search(pattern, text, re.I)
    if not match:
        fallback = re.search(rf'"{re.escape(key)}"\s*:\s*([\s\S]*?)(?=\s*\}}\s*$)', text, re.I)
        if not fallback:
            return ""
        return normalize_extracted_value(fallback.group(1))

    return normalize_extracted_value(match.group(1))


def try_parse_json_sections(text: str) -> dict[str, str] | None:
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        return None

    cover_letter = ""
    description = ""
    outro = ""

    if isinstance(parsed, dict):
        if isinstance(parsed.get("anschreiben"), str) and parsed["anschreiben"].strip():
            cover_letter = parsed["anschreiben"].strip()
        elif isinstance(parsed.get("coverLetter"), str) and parsed["coverLetter"].strip():
            cover_letter = parsed["coverLetter"].strip()

        if isinstance(parsed.get("beschreibung"), str) and parsed["beschreibung"].strip():
            description = parsed["beschreibung"].strip()
        elif isinstance(parsed.get("description"), str) and parsed["description"].strip():
            description = parsed["description"].strip()

        if isinstance(parsed.get("abschluss"), str) and parsed["abschluss"].strip():
            outro = parsed["abschluss"].strip()
        elif isinstance(parsed.get("outro"), str) and parsed["outro"].strip():
            outro = parsed["outro"].strip()

    if cover_letter or description or outro:
        return {"coverLetter": cover_letter, "description": description, "outro": outro}

    return None


def try_parse_json_like_sections(text: str) -> dict[str, str] | None:
    cover_letter = extract_value_by_key(text, "anschreiben", ["beschreibung", "abschluss", "description", "outro"]) or extract_value_by_key(
        text, "coverLetter", ["description", "outro"]
    )
    description = extract_value_by_key(text, "beschreibung", ["abschluss", "outro"]) or extract_value_by_key(
        text, "description", ["outro"]
    )
    outro = extract_value_by_key(text, "abschluss", []) or extract_value_by_key(text, "outro", [])

    if cover_letter or description or outro:
        return {"coverLetter": cover_letter, "description": description, "outro": outro}

    return None


def split_generated_text(text: str) -> dict[str, str]:
    stripped = strip_code_fence(text)
    if not stripped:
        return {"coverLetter": "", "description": "", "outro": ""}

    candidates = list(reversed(extract_balanced_json_objects(stripped))) + [stripped]
    obj_candidate = extract_json_object_candidate(stripped)
    if obj_candidate and obj_candidate != stripped:
        candidates.append(obj_candidate)

    deduped = list(dict.fromkeys(candidates))
    for candidate in deduped:
        parsed = try_parse_json_sections(candidate) or try_parse_json_like_sections(candidate)
        if parsed:
            return parsed

    outro_match = re.search(r"\n\s*(Abschluss|Ende|Outro)\s*:\s*\n?", stripped, re.I)
    if outro_match:
        before_outro = stripped[: outro_match.start()].strip()
        outro = stripped[outro_match.end() :].strip()

        desc_match = re.search(r"\n\s*Beschreibung\s*:\s*\n?", before_outro, re.I)
        if desc_match:
            cover_letter = before_outro[: desc_match.start()].strip()
            description = before_outro[desc_match.end() :].strip()
            return {"coverLetter": cover_letter, "description": description, "outro": outro}

        return {"coverLetter": before_outro, "description": "", "outro": outro}

    split_match = re.search(r"\n\s*Beschreibung\s*:\s*\n?", stripped, re.I)
    if split_match:
        return {
            "coverLetter": stripped[: split_match.start()].strip(),
            "description": stripped[split_match.end() :].strip(),
            "outro": "",
        }

    blocks = [block.strip() for block in re.split(r"\n\s*\n+", stripped) if block.strip()]
    if len(blocks) == 1:
        return {"coverLetter": blocks[0], "description": "", "outro": ""}
    if len(blocks) == 2:
        return {"coverLetter": blocks[0], "description": blocks[1], "outro": ""}

    return {
        "coverLetter": blocks[0],
        "description": "\n\n".join(blocks[1:-1]),
        "outro": blocks[-1],
    }


def combine_generated_text(cover_letter: str, description: str, outro: str) -> str:
    return "\n\n".join([part.strip() for part in [cover_letter, description, outro] if part.strip()])
