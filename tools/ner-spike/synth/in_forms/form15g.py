"""Form 15G (1962 rules) on the official page: a declarant under sixty asks the
bank paying interest not to deduct tax.

Pages kept: form-15G-rules-1962.pdf pages 1-2 (Part I with the declaration,
Part II with the first notes); page 3, the rest of the notes, is dropped.

This blank stores its printed text as glyph codes, so no label can be searched
as text. Every position below was read from a picture of the blank: the ink
of each cell's label measured on a 4x render, and the dotted leaders found as
runs of ink that sit only on the line's baseline. Each value is checked
against that picture before it is drawn: a field must be free of ink, a leader
may hold only its dots. The cells of this form are as tall as their labels, so
a value fits only where the label leaves room on its line; a field with no
room stays empty (see `ROOMLESS`).
"""

from __future__ import annotations

import datetime

import pymupdf

from .. import world as W
from ..common import Doc, rng_for, save_pdf
from ..flatform import Collision, Overflow, open_blank
from .kit import FONTS, Writer, copy_number, new_doc, origins_for

KIND, BLANK = "form15g", "form-15G-rules-1962.pdf"
ZOOM = 4

# (x0, x1, baseline) in points: the room a label leaves in its cell.
PART_I = {
    "name": (135, 211, 118.8), "pan": (294, 388, 118.5), "status": (66, 104, 131), "previous-year": (183, 274, 131),
    "residential-status": (347, 388, 131),
    "flat": (107, 123, 152.6), "premises": (192, 213, 152.6), "road": (288, 308.5, 152.6), "area": (368, 388.5, 152.6),
    "town": (106, 123, 165.8), "state": (156, 213, 165.8), "pin": (246, 308.5, 165.8), "email": (347, 388.5, 165.8),
    "phone": (33, 141, 203), "assessed-year": (307, 388, 203), "estimated-income": (62, 213, 222.5),
    "row-sl": (33, 50, 311.5), "row-account": (54, 164, 311.5), "row-nature": (168, 232, 311.5), "row-section": (237, 319, 311.5),
    "row-amount": (324, 388, 311.5),
}  # fmt: skip
# Dotted leaders: (x0, x1, baseline of the dots).
LEADERS_I = {
    "declarant": (56, 172, 369.2), "year-ending": (332, 388.5, 430.5), "assessment-year": (157, 206, 440.5),
    "year-ending-2": (270, 325, 461), "assessment-year-2": (97, 152, 471.2), "place": (56, 129, 503.2), "date": (54, 127, 516.5),
}  # fmt: skip
TICK_YES, TICK_NO = (304.5, 190.6), (336.5, 190.6)
PART_II = {
    "payer": (184, 226, 85.5), "uin": (329, 388, 85.5), "address": (118, 226, 108.8), "tan": (230, 388, 108.8),
    "email": (64, 114, 121), "received": (33, 200, 160), "paid": (204, 388, 160),
}  # fmt: skip
LEADERS_II = {"place": (56, 134, 186), "date": (53, 131, 199.3)}
# Fields whose label fills its cell: nothing is written in them.
ROOMLESS = ("Part II 3: PAN of the payer", "Part II 7: telephone", "Part II 8: amount of income paid", "Part I 17: forms filed")


class Picture:
    """The blank page as a picture, to check where ink is before drawing."""

    def __init__(self, page: pymupdf.Page):
        pixmap = page.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM), colorspace=pymupdf.csGRAY)
        self.width, self.samples = pixmap.width, pixmap.samples

    def ink_rows(self, rect: pymupdf.Rect) -> list[float]:
        rows = []
        for y in range(int(rect.y0 * ZOOM), int(rect.y1 * ZOOM)):
            if any(self.samples[y * self.width + x] < 150 for x in range(int(rect.x0 * ZOOM), int(rect.x1 * ZOOM))):
                rows.append(y / ZOOM)
        return rows


