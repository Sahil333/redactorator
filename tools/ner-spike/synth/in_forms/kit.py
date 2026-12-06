"""What the Indian official-page fillers share, on top of `synth.flatform`.

Positions come from the blank itself: printed labels (`flatform.label_rect`),
the ruled lines of character grids (`cells`), and the dotted leaders a value is
written on (`leaders`). Writing on a leader needs `check=False` in `Filler`,
because the dots are words of the form's print; `on_leader` first checks that
the value touches no print other than those dots.
"""

from __future__ import annotations

import pymupdf

from ..common import Doc, rng_for
from ..flatform import Collision, Filler, Overflow, blank_source

LICENCE = (
    "Blank reproduced under the Income Tax Department's copyright policy (free reproduction, "
    "accurately, source acknowledged: incometaxindia.gov.in); filled with made-up values"
)
FONTS = ("helv", "tiro", "cour")
DOTS = set("….·_")
SKIP = (Overflow, Collision)


def copy_number(doc_id: str) -> int:
    return int(doc_id.rsplit("-", 1)[1])


def new_doc(doc_id: str, kind: str, blank: str, seed: int, variant: str) -> Doc:
    return Doc(doc_id, kind, "IN", variant=variant, source=blank_source(blank, seed), licence=LICENCE, seed=seed)


def origins_for(seed: int, kind: str, copies: int, per_copy: int) -> list[list[str]]:
    """Name-origin groups for every person slot of every copy of a kind, spread evenly over the groups."""
    from .. import world as W

    tags = W.spread(rng_for(seed, kind, "origins"), W.IN_ORIGINS, copies * per_copy)
    return [tags[index * per_copy : (index + 1) * per_copy] for index in range(copies)]


def cells(page: pymupdf.Page, y: float, x0: float = 0, x1: float = 10_000, lo: float = 9, hi: float = 18) -> list[float]:
    """Centres of the character boxes of a grid row: the gaps between vertical ruled lines crossing `y`."""
    xs: list[float] = []
    for drawing in page.get_drawings():
        for item in drawing["items"]:
            if item[0] == "l" and abs(item[1].x - item[2].x) < 0.6:
                if min(item[1].y, item[2].y) <= y <= max(item[1].y, item[2].y):
                    xs.append(item[1].x)
            elif item[0] in ("re", "qu"):
                rect = item[1] if item[0] == "re" else item[1].rect
                if rect.y0 <= y <= rect.y1 and rect.height > 3:
                    xs += [(rect.x0 + rect.x1) / 2] if rect.width < 1.5 else [rect.x0, rect.x1]
    merged: list[float] = []
    for x in sorted(x for x in xs if x0 <= x <= x1):
        if not merged or x - merged[-1] >= 2:
            merged.append(x)
    return [(a + b) / 2 for a, b in zip(merged, merged[1:]) if lo <= b - a <= hi]


class Leader(pymupdf.Rect):
    """A leader's rectangle and the baseline its dots sit on."""

    baseline: float = 0.0


def leaders(page: pymupdf.Page, clip: pymupdf.Rect | None = None, min_width: float = 12) -> list[Leader]:
    """Runs of dots or underscores (spaces between dots allowed) in the form's print, top to bottom."""
    out = []
    for block in page.get_text("rawdict", clip=clip)["blocks"]:
        for line in block.get("lines", []):
            chars = [char for span in line["spans"] for char in span["chars"]]
            run: list[dict] = []
            for char in chars + [None]:
                if char is not None and (char["c"] in DOTS or (char["c"] == " " and run)):
                    run.append(char)
                    continue
                while run and run[-1]["c"] == " ":
                    run.pop()
                if run and sum(c["c"] in DOTS for c in run) >= 4:
                    rect = Leader(run[0]["bbox"][0], run[0]["bbox"][1], run[-1]["bbox"][2], run[0]["bbox"][3])
                    rect.baseline = run[0]["origin"][1]
                    if rect.width >= min_width:
                        out.append(rect)
                run = []
    return sorted(out, key=lambda rect: (round(rect.baseline), rect.x0))


def leader_near(page: pymupdf.Page, label: pymupdf.Rect, nth: int = 0, max_dx: float = 400) -> Leader:
    """The nth leader on the label's line that starts at or after the label's start."""
    hits = [r for r in leaders(page) if abs((r.y0 + r.y1) / 2 - (label.y0 + label.y1) / 2) < 4 and label.x0 - 2 <= r.x0 <= label.x0 + max_dx]
    if len(hits) <= nth:
        raise LookupError(f"no leader number {nth + 1} near {tuple(round(v) for v in label)} on page {page.number}")
    return hits[nth]


