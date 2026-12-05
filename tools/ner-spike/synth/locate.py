"""Turn plant lists into ground truth.

    uv run python -m synth.locate [doc_id ...]      # all documents when none is named

For each document it reads `plants/<id>.plants.json` and the page text of
`filled/<id>.pdf` (made by `pagetext/extract.mjs`, the app's reading), finds
every plant on its page, and writes:

    truth/<id>.truth.json     dataset/ground-truth.schema.json: every plant whose type the schema has
    truth/<id>.side.json      every other plant (organisations, dates, amounts, designations, ...),
                              each with its kind; organisations also with their org_kind
    plants/<id>.located.json  every plant with its offsets and tags, for scoring

A plant must be found exactly as many times as it was planted. A value found
fewer or more times is an error for that document: nothing is written for it,
any earlier output for it is removed, and the run exits with 1. So a value that
wrapped, was clipped, collided with another, or is also printed somewhere the
generator did not record never becomes a wrong label.

One exception, for forms filled on an official blank: when a value is on the
page more often than planted and every plant of it has a `rect`, the places
under the rects are taken and the others are counted as `strays` in the
located file. That is a short value such as an amount "45" or a status
"Individual" that the form's own print also holds; the form's print is not a
planted value.

How a value is matched: its words in order, with any run of whitespace (a line
or block end included) between them, not inside a longer word or number. A
plant marked `spaced`, or one not found that way, is also tried with optional
whitespace between every character, which is how a value written one letter to
a box reads. Longer values are placed first, and a shorter value is not looked
for inside a place a longer one already took.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

from .common import REPO, SIDE_KINDS, SPIKE, data_dir, sha256_file

REPLACEMENT = "�"


def extract_text(doc_ids: list[str]) -> None:
    data = data_dir()
    pdfs = [str(data / "filled" / f"{doc_id}.pdf") for doc_id in doc_ids]
    for start in range(0, len(pdfs), 50):
        subprocess.run(
            ["node", str(SPIKE / "pagetext" / "extract.mjs"), "--out", str(data / "text"), *pdfs[start : start + 50]],
            check=True,
            cwd=REPO,
        )


def page_chars(page: dict) -> list[str]:
    return page.get("chars") or list(page["text"])


def _pattern(value: str, spaced: bool) -> re.Pattern[str]:
    if spaced:
        body = r"\s*".join(re.escape(char) for char in value if not char.isspace())
    else:
        body = r"\s+".join(re.escape(word) for word in value.split())
    before = r"(?<![A-Za-z0-9])" if value[0].isalnum() else ""
    after = r"(?![A-Za-z0-9])" if value[-1].isalnum() else ""
    return re.compile(before + body + after)


def _free_matches(pattern: re.Pattern[str], text: str, taken: list[tuple[int, int]]) -> list[tuple[int, int]]:
    found = []
    for match in pattern.finditer(text):
        span = match.span()
        if not any(span[0] < end and start < span[1] for start, end in taken):
            found.append(span)
    return found


def line_boxes(boxes: list, start: int, end: int) -> list[dict]:
    """One box per line for the characters in [start, end): `rangeBoxes` of engine/model/pageText.ts."""
    out: list[list[float]] = []
    line: list[float] | None = None
    for box in boxes[start:end]:
        if box is None:
            if line is not None:
                out.append(line)
            line = None
        elif line is None:
            line = list(box)
        else:
            line = [min(line[0], box[0]), min(line[1], box[1]), max(line[2], box[2]), max(line[3], box[3])]
    if line is not None:
        out.append(line)
    return [{"x0": b[0], "y0": b[1], "x1": b[2], "y1": b[3]} for b in out if b[0] < b[2] and b[1] < b[3]]


def _overlap(rect, boxes: list[dict]) -> float:
    total = 0.0
    for box in boxes:
        width = min(rect[2], box["x1"]) - max(rect[0], box["x0"])
        height = min(rect[3], box["y1"]) - max(rect[1], box["y0"])
        if width > 0 and height > 0:
            total += width * height
    return total


def locate_page(plants: list[dict], page: dict) -> tuple[list[dict], list[str], int]:
    """Each plant of one page with `start`, `end` and `boxes` added, the problems found, and the
    number of places a planted value was also found in the form's own print."""
    chars = page_chars(page)
    # A character that is not one code point stands as one letter here, so offsets count `chars`.
    text = "".join(char if len(char) == 1 else REPLACEMENT for char in chars)
    boxes = page["boxes"]
    groups: dict[str, list[dict]] = defaultdict(list)
    for plant in plants:
        groups[plant["value"]].append(plant)
    taken: list[tuple[int, int]] = []
    located: list[dict] = []
    problems: list[str] = []
    strays = 0
    for value, group in sorted(groups.items(), key=lambda item: -len(item[0])):
        slot = group[0]["slot"]
        spaced = all(plant.get("spaced") for plant in group)
        matches = [] if spaced else _free_matches(_pattern(value, False), text, taken)
        if not matches:
            matches = _free_matches(_pattern(value, True), text, taken)
            spaced = bool(matches)
        stray = 0
        if len(matches) > len(group) and all(plant.get("rect") for plant in group):
            under = [span for span in matches if any(_overlap(plant["rect"], line_boxes(boxes, *span)) > 0 for plant in group)]
            stray = len(matches) - len(under)
            matches = under
        if len(matches) != len(group):
            problems.append(f"{value!r} planted {len(group)} time(s), found {len(matches)} (slot {slot})")
            continue
        strays += stray
        placed = [(span, line_boxes(boxes, *span)) for span in matches]
        if any(not found_boxes for _, found_boxes in placed):
            problems.append(f"{value!r} has no box on the page (slot {slot})")
            continue
        same = all((plant["type"], plant["link_id"], plant.get("role")) == (group[0]["type"], group[0]["link_id"], group[0].get("role")) for plant in group)
        if not same:
            # The same string planted as different things (a firm named after its owner, say):
            # only the rectangles can say which is which.
            if not all(plant.get("rect") for plant in group):
                problems.append(f"{value!r} is planted as different things on one page; give each plant a rect (slot {slot})")
                continue
            order = []
            left = list(placed)
            for plant in group:
                best = max(left, key=lambda item: _overlap(plant["rect"], item[1]))
                if _overlap(plant["rect"], best[1]) <= 0:
                    break
                left.remove(best)
                order.append(best)
            if len(order) != len(group):
                problems.append(f"{value!r}: a plant's rect covers none of the places it was found (slot {slot})")
                continue
            placed = order
        for plant, ((start, end), found_boxes) in zip(group, placed):
            taken.append((start, end))
            located.append({**plant, "start": start, "end": end, "boxes": found_boxes, "read_spaced": spaced})
    return located, problems, strays


