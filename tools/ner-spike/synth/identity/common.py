"""What the identity sheets share: the in_templates sheet (plants recorded as the HTML is
written), and a print step for Letter (US) or A4 (India) with the same overflow checks."""

from __future__ import annotations

import pymupdf

from ..common import Doc
from ..htmlpdf import render
from ..in_templates.base import BASE_CSS, FONTS, Sheet, copy_number, day, esc  # noqa: F401  (re-exported)

LICENCE = "made for this repository; layout after the commonly kept format; no real person"
SPECIMEN = "Synthetic specimen made for software testing. Not issued by any authority, firm or employer. Every name and number on it is made up."
SIZES = {"Letter": (215.9, 279.4), "A4": (210.0, 297.0)}
MM = 72 / 25.4


def finish(doc: Doc, css: str, font: str, pages: list[str], size: str) -> Doc:
    """Print the pages, then fail if the page count differs or text runs into the bottom margin or
    past the right edge."""
    width, height = SIZES[size]
    frame = BASE_CSS.replace("size: A4;", f"size: {width}mm {height}mm;").replace("width: 210mm; height: 297mm;", f"width: {width}mm; height: {height}mm;")
    body = "".join(f'<section class="page">{p}<div class="specimen">{esc(SPECIMEN)}</div></section>' for p in pages)
    render(f'<!doctype html><html><head><meta charset="utf-8"><style>{frame}body{{font-family:{FONTS[font]};}}{css}</style></head><body>{body}</body></html>', doc.pdf_path, size)
    with pymupdf.open(str(doc.pdf_path)) as printed:
        if len(printed) != len(pages):
            raise RuntimeError(f"{doc.doc_id}: printed {len(printed)} page(s), the template wrote {len(pages)}")
        for number, sheet in enumerate(printed):
            for x0, y0, x1, y1, text, *_ in sheet.get_text("words"):
                if (y1 > (height - 15) * MM and text not in SPECIMEN) or x1 > (width - 8) * MM:
                    raise RuntimeError(f"{doc.doc_id}: page {number} overflows its frame at {text!r}")
    return doc


def nw(html: str) -> str:
    """Keep a value on one line: a date or number with hyphens may otherwise break inside it."""
    return f"<span class='nw'>{html}</span>"
