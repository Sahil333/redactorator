"""What the US templates share: a sheet that escapes text and records plants
as it is written, the Letter page frame, and the print step.

Every made-up value goes through `Sheet.v`, which records the plant on the page
being written and hands back the escaped text, so the HTML and the plant list
cannot drift apart. Each page is a fixed Letter-sized section that hides what
does not fit: text pushed off a page is not read, and the locator fails.
"""

from __future__ import annotations

import html
import random

from ..common import Doc, rng_for
from ..htmlpdf import render

LICENCE = "made for this repository; our own layout; no real person"
SPECIMEN = "Synthetic specimen made for software testing. Every name, address and number on it is made up."

FONTS = {
    "helvetica": "Helvetica, Arial, sans-serif",
    "arial": "Arial, Helvetica, sans-serif",
    "times": "'Times New Roman', Times, serif",
    "georgia": "Georgia, 'Times New Roman', serif",
    "verdana": "Verdana, Arial, sans-serif",
    "courier": "'Courier New', Courier, monospace",
}

BASE_CSS = """
@page { size: Letter; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-size: 9pt; color: #111; }
section.page { width: 8.5in; height: 11in; padding: 0.6in 0.6in 0.7in 0.6in; position: relative; overflow: hidden; break-after: page; }
section.page:last-child { break-after: auto; }
.specimen { position: absolute; left: 0.6in; right: 0.6in; bottom: 0.3in; font-size: 6pt; color: #666; text-align: center; }
h1 { font-size: 14pt; margin: 0 0 2pt 0; } h2 { font-size: 10.5pt; margin: 9pt 0 3pt 0; }
table { border-collapse: collapse; width: 100%; }
td, th { padding: 2.5pt 4pt; vertical-align: top; text-align: left; }
th { font-weight: bold; }
.ruled td, .ruled th { border: 0.6pt solid #555; }
.lined td, .lined th { border-bottom: 0.5pt solid #aaa; }
.num { text-align: right; white-space: nowrap; }
.small { font-size: 7.5pt; } .muted { color: #444; } .b { font-weight: bold; } .r { text-align: right; }
.lab { color: #333; font-size: 8pt; }
p { margin: 4pt 0; }
"""


def esc(text) -> str:
    return html.escape(str(text), quote=False)


class Sheet:
    """The document being written. `page` is the zero-based page the next plant lands on."""

    def __init__(self, doc: Doc):
        self.doc = doc
        self.page = 0
        self._first: dict[tuple[int, str], tuple] = {}
        self._links: dict[str, int] = {}

    def link(self, prefix: str) -> str:
        self._links[prefix] = self._links.get(prefix, 0) + 1
        return f"{prefix}:{self._links[prefix]}"

    def v(self, type: str, value, slot: str, link: str, **tags) -> str:
        """Plant one printed value and return it escaped for HTML.

        Text has no rectangles, so the locator can only tell equal strings on one page
        apart when they are the same thing. An equal string printed again on the page
        (an amount that happens to repeat in another role) takes the first one's tags."""
        value = " ".join(str(value).split())
        key = (self.page, value)
        if key in self._first:
            type, link, tags = self._first[key]
        else:
            self._first[key] = (type, link, tags)
        self.doc.plant(type, value, self.page, slot, link, **tags)
        return esc(value)

    def amount(self, value: str, role: str) -> str:
        return self.v("amount", value, role, f"amount:{value}", role=role)

    def date(self, value: str, role: str) -> str:
        return self.v("date", value, role, f"date:{value}", role=role)


def new_doc(doc_id: str, kind: str, seed: int, variant: str) -> Doc:
    return Doc(doc_id, kind, "US", variant=variant, source=f"template {kind} (tools/ner-spike/synth/us), generator seed {seed}", licence=LICENCE, seed=seed)


def copy_number(doc_id: str) -> int:
    return int(doc_id.rsplit("-", 1)[1])


def doc_rng(seed: int, doc_id: str) -> random.Random:
    return rng_for(seed, doc_id)


def page_html(body: str) -> str:
    return f'<section class="page">{body}<div class="specimen">{esc(SPECIMEN)}</div></section>'


def print_pages(doc: Doc, pages: list[str], font: str, css: str = "") -> Doc:
    text = f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{BASE_CSS}{css} body{{font-family:{FONTS[font]}}}</style></head><body>{''.join(pages)}</body></html>"
    render(text, doc.pdf_path, "Letter")
    return doc
