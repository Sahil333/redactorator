"""Form 60 (1962 rules): declaration by a person who has no PAN and enters a specified transaction.

Pages 1 and 2 of `form-60-rules-1962.pdf` are kept; page 3 is notes and the table of document
codes only. Names are written one letter to a box. The date boxes print grey D, M and Y
letters in their upper half; the digits go in the free lower half of each box. Address fields
print their label at the top of the cell; the value goes on the cell's lower line.

In the verification, the blanks are underscores (a ruled line printed as text); the values sit
on them with the print check off.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc
from .base import Copy, centres, vlines

BLANK = "form-60-rules-1962.pdf"


def _name_parts(full: str) -> tuple[str, str, str]:
    words = full.split()
    if len(words) == 1:
        return words[0], "", ""
    return words[0], " ".join(words[1:-1]), words[-1]


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form60", BLANK, [0, 1])
    rng = c.rng
    p0 = c.pdf[0]
    caps = c.caps

    # A declarant whose name fits the boxes (15 for the first name, 25 for the others).
    origin = c.origin()
    for _ in range(40):
        who = W.in_person(rng, origin=origin)
        father = _name_parts(who.father)
        if len(who.first) <= 15 and len(who.middle) <= 25 and len(who.last) <= 25 and len(father[0]) <= 17 and max(len(father[1]), len(father[2])) <= 25:
            break
    else:
        raise RuntimeError(f"{doc_id}: no name fits the boxes")
    up = str.upper  # the boxes are filled in capitals on both copies, as the form is usually filled

    def name_row(value: str, y_mid: float, x0: float, slot: str, link: str, role: str) -> None:
        if value:
            xs = centres(vlines(p0, y_mid, x0, 536))
            c.boxes(0, "person", up(value), slot, link, xs, y_mid + 4, size=9, origin=who.origin, role=role)

    name_row(who.first, 178, 138, "first-name", "person:1", "declarant")
    name_row(who.middle, 201, 138, "middle-name", "person:1", "declarant")
    name_row(who.last, 220.5, 138, "surname", "person:1", "declarant")
    name_row(father[0], 255, 262, "father-first-name", "person:2", "father")
    name_row(father[1], 280, 138, "father-middle-name", "person:2", "father")
    name_row(father[2], 299, 138, "father-surname", "person:2", "father")

    # Date of birth: eight boxes whose upper half prints D D M M Y Y Y Y.
    dob_boxes = centres(vlines(p0, 200, 398, 536))
    c.boxes(0, "date-of-birth", who.dob.strftime("%d%m%Y"), "date-of-birth", "dob:1", dob_boxes, 209.6, size=8)

    # Address, one field per cell; the label is at the top of the cell, the value on its lower line.
    a = W.in_address(rng, origin=who.origin)
    f = a.fields()
    left, right = (82, 177), (287, 246)  # x and room of the left and right cells
    rows = [
        ("flat", left, 334.0), ("premises", left, 365.5), ("road", left, 397.0), ("area", right, 397.0), ("town", left, 428.5),
    ]  # fmt: skip
    for part, (x, room), base in rows:
        if f[part]:
            c.w(0, "address", c.c(f[part]), part, "address:1", x, base, room, size=8.5, min_size=6, role=f"part:{part}")
    c.w(0, "address", c.c(a.district), "district", "address:1", 287, 428.5, 96, size=8.5, min_size=6, role="part:district")
    c.w(0, "address", c.c(f["state"]), "state", "address:1", 409, 428.5, 124, size=8.5, min_size=6, role="part:state")
    c.w(0, "address", f["pin"], "pin", "address:1", 82, 459.5, 88, size=9, role="part:pin")
    if not caps:
        c.w(0, "phone", W.in_phone(rng, landline=True).value, "telephone", "phone:1", 200, 459.5, 166, size=9)
    c.w(0, "phone", W.in_phone(rng).form("split" if caps else "plain"), "mobile", "phone:2", 390, 459.5, 143, size=9)

    # The transaction: amount in its six cells, the date in eight boxes under the printed letters.
    amount = rng.randrange(100_000, 999_999, 500)
    c.boxes(0, "amount", str(amount), "amount-of-transaction", "amount:1", centres(vlines(p0, 508, 200, 372)), 509, size=9, role="transaction")
    when = datetime.date(2026, 3, 31) - datetime.timedelta(days=rng.randint(10, 300))
    c.boxes(0, "date", when.strftime("%d%m%Y"), "date-of-transaction", "date:1", centres(vlines(p0, 527, 174, 371)), 542.5, size=8, role="transaction")
    c.w(0, "in-aadhaar", W.aadhaar(rng).form("spaced"), "aadhaar", "aadhaar:1", 226, 581, 300, size=10)

    # Estimated income (item 23): ten boxes per row, the number right-aligned.
    income_rows = (("agricultural-income", 670.5, 60_000, 240_000), ("other-income", 690.5, 90_000, 240_000))
    for number, (slot, base, lo, hi) in enumerate(income_rows):
        if caps and number == 0:
            continue  # optional; empty in the capitals copy
        digits = str(rng.randrange(lo, hi, 1000))
        xs = centres(vlines(p0, base - 4, 257, 536))
        c.boxes(0, "amount", digits, slot, f"amount:{2 + number}", xs[len(xs) - len(digits) :], base, size=9, role=slot)

    # Page 2: the documents for identity (24) and address (25). Each cell prints its label at the top;
    # the value goes in the free space under it.
    signed = when - datetime.timedelta(days=rng.randint(0, 3))
    authority = "Office of the Tahsildar"
    c.w(1, "status", "09", "identity-document-code", "doc:1", 230, 100, 46, size=9, role="document-code")
    cert = f"{rng.choice(('CC', 'DC', 'DOM'))}/{rng.randint(10, 99)}/{when.year - rng.randint(1, 6)}/{rng.randint(10000, 99999)}"
    c.w(1, "government-id", cert, "identity-document-number", "doc:2", 284, 104.3, 77, size=7, min_size=5.5)
    c.w(1, "organisation", c.c(authority), "identity-authority", "org:1", 367, 92, 166, size=7, min_size=5.5, org_kind="public-body")
    office = c.address(166, 1, 6.5, 5.5, length="short", state=f["state"])
    c.lines(1, "address", c.c(office.one_line), "identity-authority-address", "address:2", 367, 100.8, 166, lines=1, size=6.5, min_size=5.5, role="full")
    c.w(1, "status", "16", "address-document-code", "doc:3", 230, 145, 46, size=9, role="document-code")
    consumer = "".join(str(rng.randint(0, 9)) for _ in range(12))
    c.w(1, "reference-number", consumer, "address-document-number", "doc:4", 284, 149.3, 77, size=7, min_size=5.5, role="electricity-consumer-number")
    utility = f"{f['state']} Power Distribution Co. Ltd."
    c.w(1, "organisation", c.c(utility), "address-authority", "org:2", 367, 138, 166, size=7, min_size=5.5, org_kind="public-body")
    depot = c.address(166, 1, 6.5, 5.5, length="short", state=f["state"])
    c.lines(1, "address", c.c(depot.one_line), "address-authority-address", "address:3", 367, 146.8, 166, lines=1, size=6.5, min_size=5.5, role="full")

    # Verification: name and father on the underscores, then the date and place.
    c.w(1, "person", c.name(who, titled=False), "verification-name", "person:1", 76, 198.5, 117, size=8, min_size=5.5, check=False, origin=who.origin, role="declarant")
    c.w(1, "person", c.c(who.father), "verification-father", "person:2", 306, 198.5, 99, size=8, min_size=5.5, check=False, origin=who.origin, role="father")
    suffix = {1: "st", 2: "nd", 3: "rd", 21: "st", 22: "nd", 23: "rd", 31: "st"}.get(signed.day, "th")
    c.w(1, "date", f"{signed.day}{suffix}", "verified-day", "date:2", 140, 355.5, 50, size=8.5, check=False, role="signature-day")
    c.w(1, "date", signed.strftime("%y"), "verified-year", "date:2", 216, 355.5, 21, size=8.5, check=False, role="signature-year")
    c.w(1, "address", c.c(f["town"]), "place", "address:1", 86, 376.5, 47, size=8.5, min_size=5.5, check=False, role="part:place")
    return c.save()