def locate(doc_id: str) -> list[str]:
    """Write the three files for one document. Returns its problems; writes nothing when there are any."""
    data = data_dir()
    outputs = [
        data / "truth" / f"{doc_id}.truth.json",
        data / "truth" / f"{doc_id}.side.json",
        data / "plants" / f"{doc_id}.located.json",
    ]
    for path in outputs:
        path.unlink(missing_ok=True)
    plant_list = json.loads((data / "plants" / f"{doc_id}.plants.json").read_text())
    pdf = data / "filled" / plant_list["pdf"]
    text = json.loads((data / "text" / f"{doc_id}.text.json").read_text())
    if text["sha256"] != sha256_file(pdf):
        return [f"the page text was not read from this PDF; run the extractor again"]
    pages = text["pages"]
    by_page: dict[int, list[dict]] = defaultdict(list)
    for plant in plant_list["plants"]:
        by_page[plant["page"]].append(plant)
    located: list[dict] = []
    problems: list[str] = []
    strays = 0
    for page_index, plants in sorted(by_page.items()):
        if page_index >= len(pages):
            problems.append(f"page {page_index} does not exist; the PDF has {len(pages)} page(s)")
            continue
        found, page_problems, page_strays = locate_page(plants, pages[page_index])
        located += found
        strays += page_strays
        problems += [f"page {page_index}: {problem}" for problem in page_problems]
    if problems:
        return problems
    located.sort(key=lambda plant: (plant["page"], plant["start"]))

    entity_ids: dict[tuple[str, str], str] = {}
    entities: list[dict] = []
    occurrences: list[dict] = []
    side: dict[tuple[str, str, str | None], dict] = {}
    for plant in located:
        place = {"page": plant["page"], "start": plant["start"], "end": plant["end"], "boxes": plant["boxes"]}
        if plant["type"] in SIDE_KINDS:
            key = (plant["type"], plant["value"], plant.get("org_kind"))
            entry = side.get(key)
            if entry is None:
                entry = {"id": f"s{len(side) + 1}", "kind": plant["type"], "value": plant["value"], "link_id": plant["link_id"]}
                if plant.get("org_kind"):
                    entry["org_kind"] = plant["org_kind"]
                if plant.get("role"):
                    entry["role"] = plant["role"]
                entry["occurrences"] = []
                side[key] = entry
            entry["occurrences"].append(place)
            continue
        key = (plant["type"], plant["value"])
        if key not in entity_ids:
            entity_ids[key] = f"e{len(entity_ids) + 1}"
            entities.append({"id": entity_ids[key], "type": plant["type"], "value": plant["value"], "link_id": plant["link_id"]})
        occurrences.append({"entity_id": entity_ids[key], **place})

    sha = sha256_file(pdf)
    truth = {
        "schema_version": 1,
        "document": {
            "source": plant_list["source"],
            "licence": plant_list["licence"],
            "country": plant_list["country"],
            "format": "born-digital-pdf",
            "split": plant_list["split"],
            "sha256": sha,
            "box_unit": "pt",
        },
        "entities": entities,
        "occurrences": occurrences,
        "hidden_occurrences": [],
    }
    outputs[0].parent.mkdir(parents=True, exist_ok=True)
    outputs[0].write_text(json.dumps(truth, indent=1, ensure_ascii=False) + "\n")
    outputs[1].write_text(
        json.dumps({"doc_id": doc_id, "sha256": sha, "note": "Kinds that ground-truth schema version 1 has no type for.", "entries": list(side.values())}, indent=1, ensure_ascii=False)
        + "\n"
    )
    glyph_coded = sum(page["text"].count(REPLACEMENT) for page in pages) > 0.2 * sum(len(page["text"]) for page in pages)
    outputs[2].write_text(
        json.dumps(
            {
                "doc_id": doc_id,
                "kind": plant_list["kind"],
                "country": plant_list["country"],
                "variant": plant_list["variant"],
                "split": plant_list["split"],
                "sha256": sha,
                "pages": len(pages),
                "glyph_coded": glyph_coded,
                "strays": strays,
                "plants": located,
            },
            indent=1,
            ensure_ascii=False,
        )
        + "\n"
    )
    return []


