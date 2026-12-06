"""What the extra Indian forms share: one copy being filled, its font and case, and
an even spread of name-origin groups over all the copies.

Copy 01 of each form is in mixed case with honorifics; copy 02 is in capitals
with "S/o" lines and some optional fields left empty. The font differs per
copy and per form (helv, tiro, cour).
"""

from __future__ import annotations

import pymupdf

from .. import world as W
from ..common import Doc, rng_for, save_pdf
from ..flatform import Filler, Overflow, blank_source, open_blank

KINDS = ("form16a", "form60", "form12bb", "form3ca", "form131", "form121", "form97", "form124", "form26")
FONTS = ("helv", "tiro", "cour")
LICENCE = (
    "Reproduced from the Income Tax Department's notified form under its copyright policy "
    "(free reproduction, accurately, source acknowledged: incometaxindia.gov.in); filled with made-up values"
)
PERSONS_PER_COPY = 4  # how far the origin cycle moves from one copy to the next


class Copy:
    """One copy of one form being filled."""

    def __init__(self, doc_id: str, seed: int, kind: str, blank: str, pages: list[int] | None):
        self.n = int(doc_id.rsplit("-", 1)[1])
        self.caps = self.n % 2 == 0
        index = KINDS.index(kind)
        self.font = FONTS[(index + self.n) % len(FONTS)]
        self.rng = rng_for(seed, doc_id)
        # Every copy of every extra form takes the next few groups in turn, so the groups are spread evenly.
        self._origin = (index * 2 + self.n - 1) * PERSONS_PER_COPY
        self.pdf = open_blank(blank, pages)
        variant = f"{'capitals' if self.caps else 'mixed case'}, font {self.font}, pages {pages if pages is not None else 'all'}"
        self.doc = Doc(doc_id, kind, "IN", variant=variant, source=blank_source(blank, seed), licence=LICENCE, seed=seed)
        self._fillers: dict[int, Filler] = {}

    # ---- made-up values

    def origin(self) -> str:
        tag = W.IN_ORIGINS[self._origin % len(W.IN_ORIGINS)]
        self._origin += 1
        return tag

    def person(self, **kw) -> W.Person:
        return W.in_person(self.rng, origin=self.origin(), **kw)

    def c(self, text: str) -> str:
        """The copy's case."""
        return text.upper() if self.caps else text

    def name(self, person: W.Person, titled: bool = True) -> str:
        """How this copy prints a person's name: with the honorific in copy 01, in capitals in copy 02."""
        if self.caps:
            return person.upper
        return person.titled if titled else person.full

    # ---- writing

    def page(self, index: int) -> Filler:
        if index not in self._fillers:
            self._fillers[index] = Filler(self.doc, self.pdf[index], index)
        return self._fillers[index]

    def w(self, page: int, type: str, value: str, slot: str, link_id: str, x: float, baseline: float, max_width: float, *, size: float = 9, min_size: float = 6.5, check: bool = True, **tags) -> str:
        return self.page(page).write(type, value, slot, link_id, x, baseline, max_width, font=self.font, size=size, min_size=min_size, check=check, **tags)

    def t(self, page: int, value: str, x: float, baseline: float, max_width: float, *, size: float = 9, min_size: float = 6.5, check: bool = True) -> pymupdf.Rect:
        """Text that is not a plant (a tick, a fixed word)."""
        return self.page(page).text(value, x, baseline, max_width, font=self.font, size=size, min_size=min_size, check=check)

    def boxes(self, page: int, type: str, value: str, slot: str, link_id: str, xs: list[float], baseline: float, *, size: float = 9, **tags) -> str:
        return self.page(page).write_boxes(type, value, slot, link_id, xs, baseline, font=self.font, size=size, **tags)

    def wrap(self, value: str, max_width: float, lines: int, size: float, min_size: float) -> tuple[list[str], float]:
        """Split a value at spaces into at most `lines` lines that fit `max_width`, shrinking the type if needed."""
        words = value.split()
        while True:
            out: list[str] = []
            for word in words:
                trial = f"{out[-1]} {word}" if out else word
                if out and pymupdf.get_text_length(trial, fontname=self.font, fontsize=size) <= max_width:
                    out[-1] = trial
                else:
                    out.append(word)
            if len(out) <= lines and all(pymupdf.get_text_length(line, fontname=self.font, fontsize=size) <= max_width for line in out):
                return out, size
            if size - 0.5 < min_size:
                raise Overflow(f"{self.doc.doc_id}: {value!r} does not fit {lines} line(s) of {max_width:.0f} pt at {min_size} pt")
            size -= 0.5

    def lines(self, page: int, type: str, value: str, slot: str, link_id: str, x: float, baseline: float, max_width: float, *, lines: int = 2, pitch: float | None = None, size: float = 9, min_size: float = 6, check: bool = True, **tags) -> str:
        """One planted value written over up to `lines` lines, one run in the page text."""
        parts, size = self.wrap(value, max_width, lines, size, min_size)
        pitch = pitch or size * 1.1
        rect = pymupdf.Rect()
        for number, part in enumerate(parts):
            line = self.page(page).text(part, x, baseline + number * pitch, max_width, font=self.font, size=size, min_size=size, check=check)
            rect = line if rect.is_empty else rect | line
        return self.doc.plant(type, " ".join(parts), page, slot, link_id, rect=tuple(round(v, 2) for v in rect), **tags)

    def fits(self, value: str, max_width: float, lines: int, size: float, min_size: float) -> bool:
        try:
            self.wrap(value, max_width, lines, size, min_size)
            return True
        except Overflow:
            return False

    def address(self, max_width: float, lines: int = 1, size: float = 8, min_size: float = 6, **kw):
        """A made-up Indian address whose whole line fits the room given (a few draws at most)."""
        for _ in range(40):
            address = W.in_address(self.rng, **kw)
            if self.fits(self.c(address.one_line), max_width, lines, size, min_size):
                return address
        raise Overflow(f"{self.doc.doc_id}: no address fits {lines} line(s) of {max_width:.0f} pt")

    def save(self) -> Doc:
        save_pdf(self.pdf, self.doc.pdf_path)
        self.pdf.close()
        return self.doc


