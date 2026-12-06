"""Form 131 (2026 rules): certificate of tax deducted at source other than on salary.

Both pages of `form-no-131.pdf` are kept (page 2 holds the challan table and the
declaration above the notes). The value cells of Name and Address print "(refer Note N)"
in their upper half; the value goes in the free lower half of the cell, under the note.
The book-adjustment table (item I) is for government deductors and stays empty.

In the declaration, the blanks for the signer's name and PAN are dotted leaders too short
for a value; those go in the free strip just above the line. The blanks for designation and
deductor's name on the second line have no free room near them and stay empty (the
designation is printed under the signature). The sum and the signer's name at the foot
sit on their dotted leaders with the print check off (only dots under them).
"""

from __future__ import annotations

from .. import world as W
from ..common import Doc
from .base import Copy, day, money
from .tds import facts

BLANK = "form-no-131.pdf"
VALUE_X0, VALUE_X1 = 354.8, 539.6  # the value column of Parts A and the deductee rows
ROWS = {  # (top, bottom) of each numbered row of page 1
    "name": (165.4, 186.3), "address": (186.3, 207.1), "pan": (207.1, 228.0), "tan": (228.0, 249.0),
    "email": (249.0, 269.9), "contact": (269.9, 290.8), "tax-year": (290.8, 311.7), "quarter": (311.7, 340.4),
    "e-name": (361.2, 382.1), "e-address": (382.1, 403.0), "e-pan": (403.0, 424.0),
}  # fmt: skip


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form131", BLANK, None)
    rng = c.rng
    t = facts(c, 2026)
    caps = c.caps
    x, room = VALUE_X0 + 3, VALUE_X1 - VALUE_X0 - 6

    deductor = W.in_business(rng)
    payee = c.person()
    signer = c.person()
    designation = c.c(W.designation(rng, "IN", kind="capacity"))
    tax_year = W.tax_year(2026)

    c.w(0, "reference-number", t.certificate, "certificate-no", "ref:1", 125, 138, 160, size=9, role="certificate-number")
    c.w(0, "date", day(t.updated_on), "last-updated", "date:1", 364, 138, 170, size=9, role="last-updated")

    # Part A: the deductor. Name and address under the printed note, in the cell's lower half.
    c.w(0, "organisation", c.c(deductor.name), "deductor-name", "org:1", x, ROWS["name"][1] - 1.6, room, size=8, min_size=6.5, org_kind="employer-or-client")
    a1 = c.address(room, 1, 7, 5.5, length="short")
    c.lines(0, "address", c.c(a1.one_line), "deductor-address", "address:1", x, ROWS["address"][1] - 1.8, room, lines=1, size=7, min_size=5.5, role="full")
    c.w(0, "in-pan", W.pan_for(rng, deductor).value, "deductor-pan", "pan:1", x, ROWS["pan"][1] - 6, room, size=9)
    c.w(0, "in-tan", W.tan(rng, name=deductor.name, city=rng.choice(W.TAN_CITIES)).value, "deductor-tan", "tan:1", x, ROWS["tan"][1] - 6, room, size=9)
    c.w(0, "email", W.email(rng, org=deductor, country="IN").value, "deductor-email", "email:1", x, ROWS["email"][1] - 6, room, size=9)
    phone = W.in_phone(rng)
    c.t(0, "+91", 360, ROWS["contact"][1] - 2.5, 80, size=8)
    c.w(0, "phone", phone.form("split"), "contact-number", "phone:1", 452, ROWS["contact"][1] - 2.5, 84, size=8)
    c.w(0, "date", tax_year.form("fy"), "tax-year", "date:2", x, ROWS["tax-year"][1] - 6, room, size=9, role="tax-year")
    c.w(0, "date", f"Q{t.quarter}", "quarter", "date:3", x, ROWS["quarter"][1] - 13, room, size=9, role="quarter")

    # The deductee.
    c.w(0, "person", c.name(payee), "deductee-name", "person:1", x, ROWS["e-name"][1] - 1.6, room, size=8, min_size=6.5, origin=payee.origin, role="deductee")
    a2 = c.address(room, 1, 7, 5.5, length="short")
    c.lines(0, "address", c.c(a2.one_line), "deductee-address", "address:2", x, ROWS["e-address"][1] - 1.8, room, lines=1, size=7, min_size=5.5, role="full")
    c.w(0, "in-pan", W.pan_for(rng, payee).value, "deductee-pan", "pan:2", x, ROWS["e-pan"][1] - 6, room, size=9)

    # Part B: summary of payment (row 513.5-530.5, total 530.5-547.4) and of tax (row 606.1-623.0).
    c.t(0, "1", 82, 525.5, 30, size=9)
    c.w(0, "status", t.section, "nature-of-payment", "nature:1", 119, 525.5, 70, size=9, role="nature-of-payment")
    c.w(0, "amount", money(t.amount), "amount-paid", "amount:1", 197, 525.5, 172, size=9, role="amount-paid")
    c.w(0, "date", day(t.paid_on), "date-of-payment", "date:4", 377, 525.5, 158, size=9, role="transaction")
    c.w(0, "amount", money(t.amount), "total-paid", "amount:1", 197, 542.4, 172, size=9, role="total-paid")
    c.w(0, "date", f"Q{t.quarter}", "tax-quarter", "date:3", 60, 618, 52, size=9, role="quarter")
    c.w(0, "reference-number", t.receipt, "receipt-number", "ref:2", 119, 618, 156, size=9, role="tds-statement-receipt")
    c.w(0, "amount", money(t.tax), "tax-deducted", "amount:2", 281, 618, 61, size=8, min_size=6.5, role="tds-deducted")
    c.w(0, "status", f"{t.rate:g}%", "rate", "rate:1", 348, 618, 88, size=9, role="tds-rate")
    c.w(0, "amount", money(t.tax), "tax-deposited", "amount:2", 443, 618, 93, size=9, role="tds-deposited")

    # Item II, through challan (page 2): row 113.9-130.8, total 130.8-147.7.
    c.t(1, "1", 82, 125.5, 30, size=9)
    c.w(1, "amount", money(t.tax), "challan-tax", "amount:2", 118, 125.5, 72, size=8.5, min_size=6.5, role="tds-deposited")
    c.w(1, "reference-number", t.bsr, "bsr-code", "ref:3", 197, 125.5, 69, size=9, role="bsr-code")
    c.w(1, "date", day(t.deposited_on), "date-deposited", "date:5", 272, 125.5, 79, size=9, role="deposit")
    c.w(1, "reference-number", t.challan, "challan-serial", "ref:4", 358, 125.5, 88, size=9, role="challan-serial")
    c.w(1, "status", "F", "tin-status", "status:1", 453, 125.5, 83, size=9, role="tin-matching")
    c.w(1, "amount", money(t.tax), "challan-total", "amount:2", 118, 142.4, 72, size=8.5, min_size=6.5, role="tds-total")

    # Declaration.
    signer_pan = W.pan_for(rng, signer).value
    c.w(1, "person", c.name(signer, titled=False), "declaration-name", "person:2", 71, 172, 190, size=6.5, origin=signer.origin, role="signatory")
    c.w(1, "in-pan", signer_pan, "declaration-pan", "pan:3", 340, 172, 70, size=6.5)
    c.w(1, "amount", money(t.tax), "declaration-sum", "amount:2", 79.5, 203.8, 44.5, size=7, min_size=5, check=False, role="tds-certified")
    c.w(1, "address", c.c(a1.fields()["town"]), "place", "address:1", 92, 276, 140, size=9, role="part:place")
    c.w(1, "date", day(t.signed_on, "in_slash" if caps else "in_long"), "date-signed", "date:6", 90, 296.5, 140, size=9, role="signature")
    c.w(1, "person", c.name(signer), "signer-name", "person:2", 271, 293.5, 265, size=9, check=False, origin=signer.origin, role="signatory")
    c.w(1, "designation", designation, "designation", "designation:1", 296, 314, 240, size=9, check=False, role="signatory")
    return c.save()
