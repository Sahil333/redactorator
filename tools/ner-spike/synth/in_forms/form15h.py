"""Form 15H (1962 rules) on the official page: a declarant of sixty or more asks
the bank paying interest not to deduct tax.

Pages kept: form-15H-rules-1962.pdf pages 1-3 (Part I, the declaration, Part II
and the first notes); page 4, the rest of the notes, is dropped. The entry
fields are the form's own yellow boxes, found from the labels above them.
"""

from __future__ import annotations

import datetime

import pymupdf

from .. import world as W
from ..common import Doc, rng_for, save_pdf
from ..flatform import Overflow, label_rect, open_blank
from .kit import FONTS, Writer, copy_number, new_doc, origins_for

KIND, BLANK = "form15h", "form-15H-rules-1962.pdf"
YELLOW = (1.0, 1.0, 0.78)


def boxes(page: pymupdf.Page) -> list[pymupdf.Rect]:
    """The yellow entry boxes (the inner of each nested pair), top to bottom, left to right."""
    out = []
    for drawing in page.get_drawings():
        fill = drawing.get("fill")
        if fill and tuple(round(c, 2) for c in fill) == YELLOW and drawing["rect"].width > 8:
            out.append(pymupdf.Rect(drawing["rect"]))
    inner = [r for r in out if not any(o != r and r.contains(o) for o in out)]
    return sorted(inner, key=lambda r: (round(r.y0), r.x0))


def box_under(page_boxes: list[pymupdf.Rect], label: pymupdf.Rect) -> pymupdf.Rect:
    """The entry box below a label: the nearest box underneath whose left edge is at the label's."""
    below = [b for b in page_boxes if b.y0 >= label.y0 and abs(b.x0 - label.x0) < 3]
    if not below:
        raise LookupError(f"no entry box under {tuple(round(v) for v in label)}")
    return min(below, key=lambda b: b.y0)


