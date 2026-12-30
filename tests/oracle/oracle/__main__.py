"""uv run --project tests/oracle python -m oracle <spec.json>

The spec names the input and output files and the checks to run (see README.md).
Exit 0 when every check passes; exit 1 with one reason per line otherwise.
"""

import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Literal, NamedTuple

from . import checks, images, text


class Check(NamedTuple):
    run: Callable[[bytes, bytes, dict], list[str]]
    # A leak check proves something is gone, so it fails on the uncleaned file; a keep check proves
    # something visible stayed, so it passes there (docs/designs/pdf-leak-suite.md, part 9).
    sort: Literal["leak", "keep"]
    # The kind of file it judges: a PDF, an image file (PNG, JPEG or WebP), or plain text.
    judges: Literal["pdf", "image", "text"] = "pdf"


def box(values: list[float] | None) -> checks.Box | None:
    return None if values is None else (values[0], values[1], values[2], values[3])


CHECKS: dict[str, Check] = {
    "absent": Check(lambda source, output, check: checks.absent(output, check["values"]), "leak"),
    "metadata": Check(lambda source, output, check: checks.metadata(output), "leak"),
    "covered": Check(lambda source, output, check: checks.covered(source, output, check["word"]), "leak"),
    "pixels": Check(lambda source, output, check: checks.pixels(
        source, output, box(check["region"]), check.get("mask", False), box(check.get("at"))), "leak"),
    "structure": Check(lambda source, output, check: checks.structure(output), "leak"),
    "image-metadata": Check(lambda source, output, check: checks.image_metadata(output), "leak"),
    "drawings": Check(lambda source, output, check: checks.drawings(output, check["boxes"]), "leak"),
    "glyphs-absent": Check(lambda source, output, check: checks.glyphs_absent(output, check["regions"]), "leak"),
    # Each fails on the file before it is written: no stand-in is in a file before it is pseudonymised,
    # and no value in one before it is restored.
    "stand-in": Check(lambda source, output, check: checks.stand_in(output, check["region"], check["standIn"]), "leak"),
    "order": Check(lambda source, output, check: checks.order(output, check["page"], check["standIn"], check["places"]), "leak"),
    "reads-as": Check(lambda source, output, check: checks.reads_as(output, check["region"], check["text"]), "leak"),
    # Each fails on the AI's file before it is restored, whose field and link hold the stand-in.
    "field": Check(lambda source, output, check: checks.field(output, check["name"], check["value"]), "leak"),
    "link": Check(lambda source, output, check: checks.link(output, check["page"], check["address"]), "leak"),
    "present": Check(lambda source, output, check: checks.present(output, check["text"]), "keep"),
    "kept": Check(lambda source, output, check: checks.kept(output, check["values"]), "keep"),
    "positions": Check(lambda source, output, check: checks.positions(
        source, output, check["words"], check.get("exceptions", [])), "keep"),
    "unchanged": Check(lambda source, output, check: checks.unchanged(source, output, box(check["at"])), "keep"),
    "rendered": Check(lambda source, output, check: checks.rendered(source, output, check.get("exceptions", [])), "keep"),
    # Pictures judged by their own pixels (docs/designs/ocr-and-images.md, "The outside checker").
    "ink": Check(lambda source, output, check: checks.ink(
        source, output, check["must"], check["may"], check.get("tolerance", checks.INK_TOLERANCE)), "leak"),
    "image-ink": Check(lambda source, output, check: checks.image_ink(
        source, output, check["must"], check["may"], check["outside"], check.get("tolerance", checks.INK_TOLERANCE)), "leak", "image"),
    "image-data": Check(lambda source, output, check: checks.image_data(output), "leak", "image"),
    # Plain text (docs/designs/text-documents.md, section 8).
    "text-exact": Check(lambda source, output, check: text.exact(source, output, check["ranges"]), "leak", "text"),
    "text-absent": Check(lambda source, output, check: text.absent(output, check["values"]), "leak", "text"),
}


def kind(data: bytes) -> str:
    """An image file, by its signature at its start; a PDF, as a reader finds its header in the first
    kilobyte; plain text, as the app takes it; or none of these."""
    return "image" if images.kind(data) else "pdf" if b"%PDF-" in data[:1024] else "text" if text.is_text(data) else "unknown"


def run(spec: dict) -> list[str]:
    source = Path(spec["input"]).read_bytes()
    output = Path(spec["output"]).read_bytes()
    reasons = []
    for check in spec["checks"]:
        known = CHECKS.get(check["check"])
        if known is None:
            reasons.append(f"unknown check {check['check']!r}")
        elif {kind(source), kind(output)} != {known.judges}:
            reasons.append(f"{check['check']} judges a {known.judges} file, and the input or the output is not one")
        else:
            reasons += known.run(source, output, check)
    return reasons


if __name__ == "__main__":
    reasons = run(json.loads(Path(sys.argv[1]).read_text()))
    print("\n".join(reasons) or "pass")
    sys.exit(1 if reasons else 0)
