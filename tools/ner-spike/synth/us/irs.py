"""Fill the AcroForm fields of an IRS blank with made-up values, then flatten.

Each value is set as its field's value, so the field lays it out itself (its
own font, size, alignment, comb cells and lines); `bake()` then turns every
field into ordinary page content. The AcroForm with its XFA layer, the
metadata, the document scripts and the structure tree are removed, so the
saved page has no form field left.

What protects the picture: before a value is set it is measured at the field's
own font and size (the IRS fields have fixed sizes, none shrinks) and a comb
value is checked against the field's cells; a value that would not fit fails
the build. After baking, every word the fields added must lie inside a field
rectangle and off the form's own print, or the build fails.

Field names are opaque (`f1_14`); each form's module maps them to meanings,
read from the tooltips in the blank's XFA template (`<speak>`), since the
AcroForm widgets carry no `TU`.
"""

from __future__ import annotations

import dataclasses

import pymupdf

from ..common import Doc, rng_for, save_pdf
from ..flatform import Collision, Overflow, blank_source, open_blank

LICENCE = "IRS form, a work of the US government, free to copy; filled with made-up values; no real person"
LINE = 1.16  # line height of a multi-line field in font sizes, with room: 1.12 measured on a baked fw9.pdf, and three 10 pt lines clip in 36 pt


@dataclasses.dataclass
class Field:
    page: int
    xref: int
    name: str
    rect: pymupdf.Rect
    maxlen: int
    comb: bool
    multiline: bool
    font: str  # the base-14 font that measures the field's font
    size: float