def vlines(page: pymupdf.Page, y: float, x0: float, x1: float) -> list[float]:
    """The x of every vertical rule crossing height `y` between x0 and x1: the walls of a row of character boxes."""
    xs: set[float] = set()
    for drawing in page.get_drawings():
        for item in drawing["items"]:
            if item[0] == "l":
                a, b = item[1], item[2]
                if abs(a.x - b.x) < 0.5 and x0 <= a.x <= x1 and min(a.y, b.y) <= y <= max(a.y, b.y):
                    xs.add(round(a.x, 1))
            elif item[0] == "re":
                r = item[1]
                if r.width < 1.5 and x0 <= r.x0 <= x1 and r.y0 <= y <= r.y1:
                    xs.add(round((r.x0 + r.x1) / 2, 1))
                elif r.width >= 1.5 and r.y0 <= y <= r.y1:
                    for edge in (r.x0, r.x1):
                        if x0 <= edge <= x1:
                            xs.add(round(edge, 1))
    merged: list[float] = []
    for x in sorted(xs):
        if not merged or x - merged[-1] > 2:
            merged.append(x)
    return merged


def centres(walls: list[float]) -> list[float]:
    return [(a + b) / 2 for a, b in zip(walls, walls[1:])]


def cells(page: pymupdf.Page, y0: float, y1: float) -> list[pymupdf.Rect]:
    """The tinted input cells (the 1962 forms shade them) whose top is between y0 and y1, left to right.
    A cell drawn twice (an outer and an inner fill) is given once, as the outer one."""
    found = []
    for drawing in page.get_drawings():
        fill = drawing.get("fill")
        rect = drawing["rect"]
        if fill and fill not in ((1.0, 1.0, 1.0), (0.0, 0.0, 0.0)) and rect.width > 3 and rect.height > 3 and y0 <= rect.y0 <= y1:
            found.append(rect)
    out: list[pymupdf.Rect] = []
    for rect in sorted(found, key=lambda r: (-r.width, r.x0)):
        if not any(abs(rect.y0 - o.y0) < 1 and o.x0 - 2.5 <= rect.x0 and rect.x1 <= o.x1 + 2.5 for o in out):
            out.append(rect)
    return sorted(out, key=lambda r: (round(r.y0), r.x0))


def initials(name: str) -> str:
    """Every word but the last as an initial: "Venkata Subba Rao Gudipati" -> "V. S. R. Gudipati"."""
    words = name.split()
    return " ".join([word[0] + "." for word in words[:-1]] + words[-1:])


def money(rupees: float, style: str = "plain") -> str:
    """An amount in Indian digit grouping, as the world's values print it."""
    return W.money(round(rupees * 100), "IN").form(style)


def day(when, style: str = "in_slash") -> str:
    return W.when(when, "IN").form(style)
