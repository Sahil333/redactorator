"""What the Indian templates share: a sheet that escapes text and records plants
as it is written, the page frame, and the print step.

A template writes its HTML page by page. Every made-up value goes through the
`Sheet`, which records the plant on the page being written and hands back the
escaped text, so the HTML and the plant list cannot drift apart. Everything
else on the page is a fixed label.

The locator needs every plant of one value on one page to be the same thing
(type, link id and role). The sheet refuses a second, different thing with the
same printed value on the page at once, so a clash is caught when the document
is made, not when it is located; `fresh` draws again until a value is new.
"""

from __future__ import annotations

import html
import random
import re
from collections import Counter

import pymupdf

from ..common import Doc
from ..htmlpdf import render

LICENCE = "made for this repository; layout after the notified or commonly issued format; no real person"
SPECIMEN = "Synthetic specimen made for software testing. Not issued by any authority, bank or employer. Every name and number on it is made up."

FONTS = {
    "helvetica": "Helvetica, Arial, sans-serif",
    "arial": "Arial, Helvetica, sans-serif",
    "times": "'Times New Roman', Times, serif",
    "georgia": "Georgia, 'Times New Roman', serif",
    "verdana": "Verdana, Arial, sans-serif",
    "courier": "'Courier New', Courier, monospace",
}

MM = 72 / 25.4
CONTENT_BOTTOM = (297 - 15) * MM  # below this only the specimen line may print
CONTENT_RIGHT = (210 - 8) * MM

BASE_CSS = """
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-size: 9pt; color: #111; }
section.page { width: 210mm; height: 297mm; padding: 13mm 13mm 16mm 13mm; position: relative; overflow: hidden; break-after: page; }
section.page:last-child { break-after: auto; }
.specimen { position: absolute; left: 13mm; right: 13mm; bottom: 7mm; font-size: 6pt; color: #666; text-align: center; }
h1 { font-size: 13pt; margin: 0 0 2pt 0; } h2 { font-size: 10.5pt; margin: 8pt 0 3pt 0; } h3 { font-size: 9.5pt; margin: 6pt 0 2pt 0; }
table { border-collapse: collapse; width: 100%; }
td, th { padding: 2.5pt 4pt; vertical-align: top; text-align: left; }
th { font-weight: bold; }
.ruled td, .ruled th { border: 0.6pt solid #555; }
.lined td, .lined th { border-bottom: 0.5pt solid #999; }
.num { text-align: right; white-space: nowrap; }
.nw { white-space: nowrap; }
.c { text-align: center; } .r { text-align: right; } .small { font-size: 7.5pt; } .muted { color: #444; } .b { font-weight: bold; }
.lab { color: #333; }
.box { border: 0.6pt solid #555; padding: 4pt 6pt; }
p { margin: 3pt 0; }
"""


def esc(text) -> str:
    return html.escape(str(text), quote=False)


def copy_number(doc_id: str) -> int:
    return int(re.search(r"(\d+)$", doc_id).group(1))


# Each kind starts the cycle of regional groups at its own place, and each copy moves it on by
# the number of people a copy holds, so the groups fall evenly over the copies and the kinds.
KIND_OFFSET = {"form26as": 0, "itr1": 2, "gst-registration": 4, "salary-slip": 1, "in-bank-statement": 3, "rent-receipts": 5}


def origins(kind: str, copy: int, per_copy: int):
    from .. import world as W

    return W.origin_cycle(random.Random(0), W.IN_ORIGINS, start=KIND_OFFSET[kind] + (copy - 1) * per_copy)


MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
MONTHS_LONG = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")


def inr(paise: int, style: str = "plain") -> str:
    """Money with Indian digit grouping: plain 1,23,456.00; rs Rs. 1,23,456.00; slash 1,23,456/-."""
    whole, cents = divmod(paise, 100)
    head, text = divmod(whole, 1000)
    text = f"{text:03d}" if head else str(text)
    while head:
        head, part = divmod(head, 100)
        text = (f"{part:02d}" if head else str(part)) + "," + text
    if style == "slash":
        return text + "/-"
    text += f".{cents:02d}"
    return "Rs. " + text if style == "rs" else text