class IrsForm:
    """One document filled on an IRS blank. `pages` are the blank's zero-based pages kept, in order."""

    def __init__(self, doc_id: str, kind: str, blank: str, pages: list[int], seed: int):
        self.rng = rng_for(seed, doc_id)
        self.copy = int(doc_id.rsplit("-", 1)[1])
        self.upper = self.copy % 3 == 0  # every third copy typed in capitals
        self.doc = Doc(doc_id, kind, "US", variant=f"caps={'yes' if self.upper else 'no'}", source=blank_source(blank, seed), licence=LICENCE, seed=seed)
        self.pdf = open_blank(blank, pages)
        self.fields: dict[tuple[int, str], list[Field]] = {}
        self.print_words: list[list[tuple]] = []
        for index, page in enumerate(self.pdf):
            self.print_words.append([tuple(word[:5]) for word in page.get_text("words")])
            for widget in page.widgets():
                name = widget.field_name.split(".")[-1]
                font = "hebo" if "Bold" in (widget.text_font or "") else "helv"
                field = Field(index, widget.xref, name, pymupdf.Rect(widget.rect), widget.text_maxlen or 0, bool(widget.field_flags & (1 << 24)), bool(widget.field_flags & 4096), font, widget.text_fontsize or 9.0)
                self.fields.setdefault((index, name), []).append(field)
        self.filled: list[Field] = []
        self.pages = list(self.pdf)  # a widget must stay bound to a live page object

    def case(self, value: str) -> str:
        return value.upper() if self.upper else value

    def field(self, page: int, name: str, nth: int = 0) -> Field:
        """A field by its short name; `nth` picks among widgets that share one name (check boxes of one group)."""
        return self.fields[(page, name if "[" in name else f"{name}[0]")][nth]

    def _set(self, field: Field, value) -> None:
        widget = self.pages[field.page].load_widget(field.xref)
        widget.field_value = value
        widget.update()
        self.filled.append(field)

    def _check_width(self, field: Field, line: str) -> None:
        width = pymupdf.get_text_length(line, fontname=field.font, fontsize=field.size)
        if width > field.rect.width - 4:
            raise Overflow(f"{self.doc.doc_id}: {line!r} needs {width:.0f} pt at {field.size} pt, field {field.name} has {field.rect.width - 4:.0f}")

    def fits(self, page: int, name: str, *values: str) -> bool:
        """Whether every value fits the field on one line, at the field's own font and size."""
        field = self.field(page, name)
        return all(pymupdf.get_text_length(self.case(" ".join(str(v).split())), fontname=field.font, fontsize=field.size) <= field.rect.width - 4 for v in values)

    def pick(self, page: int, name: str, make, texts, tries: int = 60):
        """Draw `make()` until every string of `texts(drawn)` fits the field. The IRS fields have fixed
        font sizes, so a long name or address is drawn again instead of being shrunk."""
        for _ in range(tries):
            drawn = make()
            if self.fits(page, name, *texts(drawn)):
                return drawn
        raise Overflow(f"{self.doc.doc_id}: nothing drawn in {tries} tries fits field {name}")

    def _rect(self, field: Field) -> tuple:
        return tuple(round(v, 2) for v in field.rect)

    def put(self, page: int, name: str, type: str, value, slot: str, link: str, *, case: bool = True, **tags) -> str:
        """One planted value as the whole value of a one-line field."""
        if isinstance(value, list):  # spellings, longest first: the first that fits
            value = next((v for v in value if self.fits(page, name, v)), value[-1])
        value = " ".join(str(value).split())
        value = self.case(value) if case else value
        field = self.field(page, name)
        if field.comb:
            return self.comb(page, name, type, value, slot, link, **tags)
        self._check_width(field, value)
        self._set(field, value)
        return self.doc.plant(type, value, page, slot, link, rect=self._rect(field), **tags)

    def amount(self, page: int, name: str, value: str, role: str, link: str | None = None) -> str:
        return self.put(page, name, "amount", value, role, link or f"amount:{value}", case=False, role=role)

    def lines(self, page: int, name: str, items: list[tuple], *, blank_lines: int = 0) -> None:
        """Several planted values in one multi-line field, a line break between printed lines. Each item is
        (type, [printed lines], slot, link, tags): one plant, which may run over several lines.
        `blank_lines` empty lines first keep the text below a label printed inside the field's box."""
        field = self.field(page, name)
        items = [(type, [" ".join(self.case(line).split()) for line in printed], slot, link, tags) for type, printed, slot, link, tags in items]
        printed_lines = [line for _, printed, _, _, _ in items for line in printed]
        for line in printed_lines:
            self._check_width(field, line)
        height = (len(printed_lines) + blank_lines) * field.size * LINE + 3
        if height > field.rect.height:
            raise Overflow(f"{self.doc.doc_id}: {len(printed_lines)} lines need {height:.0f} pt, field {name} has {field.rect.height:.0f}")
        self._set(field, "\n" * blank_lines + "\n".join(printed_lines))
        for type, printed, slot, link, tags in items:
            self.doc.plant(type, " ".join(printed), page, slot, link, rect=self._rect(field), **tags)

    def comb(self, page: int, name: str, type: str, value: str, slot: str, link: str, **tags) -> str:
        """A value in a comb field, one character to a cell."""
        field = self.field(page, name)
        if len(value) > field.maxlen:
            raise Overflow(f"{self.doc.doc_id}: {value!r} has {len(value)} characters, comb {name} has {field.maxlen}")
        self._set(field, value)
        return self.doc.plant(type, value, page, slot, link, rect=self._rect(field), spaced=True, **tags)

    def combs(self, page: int, names: list[str], type: str, value: str, slot: str, link: str, **tags) -> str:
        """One value over several comb fields in a row (an SSN as 3, 2 and 4 cells): one plant."""
        fields = [self.field(page, name) for name in names]
        if len(value) != sum(field.maxlen for field in fields):
            raise Overflow(f"{self.doc.doc_id}: {value!r} does not fill combs {names}")
        start = 0
        for field in fields:
            self._set(field, value[start : start + field.maxlen])
            start += field.maxlen
        union = fields[0].rect
        for field in fields[1:]:
            union = union | field.rect
        return self.doc.plant(type, value, page, slot, link, rect=tuple(round(v, 2) for v in union), spaced=True, **tags)

    def text(self, page: int, name: str, value: str) -> None:
        """A value that is not planted: a code letter."""
        field = self.field(page, name)
        self._check_width(field, value)
        self._set(field, value)

    def tick(self, page: int, name: str, nth: int = 0) -> None:
        field = self.field(page, name, nth)
        widget = self.pages[field.page].load_widget(field.xref)
        widget.field_value = widget.on_state()
        widget.update()
        self.filled.append(field)

    def _check_baked(self) -> None:
        """Every word the fields added lies inside a filled field and off the form's own print."""
        for index, page in enumerate(self.pdf):
            before = self.print_words[index]
            known = set(before)
            rects = [field.rect for field in self.filled if field.page == index]
            for word in page.get_text("words"):
                if tuple(word[:5]) in known:
                    continue
                box = pymupdf.Rect(word[:4])
                if not any(pymupdf.Rect(r.x0 - 1, r.y0 - 3, r.x1 + 1, r.y1 + 3).contains(box) for r in rects):
                    raise Overflow(f"{self.doc.doc_id} page {index}: {word[4]!r} at {tuple(round(v) for v in box)} is outside every filled field")
                core = pymupdf.Rect(box.x0 + 0.5, box.y0 + 2, box.x1 - 0.5, box.y1 - 2)  # a word box runs past its glyphs
                for other in before:
                    if core.intersects(pymupdf.Rect(other[:4])):
                        raise Collision(f"{self.doc.doc_id} page {index}: {word[4]!r} lies on the form's print {other[4]!r}")

    def save(self) -> Doc:
        self.pdf.bake()
        self._check_baked()
        catalog = self.pdf.pdf_catalog()
        # The structure tree goes too: it still points at the widgets, which would keep them in the file.
        for key in ("AcroForm", "Names", "OpenAction", "AA", "Perms", "Metadata", "StructTreeRoot", "MarkInfo"):
            self.pdf.xref_set_key(catalog, key, "null")
        save_pdf(self.pdf, self.doc.pdf_path)
        self.pdf.close()
        return self.doc