class Glyphless:
    """Writes on a page whose print cannot be searched, checking each value against the picture."""

    def __init__(self, doc: Doc, page: pymupdf.Page, index: int, font: str, upper: bool):
        self.picture = Picture(page)
        self.w = Writer(doc, page, index, font, upper)
        self.font = font

    def size_for(self, value: str, width: float, size: float, min_size: float) -> float:
        while size > min_size and pymupdf.get_text_length(value, fontname=self.font, fontsize=size) > width:
            size -= 0.5
        if pymupdf.get_text_length(value, fontname=self.font, fontsize=size) > width:
            raise Overflow(f"{value!r} does not fit {width:.0f} pt")
        return size

    def field(self, type: str, value: str, slot: str, link: str, room: tuple[float, float, float], size: float = 8, min_size: float = 6, **tags) -> str:
        x0, x1, baseline = room
        size = self.size_for(value, x1 - x0 - 1, size, min_size)
        width = pymupdf.get_text_length(value, fontname=self.font, fontsize=size)
        core = pymupdf.Rect(x0 + 0.5, baseline - 0.8 * size + 1, x0 + width, baseline + 0.2 * size - 0.5)
        if self.picture.ink_rows(core):
            raise Collision(f"{value!r} at {tuple(round(v) for v in core)} would sit on the form's print")
        # The glyph-coded print has word boxes that do not match its ink, so the picture is the check here.
        return self.w.f.write(type, value, slot, link, x0, baseline, width + 0.5, font=self.font, size=size, min_size=size, check=False, **tags)

    def leader(self, type: str, value: str, slot: str, link: str, room: tuple[float, float, float], size: float = 7.5, **tags) -> str:
        x0, x1, dots = room
        size = self.size_for(value, x1 - x0 - 1, size, 6)
        width = pymupdf.get_text_length(value, fontname=self.font, fontsize=size)
        baseline = dots - 2
        core = pymupdf.Rect(x0 + 0.5, baseline - 0.8 * size, x0 + width, dots - 1.2)
        if self.picture.ink_rows(core):
            raise Collision(f"{value!r} on a leader at {tuple(round(v) for v in core)} would touch print other than its dots")
        return self.w.f.write(type, value, slot, link, x0, baseline, width + 0.5, font=self.font, size=size, min_size=size, check=False, **tags)

    def first(self, type: str, values: list[str], slot: str, link: str, room, **kw) -> str | None:
        for value in dict.fromkeys(values):
            try:
                return self.field(type, value, slot, link, room, **kw)
            except (Overflow, Collision):
                continue
        return None

    def text(self, value: str, x: float, baseline: float, size: float = 8) -> None:
        width = pymupdf.get_text_length(value, fontname=self.font, fontsize=size)
        if self.picture.ink_rows(pymupdf.Rect(x + 0.5, baseline - 0.8 * size + 1, x + width, baseline + 0.2 * size - 0.5)):
            raise Collision(f"{value!r} would sit on the form's print")
        self.w.f.text(value, x, baseline, width + 0.5, font=self.font, size=size, min_size=size, check=False)