def paise(rng: random.Random, low: int, high: int, round_to: int = 1) -> int:
    """An amount in paise between `low` and `high` rupees, a multiple of `round_to` rupees (1 gives paise too)."""
    if round_to == 1:
        return rng.randint(low * 100, high * 100)
    return rng.randint(low // round_to, high // round_to) * round_to * 100


def day(d, style: str) -> str:
    """A date: dash 14-03-2026, slash 14/03/2026, mon 14-Mar-2026, dot 14.03.2026, long 14 March 2026, space 14 Mar 2026."""
    if style == "mon":
        return f"{d.day:02d}-{MONTHS[d.month - 1]}-{d.year}"
    if style == "long":
        return f"{d.day} {MONTHS_LONG[d.month - 1]} {d.year}"
    if style == "space":
        return f"{d.day:02d} {MONTHS[d.month - 1]} {d.year}"
    sep = {"dash": "-", "slash": "/", "dot": "."}[style]
    return f"{d.day:02d}{sep}{d.month:02d}{sep}{d.year}"


def words(rupees: int) -> str:
    """Rupees in words, Indian style: Twenty Five Thousand Four Hundred."""
    ones = "Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split()
    tens = "_ _ Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split()

    def small(n: int) -> str:
        out = []
        if n >= 100:
            out.append(ones[n // 100] + " Hundred")
            n %= 100
        if n >= 20:
            out.append(tens[n // 10] + ("" if n % 10 == 0 else " " + ones[n % 10]))
        elif n:
            out.append(ones[n])
        return " ".join(out)

    parts = []
    for name, size in (("Crore", 10**7), ("Lakh", 10**5), ("Thousand", 1000)):
        if rupees >= size:
            parts.append(small(rupees // size) + " " + name)
            rupees %= size
    if rupees or not parts:
        parts.append(small(rupees))
    return " ".join(parts)


class Sheet:
    """The document being written. `page` is the zero-based page the next plant lands on."""

    def __init__(self, doc: Doc, rng: random.Random):
        self.doc = doc
        self.rng = rng
        self.page = 0
        self._links: Counter[str] = Counter()
        self._by_value: dict[tuple[str, str], str] = {}  # (type, value) -> link id, for values with no identity of their own
        self._seen: dict[tuple[int, str], tuple] = {}  # (page, value) -> (type, link, role)

    def link(self, prefix: str) -> str:
        """A new link id, for one person, address, organisation or identifier of this document."""
        self._links[prefix] += 1
        return f"{prefix}:{self._links[prefix]}"

    def taken(self, value) -> bool:
        """Whether this printed value is already planted anywhere in the document."""
        value = " ".join(str(value).split())
        return any(seen == value for _, seen in self._seen)

    def fresh(self, make, tries: int = 50):
        """Call `make()` until it gives a value not yet planted in the document."""
        for _ in range(tries):
            value = make()
            if not self.taken(value):
                return value
        raise RuntimeError(f"{self.doc.doc_id}: no fresh value after {tries} tries")

    def put(self, type: str, value, slot: str, link_id: str | None = None, **tags) -> str:
        """Record one printed value on the current page; returns it escaped for HTML. With no link
        id, one printed value of a type keeps one link id through the document."""
        value = " ".join(str(value).split())
        if link_id is None:
            link_id = self._by_value.setdefault((type, value), self.link(type))
        what = (type, link_id, tags.get("role"))
        before = self._seen.setdefault((self.page, value), what)
        if before != what:
            raise RuntimeError(f"{self.doc.doc_id}: {value!r} on page {self.page} is planted as {before} and as {what} (slot {slot})")
        return esc(self.doc.plant(type, value, self.page, slot, link_id, **tags))

    def person(self, value: str, slot: str, link_id: str, origin: str, role: str) -> str:
        return self.put("person", value, slot, link_id, origin=origin, role=role)

    def org(self, value: str, slot: str, link_id: str, org_kind: str, role: str | None = None) -> str:
        return self.put("organisation", value, slot, link_id, org_kind=org_kind, role=role)

    def amount(self, value, slot: str, role: str | None = None) -> str:
        return self.put("amount", value, slot, role=role)

    def date(self, value, slot: str, role: str) -> str:
        return self.put("date", value, slot, role=role)

    def ref(self, value, slot: str, role: str) -> str:
        return self.put("reference-number", value, slot, role=role)

    def ident(self, ident, slot: str, link_id: str | None = None, form: str | None = None) -> str:
        """An identifier from the world (`Ident`), in its default form or the one named."""
        return self.put(ident.type, ident.form(form) if form else ident.value, slot, link_id)

    def address_full(self, value: str, slot: str, link_id: str) -> str:
        return self.put("address", value, slot, link_id, role="full")

    def address_lines(self, lines: list[str], slot: str, link_id: str) -> str:
        """An address printed as lines one under another: one plant, since it is one run of text."""
        self.put("address", " ".join(lines), slot, link_id, role="full")
        return "<br>".join(esc(line) for line in lines)

    def address_fields(self, fields: dict[str, str], slot: str, link_id: str) -> dict[str, str]:
        """An address printed one part to a field: one plant per part that is not empty."""
        return {part: (self.put("address", value, f"{slot}.{part}", link_id, role=f"part:{part}") if value else "") for part, value in fields.items()}


def page(body: str) -> str:
    return f'<section class="page">{body}<div class="specimen">{esc(SPECIMEN)}</div></section>'


def finish(doc: Doc, css: str, font: str, pages: list[str]) -> Doc:
    """Print the pages to the document's PDF, and fail if the print did not keep to them: the
    page count must match, and no text but the specimen line may run into the bottom margin or
    past the right edge (a page that overflowed its frame)."""
    markup = f'<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}body{{font-family:{FONTS[font]};}}{css}</style></head><body>{"".join(page(body) for body in pages)}</body></html>'
    render(markup, doc.pdf_path, "A4")
    with pymupdf.open(str(doc.pdf_path)) as printed:
        if len(printed) != len(pages):
            raise RuntimeError(f"{doc.doc_id}: printed {len(printed)} page(s), the template wrote {len(pages)}")
        for number, sheet in enumerate(printed):
            for x0, y0, x1, y1, text, *_ in sheet.get_text("words"):
                if (y1 > CONTENT_BOTTOM and text not in SPECIMEN) or x1 > CONTENT_RIGHT:
                    raise RuntimeError(f"{doc.doc_id}: page {number} overflows its frame at {text!r}")
    return doc