class Writer:
    """A Filler with the copy's font and case, and the extra ways of writing these forms need."""

    def __init__(self, doc: Doc, page: pymupdf.Page, page_index: int, font: str, upper: bool):
        self.f = Filler(doc, page, page_index)
        self.page = page
        self.font = font
        self.upper = upper
        self.words = [pymupdf.Rect(word[:4]) for word in page.get_text("words")]
        self.leader_list = leaders(page)

    def case(self, value: str) -> str:
        return value.upper() if self.upper else value

    def put(self, type: str, value: str, slot: str, link: str, x: float, baseline: float, width: float, size: float = 9, min_size: float = 6.5, **tags) -> str:
        return self.f.write(type, value, slot, link, x, baseline, width, font=self.font, size=size, min_size=min_size, **tags)

    def put_first(self, type: str, values: list[str], slot: str, link: str, x: float, baseline: float, width: float, size: float = 9, min_size: float = 6.5, **tags) -> str | None:
        """Write the first of `values` that fits; None when none does (the field stays empty)."""
        for value in dict.fromkeys(values):
            try:
                return self.put(type, value, slot, link, x, baseline, width, size, min_size, **tags)
            except SKIP:
                continue
        return None

    def text(self, value: str, x: float, baseline: float, width: float, size: float = 9, min_size: float = 6.5) -> pymupdf.Rect:
        return self.f.text(value, x, baseline, width, font=self.font, size=size, min_size=min_size)

    def lines(self, type: str, lines: list[str], slot: str, link: str, x: float, baseline: float, width: float, leading: float, size: float = 8, min_size: float = 6.5, **tags) -> str:
        """One planted value printed over several lines (a run of text in the page text)."""
        size = self.fit(lines, width, size, min_size)
        rects = [self.text(line, x, baseline + index * leading, width, size, size) for index, line in enumerate(lines)]
        union = rects[0]
        for rect in rects[1:]:
            union = union | rect
        return self.f.doc.plant(type, " ".join(lines), self.f.page_index, slot, link, rect=tuple(round(v, 2) for v in union), **tags)

    def fit(self, lines: list[str], width: float, size: float, min_size: float) -> float:
        while size > min_size and max(pymupdf.get_text_length(line, fontname=self.font, fontsize=size) for line in lines) > width:
            size -= 0.5
        if max(pymupdf.get_text_length(line, fontname=self.font, fontsize=size) for line in lines) > width:
            raise Overflow(f"{self.f.doc.doc_id}: {lines!r} do not fit {width:.0f} pt")
        return size

    def on_leader(self, type: str, value: str, slot: str, link: str, leader: Leader, *, extend_to: float | None = None, size: float = 8.5, min_size: float = 6.5, lift: float = 2.0, **tags) -> str:
        """Write on a dotted leader. The value may run past the leader's end up to `extend_to` (blank paper);
        it must touch no print but the leader's own dots, nor another value."""
        x1 = extend_to or leader.x1
        baseline = leader.baseline - lift
        value = " ".join(value.split())
        while size > min_size and pymupdf.get_text_length(value, fontname=self.font, fontsize=size) > x1 - leader.x0 - 1:
            size -= 0.5
        width = pymupdf.get_text_length(value, fontname=self.font, fontsize=size)
        if width > x1 - leader.x0 - 1:
            raise Overflow(f"{self.f.doc.doc_id}: {value!r} needs {width:.0f} pt on a leader of {x1 - leader.x0:.0f} pt")
        rect = pymupdf.Rect(leader.x0 + 1, baseline - 0.8 * size, leader.x0 + 1 + width, baseline + 0.2 * size)
        core = pymupdf.Rect(rect.x0 + 0.5, rect.y0 + 1, rect.x1 - 0.5, rect.y1 - 1)
        for word in self.words:
            if core.intersects(word) and not self._dots_only(word, core):
                raise Collision(f"{self.f.doc.doc_id}: {value!r} on a leader would touch the print at {tuple(round(v) for v in word)}")
        return self.f.write(type, value, slot, link, rect.x0, baseline, width + 0.5, font=self.font, size=size, min_size=size, check=False, **tags)

    def on_leader_first(self, type: str, values: list[str], slot: str, link: str, leader: pymupdf.Rect, **kw) -> str | None:
        for value in dict.fromkeys(values):
            try:
                return self.on_leader(type, value, slot, link, leader, **kw)
            except SKIP:
                continue
        return None

    def _dots_only(self, word: pymupdf.Rect, core: pymupdf.Rect) -> bool:
        """True when the part of a print word under `core` is only leader dots."""
        overlap = word & core
        return any((leader & overlap).width >= overlap.width - 0.6 and (leader & overlap).height > 0 for leader in self.leader_list)

    def boxes(self, type: str, value: str, slot: str, link: str, xs: list[float], baseline: float, size: float = 8.5, **tags) -> str:
        return self.f.write_boxes(type, value, slot, link, xs, baseline, font=self.font, size=size, **tags)


def fresh_copy(name: str, pages: list[int]) -> pymupdf.Document:
    """The blank's pages copied into a new document. Form 49A needs this: text drawn on its pages
    in place is lost when the file is saved (its pages' content arrays do not survive the save),
    while a copy keeps it."""
    from ..flatform import open_blank

    source = open_blank(name)
    document = pymupdf.open()
    for page in pages:
        document.insert_pdf(source, from_page=page, to_page=page)
    return document
