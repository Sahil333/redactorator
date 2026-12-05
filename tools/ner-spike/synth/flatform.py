"""Write onto an official blank: the helpers the form fillers share.

A blank is opened from the data folder and checked against its manifest hash.
`write` draws one value and records its plant with the rectangle it took. It
refuses to draw a value that is wider than the room given, or that would sit on
top of the form's own print or of a value already written, so a filled page
cannot hide a label behind text without the build failing.
"""

from __future__ import annotations

import json
from pathlib import Path

import pymupdf

from .common import SPIKE, Doc, data_dir, sha256_file


class Overflow(Exception):
    """A value does not fit the room it was given."""


class Collision(Exception):
    """A value would be drawn over the form's own print or over another value."""


def _manifest_hashes() -> dict[str, tuple[str, str]]:
    out = {}
    for name in ("manifest.json", "manifest-in.json"):
        manifest = json.loads((SPIKE / "blanks" / name).read_text())
        for entry in manifest["files"]:
            out[entry["path"]] = (manifest["folder"], entry["sha256"])
    return out


def blank_path(name: str) -> Path:
    folder, expected = _manifest_hashes()[name]
    path = data_dir() / folder / name
    actual = sha256_file(path)
    if actual != expected:
        raise RuntimeError(f"{name}: hash {actual} is not the manifest's {expected}")
    return path


def blank_source(name: str, seed: int) -> str:
    """The `source` line of a document filled on a blank."""
    _, sha = _manifest_hashes()[name]
    return f"blank {name} sha256 {sha}; filled by tools/ner-spike generator, seed {seed}"


def open_blank(name: str, pages: list[int] | None = None) -> pymupdf.Document:
    """The blank, or only the pages named (zero-based, in the order given)."""
    document = pymupdf.open(str(blank_path(name)))
    if pages is not None:
        document.select(pages)
    return document


def label_rect(page: pymupdf.Page, label: str, nth: int = 0, clip: pymupdf.Rect | None = None) -> pymupdf.Rect:
    """Where the form prints `label`: its nth hit, top to bottom then left to right."""
    hits = sorted(page.search_for(label, clip=clip), key=lambda rect: (round(rect.y0), rect.x0))
    if len(hits) <= nth:
        raise LookupError(f"label {label!r} found {len(hits)} time(s) on page {page.number}, wanted number {nth + 1}")
    return hits[nth]


class Filler:
    """Draws values on one page of a blank and records them as plants."""

    def __init__(self, doc: Doc, page: pymupdf.Page, page_index: int):
        self.doc = doc
        self.page = page
        self.page_index = page_index
        # The form's own print: every word box of the blank page, before anything is drawn.
        self._print = [pymupdf.Rect(word[:4]) for word in page.get_text("words")]
        self._written: list[pymupdf.Rect] = []

    def _check_free(self, rect: pymupdf.Rect, what: str) -> None:
        core = pymupdf.Rect(rect.x0 + 0.5, rect.y0 + 1.0, rect.x1 - 0.5, rect.y1 - 1.0)
        for other in self._print:
            if core.intersects(other):
                raise Collision(f"{self.doc.doc_id} page {self.page_index}: {what} at {tuple(round(v, 1) for v in rect)} is on the form's print at {tuple(round(v, 1) for v in other)}")
        for other in self._written:
            if core.intersects(other):
                raise Collision(f"{self.doc.doc_id} page {self.page_index}: {what} at {tuple(round(v, 1) for v in rect)} is on a value already written")

    def text(self, value: str, x: float, baseline: float, max_width: float, *, font: str = "helv", size: float = 9, min_size: float = 6.5, check: bool = True) -> pymupdf.Rect:
        """Draw text that is not a plant (an amount, a tick, a period). Returns the rectangle it took."""
        value = " ".join(str(value).split())
        while pymupdf.get_text_length(value, fontname=font, fontsize=size) > max_width and size > min_size:
            size -= 0.5
        width = pymupdf.get_text_length(value, fontname=font, fontsize=size)
        if width > max_width:
            raise Overflow(f"{self.doc.doc_id} page {self.page_index}: {value!r} needs {width:.0f} pt at {size} pt, room is {max_width:.0f} pt")
        rect = pymupdf.Rect(x, baseline - 0.8 * size, x + width, baseline + 0.2 * size)
        if check:
            self._check_free(rect, repr(value))
        self.page.insert_text((x, baseline), value, fontname=font, fontsize=size)
        self._written.append(rect)
        return rect

    def write(self, type: str, value: str, slot: str, link_id: str, x: float, baseline: float, max_width: float, *, font: str = "helv", size: float = 9, min_size: float = 6.5, check: bool = True, **tags) -> str:
        """Draw one planted value on one line and record it. Returns the value as printed."""
        rect = self.text(value, x, baseline, max_width, font=font, size=size, min_size=min_size, check=check)
        return self.doc.plant(type, value, self.page_index, slot, link_id, rect=tuple(round(v, 2) for v in rect), **tags)

    def write_boxes(self, type: str, value: str, slot: str, link_id: str, xs: list[float], baseline: float, *, font: str = "helv", size: float = 9, **tags) -> str:
        """Draw a value one character to a box (`xs` are the boxes' centres) and record it as `spaced`.
        A space in the value leaves a box empty. The value must fit the boxes given."""
        value = " ".join(str(value).split())
        if len(value) > len(xs):
            raise Overflow(f"{self.doc.doc_id} page {self.page_index}: {value!r} has {len(value)} characters, the form has {len(xs)} boxes")
        for char, centre in zip(value, xs):
            if char != " ":
                width = pymupdf.get_text_length(char, fontname=font, fontsize=size)
                self.page.insert_text((centre - width / 2, baseline), char, fontname=font, fontsize=size)
        rect = pymupdf.Rect(xs[0] - size / 2, baseline - 0.8 * size, xs[len(value) - 1] + size / 2, baseline + 0.2 * size)
        self._written.append(rect)
        return self.doc.plant(type, value, self.page_index, slot, link_id, rect=tuple(round(v, 2) for v in rect), spaced=True, **tags)


def render_png(pdf_path: Path, page_index: int, png_path: Path, zoom: float = 2.0, clip: tuple[float, float, float, float] | None = None) -> Path:
    """A picture of one page (or of part of it), for looking at a filled form. PNGs go to a scratch folder, never the repo."""
    with pymupdf.open(str(pdf_path)) as document:
        pixmap = document[page_index].get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=pymupdf.Rect(clip) if clip else None)
        png_path.parent.mkdir(parents=True, exist_ok=True)
        pixmap.save(str(png_path))
    return png_path