def make(doc_id: str, seed: int) -> Doc:
    copy = copy_number(doc_id)
    rng = rng_for(seed, doc_id)
    origin = origins_for(seed, KIND, 2, 1)[copy - 1][0]
    font, upper = FONTS[copy % 3], copy == 1
    doc = new_doc(doc_id, KIND, BLANK, seed, f"glyph-coded print, {font}{', capitals' if upper else ''}")
    document = open_blank(BLANK, [0, 1])
    case = (lambda s: s.upper()) if upper else (lambda s: s)
    person = W.in_person(rng, origin=origin, age=(26, 59))
    address = W.in_address(rng, length="short", origin=origin)
    bank = W.bank(rng, "IN")
    while pymupdf.get_text_length(bank.name, fontname=font, fontsize=6) > 40:
        bank = W.bank(rng, "IN")
    branch = W.in_address(rng, length="short", state=address.state)
    while pymupdf.get_text_length(case(branch.one_line), fontname=font, fontsize=6) > 106:
        branch = W.in_address(rng, length="short", state=address.state)
    style = rng.choice(["in_slash", "in_dash"])
    fy = W.tax_year(2026, "IN")
    income = W.amount(rng, 20_000, 1_80_000, "IN").form("plain")
    received = datetime.date(2026, 4, rng.randint(2, 28))

    g = Glyphless(doc, document[0], 0, font, upper)
    spellings = [person.full, person.initials_form, person.expanded]
    name = g.first("person", [case(s) for s in spellings], "declarant-name", "person:1", PART_I["name"], origin=origin, role="declarant")
    g.field("in-pan", W.pan_for(rng, person).value, "declarant-pan", "pan:1", PART_I["pan"])
    g.field("status", "Individual", "status", "status:1", PART_I["status"], role="entity")
    g.field("date", fy.form("fy"), "previous-year", "date:py", PART_I["previous-year"], role="tax-year")
    g.field("status", "Resident", "residential-status", "status:2", PART_I["residential-status"], role="residential")
    for part, value in address.fields().items():
        if value:
            g.first("address", [case(value)], f"address-{part}", "address:1", PART_I[part], min_size=5.5, role=f"part:{part}")
    g.first("email", [W.email(rng, person=person).value], "declarant-email", "email:1", PART_I["email"], min_size=5.5)
    g.field("phone", W.in_phone(rng).form("plain"), "declarant-mobile", "phone:1", PART_I["phone"])
    assessed = copy == 2
    g.text("X", *(TICK_YES if assessed else TICK_NO), size=8)
    if assessed:
        g.field("date", W.tax_year(2024, "IN").form("ay"), "last-assessed", "date:last-ay", PART_I["assessed-year"], role="tax-year")
    g.field("amount", income, "estimated-income", "amount:income", PART_I["estimated-income"], role="interest")
    g.text("1", PART_I["row-sl"][0] + 4, PART_I["row-sl"][2])
    g.field("in-bank-account", W.in_account(rng, bank).value, "investment-number", "account:1", PART_I["row-account"])
    g.text("Interest", PART_I["row-nature"][0] + 2, PART_I["row-nature"][2])
    g.text("194A", PART_I["row-section"][0] + 2, PART_I["row-section"][2])
    g.field("amount", income, "income-amount", "amount:income", PART_I["row-amount"], role="interest")
    if name:
        g.leader("person", name, "declaration-name", "person:1", LEADERS_I["declarant"], origin=origin, role="declarant")
    g.leader("date", "31-03-2027", "year-ending", "date:py-end", LEADERS_I["year-ending"], role="period-end")
    g.leader("date", fy.form("ay"), "assessment-year", "date:ay", LEADERS_I["assessment-year"], role="tax-year")
    g.leader("date", "31-03-2027", "year-ending-2", "date:py-end", LEADERS_I["year-ending-2"], role="period-end")
    g.leader("date", fy.form("ay"), "assessment-year-2", "date:ay", LEADERS_I["assessment-year-2"], role="tax-year")
    g.leader("address", case(address.town), "place", "address:1", LEADERS_I["place"], role="part:place")
    g.leader("date", W.when(received, "IN").form(style), "signed-on", "date:signed", LEADERS_I["date"], role="signature")

    g = Glyphless(doc, document[1], 1, font, upper)
    g.field("organisation", bank.name, "payer-name", "org:1", PART_II["payer"], org_kind="bank")
    g.field("reference-number", f"{rng.randint(1, 9)}{rng.randint(10**5, 10**6 - 1)}", "unique-identification-no", "ref:uin", PART_II["uin"], role="declaration-uin")
    g.field("address", case(branch.one_line), "payer-address", "address:2", PART_II["address"], role="full")
    g.field("in-tan", W.tan(rng, name=bank.name, city=rng.choice(W.TAN_CITIES)).value, "payer-tan", "tan:1", PART_II["tan"], size=7.5)
    g.first("email", [W.email(rng, org=bank).value], "payer-email", "email:2", PART_II["email"], min_size=5.5)
    g.field("date", W.when(received, "IN").form("in_slash"), "received-on", "date:received", PART_II["received"], role="received")
    paid = datetime.date(2026, rng.choice([6, 9, 12]), 30)
    g.field("date", W.when(paid, "IN").form("in_slash"), "paid-on", "date:paid", PART_II["paid"], role="credited")
    g.leader("address", case(branch.town), "payer-place", "address:2", LEADERS_II["place"], role="part:place")
    g.leader("date", W.when(received, "IN").form(style), "payer-signed-on", "date:payer-signed", LEADERS_II["date"], role="signature")
    save_pdf(document, doc.pdf_path)
    return doc