def make(doc_id: str, seed: int) -> Doc:
    copy = copy_number(doc_id)
    rng = rng_for(seed, doc_id)
    origin = origins_for(seed, KIND, 2, 1)[copy - 1][0]
    font, upper = FONTS[(copy + 1) % 3], copy == 2
    doc = new_doc(doc_id, KIND, BLANK, seed, f"{font}{', capitals' if upper else ''}")
    document = open_blank(BLANK, [0, 1, 2])

    person = W.in_person(rng, origin=origin, age=(61, 84))
    address = W.in_address(rng, length="long" if copy == 1 else None, origin=origin)
    bank = W.bank(rng, "IN")
    branch = W.in_address(rng, length="short", state=address.state)
    case = (lambda s: s.upper()) if upper else (lambda s: s)
    style = rng.choice(["in_slash", "in_dash"])
    fy = W.tax_year(2026, "IN")  # the year of the declaration: FY 2026-27
    income = W.amount(rng, 40_000, 2_40_000, "IN").form("plain")
    total = W.amount(rng, 2_60_000, 4_90_000, "IN").form("plain")
    received = datetime.date(2026, 4, rng.randint(2, 28))
    signed = W.when(received - datetime.timedelta(days=rng.randint(0, 3)), "IN").form(style)

    page = document[0]
    w = Writer(doc, page, 0, font, upper)
    found = boxes(page)

    def field(label: str, nth: int = 0) -> pymupdf.Rect:
        return box_under(found, label_rect(page, label, nth))

    def put(type: str, value: str, slot: str, link: str, box: pymupdf.Rect, size: float = 9, **tags) -> str:
        return w.put(type, value, slot, link, box.x0 + 2, box.y1 - 4.5, box.width - 4, size=size, **tags)

    name = put("person", person.upper if upper else person.full, "declarant-name", "person:1", field("1. Name of Assessee"), origin=origin, role="declarant")
    pan = W.pan_for(rng, person).value
    if copy == 1:
        put("in-pan", pan, "declarant-pan", "pan:1", field("2. Permanent Account"))
    else:
        put("in-aadhaar", W.aadhaar(rng).form("spaced"), "declarant-aadhaar", "aadhaar:1", field("2. Permanent Account"))
    put("date-of-birth", person.dob_in_slash, "date-of-birth", "dob:1", field("3. Date of"))
    put("date", fy.form("fy"), "previous-year", "date:py", field("4. Previous year"), role="tax-year")
    parts = address.fields()
    labels = {"flat": "5. Flat/Door/Block No.", "premises": "6. Name of Premises", "road": "7. Road/Street/Lane", "area": "8. Area/Locality",
              "town": "9. Town/City/District", "state": "10. State", "pin": "11. PIN"}  # fmt: skip
    for part, label in labels.items():
        if parts[part]:
            box = field(label)
            try:
                put("address", case(parts[part]), f"address-{part}", "address:1", box, size=8, role=f"part:{part}")
            except Overflow:  # a long part takes two lines of the box
                lines = wrap_words(case(parts[part]), box.width - 4, font, 6.5)
                w.lines("address", lines, f"address-{part}", "address:1", box.x0 + 2, box.y0 + 6.8, box.width - 4, 7.3, size=6.5, min_size=6, role=f"part:{part}")
    put("email", W.email(rng, person=person).value, "declarant-email", "email:1", field("12. Email"), size=8)
    phones = f"{W.in_phone(rng, landline=True).form('std_dash')}, {W.in_phone(rng).form('plain')}"
    landline, mobile = phones.split(", ")
    box = field("13. Telephone No.")
    w.put("phone", landline, "declarant-landline", "phone:1", box.x0 + 2, box.y1 - 4.5, 120, size=9)
    w.put("phone", mobile, "declarant-mobile", "phone:2", box.x0 + 130, box.y1 - 4.5, box.width - 132, size=9)
    assessed = copy == 1
    yes, no = [b for b in found if b.width < 12][:2]
    w.text("X", (yes if assessed else no).x0 + 1.2, (yes if assessed else no).y1 - 4.5, 7, size=9)
    rows = [b for b in found if b.x0 > 380 and 320 < b.y0 < 420]
    if assessed:
        put("date", W.tax_year(2024, "IN").form("ay"), "last-assessed", "date:last-ay", rows[0], role="tax-year")
    put("amount", income, "estimated-income", "amount:income", rows[1], role="interest")
    put("amount", total, "estimated-total-income", "amount:total", rows[2], role="total-income")
    table = sorted((b for b in found if 520 < b.y0 < 550), key=lambda b: b.x0)
    deposit = W.in_account(rng, bank).value
    w.text("1", table[0].x0 + 4, table[0].y1 - 4.5, 20, size=9)
    put("in-bank-account", deposit, "investment-number", "account:1", table[1], size=8.5)
    w.text("Interest on FD", table[2].x0 + 2, table[2].y1 - 4.5, table[2].width - 4, size=8.5)
    w.text("194A", table[3].x0 + 2, table[3].y1 - 4.5, table[3].width - 4, size=8.5)
    put("amount", income, "income-amount", "amount:income", table[4], size=8.5, role="interest")

    page = document[1]
    w = Writer(doc, page, 1, font, upper)
    leaders = [r for r in w.leader_list]
    w.on_leader("person", name, "declaration-name", "person:1", leaders[0], size=9, origin=origin, role="declarant")
    w.on_leader("date", "31-03-2027", "year-ending", "date:py-end", leaders[1], size=9, role="period-end")
    w.on_leader("date", fy.form("ay"), "assessment-year", "date:ay", leaders[2], size=9, role="tax-year")
    place = label_rect(page, "Place:")
    date = label_rect(page, "Date:")
    w.on_leader("address", case(address.town), "place", "address:1", [r for r in leaders if abs(r.y0 - place.y0) < 3 and r.x0 < 300][0], size=9, role="part:place")
    w.on_leader("date", signed, "signed-on", "date:signed", [r for r in leaders if abs(r.y0 - date.y0) < 3 and r.x0 < 300][0], size=9, role="signature")

    page = document[2]
    w = Writer(doc, page, 2, font, upper)
    found = boxes(page)
    put2 = lambda type, value, slot, link, box, size=9, **tags: w.put(type, value, slot, link, box.x0 + 2, box.y1 - 5, box.width - 4, size=size, **tags)  # noqa: E731
    put2("organisation", bank.name, "payer-name", "org:1", field2(page, found, "1. Name of the person responsible"), org_kind="bank")
    uin = f"{rng.randint(1, 9)}{rng.randint(10**5, 10**6 - 1)}"
    put2("reference-number", uin, "unique-identification-no", "ref:uin", field2(page, found, "2. Unique Identification"), role="declaration-uin")
    put2("in-pan", W.pan(rng, holder="C", name=bank.name).value, "payer-pan", "pan:2", field2(page, found, "3. Permanent Account"))
    box = field2(page, found, "4. Complete Address")
    w.lines("address", wrap(case(branch.one_line), box.width - 4, font, 7), "payer-address", "address:2", box.x0 + 2, box.y0 + 7.5, box.width - 4, 8, size=7, min_size=6, role="full")
    put2("in-tan", W.tan(rng, name=bank.name, city=rng.choice(W.TAN_CITIES)).value, "payer-tan", "tan:1", field2(page, found, "5. TAN of the person"))
    put2("email", W.email(rng, org=bank).value, "payer-email", "email:2", field2(page, found, "6. Email"), size=7.5)
    put2("phone", W.in_phone(rng, landline=True).form("std_paren"), "payer-phone", "phone:3", field2(page, found, "7. Telephone No."))
    put2("amount", income, "amount-paid", "amount:income", field2(page, found, "8. Amount of income"), role="interest")
    put2("date", W.when(received, "IN").form("in_slash"), "received-on", "date:received", field2(page, found, "9. Date on which Declaration"), role="received")
    paid = datetime.date(2026, rng.choice([6, 9, 12]), 30)
    put2("date", W.when(paid, "IN").form("in_slash"), "paid-on", "date:paid", field2(page, found, "10. Date on which the income"), role="credited")
    place = label_rect(page, "Place:")
    date = label_rect(page, "Date:")
    leaders = w.leader_list
    w.on_leader("address", case(branch.town), "payer-place", "address:2", [r for r in leaders if abs(r.y0 - place.y0) < 3 and r.x0 < 250][0], size=9, role="part:place")
    w.on_leader("date", W.when(received, "IN").form(style), "payer-signed-on", "date:payer-signed", [r for r in leaders if abs(r.y0 - date.y0) < 3 and r.x0 < 250][0], size=9, role="signature")
    save_pdf(document, doc.pdf_path)
    return doc


def field2(page: pymupdf.Page, found: list[pymupdf.Rect], label: str) -> pymupdf.Rect:
    return box_under(found, label_rect(page, label))


def wrap(text: str, width: float, font: str, size: float) -> list[str]:
    """Split at commas into as few lines as fit `width` at `size`."""
    lines: list[str] = []
    for chunk in text.split(", "):
        candidate = f"{lines[-1]}, {chunk}" if lines else chunk
        if lines and pymupdf.get_text_length(candidate, fontname=font, fontsize=size) <= width:
            lines[-1] = candidate
        else:
            if lines:
                lines[-1] += ","
            lines.append(chunk)
    return lines


def wrap_words(text: str, width: float, font: str, size: float) -> list[str]:
    """Split at spaces into as few lines as fit `width` at `size`."""
    lines: list[str] = []
    for word in text.split():
        candidate = f"{lines[-1]} {word}" if lines else word
        if lines and pymupdf.get_text_length(candidate, fontname=font, fontsize=size) <= width:
            lines[-1] = candidate
        else:
            lines.append(word)
    return lines