def validate(doc_ids: list[str]) -> bool:
    """The repo's own validator over the truth files."""
    truth = data_dir() / "truth"
    files = [str(truth / f"{doc_id}.truth.json") for doc_id in doc_ids if (truth / f"{doc_id}.truth.json").exists()]
    if not files:
        return True
    ok = True
    for start in range(0, len(files), 100):
        result = subprocess.run(
            ["uv", "run", "--project", str(REPO / "tools" / "dataset"), "python", str(REPO / "tools" / "dataset" / "validate.py"), *files[start : start + 100]],
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            ok = False
            print(result.stdout + result.stderr)
    return ok


def all_doc_ids() -> list[str]:
    return sorted(path.name.removesuffix(".plants.json") for path in (data_dir() / "plants").glob("*.plants.json"))


def main(argv: list[str]) -> int:
    doc_ids = argv or all_doc_ids()
    extract_text(doc_ids)
    failed = 0
    for doc_id in doc_ids:
        problems = locate(doc_id)
        if problems:
            failed += 1
            for problem in problems:
                print(f"{doc_id}: {problem}")
    valid = validate(doc_ids)
    print(f"{len(doc_ids) - failed} of {len(doc_ids)} document(s) located; validator {'passed' if valid else 'FAILED'}")
    return 1 if failed or not valid else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
