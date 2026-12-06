"""Form 16A (1962 rules): certificate of tax deducted on a payment other than salary.

Both pages of `form-16A-rules-1962.pdf` are kept: page 1 holds the summaries, page 2 the
challan and the verification. The book-adjustment table (item I) is for government
deductors and stays empty. The form shades every input cell; positions come from those cells.

Where the form prints a dotted leader and the value has to sit on it (the CIT (TDS) address
and the sum in the verification), the value is written with the print check off: the print
under it is only the dots.
"""

from __future__ import annotations

from .. import world as W
from ..common import Doc
from .base import Copy, cells, day, initials, money
from .tds import facts

BLANK = "form-16A-rules-1962.pdf"


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form16a", BLANK, None)
    rng = c.rng
    t = facts(c, 2025)
    p0, p1 = c.pdf[0], c.pdf[1]
    caps = c.caps

    deductor = W.in_business(rng)
    deductor_name = c.c(deductor.name)
    payee = c.person()
    signer = c.person()
    designation = c.c(W.designation(rng, "IN", kind="capacity"))

    # Certificate number and date.
    cert, updated = cells(p0, 117, 119)[:2]
    c.w(0, "reference-number", t.certificate, "certificate-no", "ref:1", cert.x0 + 3, cert.y1 - 4, cert.width - 6, size=8, role="certificate-number")
    c.w(0, "date", day(t.updated_on), "last-updated", "date:1", updated.x0 + 3, updated.y1 - 4, updated.width - 6, size=8, role="last-updated")

    # Name and address of the deductor and of the deductee: one shaded row, two lines each.
    left, right = cells(p0, 147, 149)[:2]
    room = left.width - 6
    a1 = c.address(room, 1, 6.5, 5.5, length="short")
    c.w(0, "organisation", deductor_name, "deductor-name", "org:1", left.x0 + 3, left.y0 + 6, room, size=6.5, org_kind="employer-or-client")
    c.lines(0, "address", c.c(a1.one_line), "deductor-address", "address:1", left.x0 + 3, left.y0 + 12.8, room, lines=1, size=6.5, min_size=5.5, role="full")
    a2 = c.address(right.width - 6, 1, 6.5, 5.5, length="short")
    c.w(0, "person", c.name(payee), "deductee-name", "person:1", right.x0 + 3, right.y0 + 6, right.width - 6, size=6.5, origin=payee.origin, role="deductee")
    c.lines(0, "address", c.c(a2.one_line), "deductee-address", "address:2", right.x0 + 3, right.y0 + 12.8, right.width - 6, lines=1, size=6.5, min_size=5.5, role="full")

    pan1, tan, pan2 = cells(p0, 198, 200)[:3]
    c.w(0, "in-pan", W.pan_for(rng, deductor).value, "deductor-pan", "pan:1", pan1.x0 + 4, pan1.y1 - 4, pan1.width - 8, size=8.5)
    c.w(0, "in-tan", W.tan(rng, name=deductor.name, city=rng.choice(W.TAN_CITIES)).value, "deductor-tan", "tan:1", tan.x0 + 4, tan.y1 - 4, tan.width - 8, size=8.5)
    c.w(0, "in-pan", W.pan_for(rng, payee).value, "deductee-pan", "pan:2", pan2.x0 + 4, pan2.y1 - 4, pan2.width - 8, size=8.5)

    # The CIT (TDS): its address sits on dotted leaders (print check off: dots only).
    line1, = [r for r in cells(p0, 227, 229.5) if r.x0 < 320]
    line2, = cells(p0, 243, 243.6)[:1]
    city, pin = cells(p0, 257, 259)[:2]
    office = W.in_address(rng, length="short")
    fields = office.fields()
    first = ", ".join(v for v in (fields["flat"], fields["premises"], fields["road"]) if v)
    up = 5.5  # sit above the dots, not on them
    c.w(0, "address", c.c(first), "cit-address-1", "address:3", line1.x0 + 2, line1.y1 - up, line1.width - 4, size=7, min_size=5, check=False, role="part:premises")
    if fields["area"]:
        c.w(0, "address", c.c(fields["area"]), "cit-address-2", "address:3", line2.x0 + 2, line2.y1 - up, line2.width - 4, size=7, min_size=5, check=False, role="part:area")
    c.w(0, "address", c.c(fields["town"]), "cit-city", "address:3", city.x0 + 1, city.y1 - up, city.width - 2, size=7, min_size=5, check=False, role="part:town")
    c.w(0, "address", fields["pin"], "cit-pin", "address:3", pin.x0 + 1, pin.y1 - up, pin.width - 2, size=7, check=False, role="part:pin")

    # Assessment year and period.
    ay = [r for r in cells(p0, 228, 230) if r.x0 > 320][0]
    frm, to = [r for r in cells(p0, 243, 245) if r.x0 > 415][:2]
    c.w(0, "date", W.tax_year(2025).form("ay"), "assessment-year", "date:2", ay.x0 + 4, ay.y0 + 10, ay.width - 8, size=8.5, role="tax-year")
    c.w(0, "date", day(t.start), "period-from", "date:3", frm.x0 + 2, frm.y0 + 10, frm.width - 4, size=7.5, role="period-start")
    c.w(0, "date", day(t.end), "period-to", "date:4", to.x0 + 2, to.y0 + 10, to.width - 4, size=7.5, role="period-end")

    # Summary of payment: one row and its total.
    row = cells(p0, 324, 325)
    sl, paid, nature, ref = row[:4]
    date_boxes = [r for r in row if r.width < 12]
    c.t(0, "1", sl.x0 + 4, sl.y1 - 4, sl.width - 8, size=8)
    c.w(0, "amount", money(t.amount), "amount-paid", "amount:1", paid.x0 + 3, paid.y1 - 4, paid.width - 6, size=8, role="amount-paid")
    c.w(0, "status", t.section, "nature-of-payment", "nature:1", nature.x0 + 3, nature.y1 - 4, nature.width - 6, size=8, role="nature-of-payment")
    if not caps:
        c.w(0, "reference-number", t.reference, "deductee-reference", "ref:2", ref.x0 + 3, ref.y1 - 4, ref.width - 6, size=8, role="deductee-reference")
    c.boxes(0, "date", t.paid_on.strftime("%d%m%Y"), "date-of-payment", "date:5", [(r.x0 + r.x1) / 2 for r in date_boxes], sl.y1 - 4, size=8, role="transaction")
    total = [r for r in cells(p0, 339, 340) if r.x0 < 200][0]
    c.w(0, "amount", money(t.amount), "total-paid", "amount:1", total.x0 + 3, total.y1 - 4, total.width - 6, size=8, role="total-paid")

    # Summary of tax deducted.
    q, receipt, deducted, deposited = cells(p0, 415, 417)[:4]
    c.w(0, "date", f"Q{t.quarter}", "quarter", "date:6", q.x0 + 4, q.y1 - 4, q.width - 8, size=8, role="quarter")
    c.w(0, "reference-number", t.receipt, "receipt-number", "ref:3", receipt.x0 + 4, receipt.y1 - 4, receipt.width - 8, size=8, role="tds-statement-receipt")
    c.w(0, "amount", money(t.tax), "tax-deducted", "amount:2", deducted.x0 + 3, deducted.y1 - 4, deducted.width - 6, size=8, role="tds-deducted")
    c.w(0, "amount", money(t.tax), "tax-deposited", "amount:2", deposited.x0 + 3, deposited.y1 - 4, deposited.width - 6, size=8, role="tds-deposited")

    # Item II, through challan (page 2).
    row = cells(p1, 190, 191)
    sl, tax, bsr = row[:3]
    boxes = [r for r in row if r.width < 12]
    serial, status = [r for r in row if r.x0 > 370][:2]
    c.t(1, "1", sl.x0 + 4, sl.y1 - 4, sl.width - 8, size=8)
    c.w(1, "amount", money(t.tax), "challan-tax", "amount:2", tax.x0 + 3, tax.y1 - 4, tax.width - 6, size=8, role="tds-deposited")
    c.w(1, "reference-number", t.bsr, "bsr-code", "ref:4", bsr.x0 + 4, bsr.y1 - 4, bsr.width - 8, size=8, role="bsr-code")
    c.boxes(1, "date", t.deposited_on.strftime("%d%m%Y"), "date-deposited", "date:7", [(r.x0 + r.x1) / 2 for r in boxes], sl.y1 - 4, size=8, role="deposit")
    c.w(1, "reference-number", t.challan, "challan-serial", "ref:5", serial.x0 + 4, serial.y1 - 4, serial.width - 8, size=8, role="challan-serial")
    c.w(1, "status", "F", "oltas-status", "status:1", status.x0 + 4, status.y1 - 4, status.width - 8, size=8, role="oltas-matching")
    total = [r for r in cells(p1, 205, 206) if r.x0 < 200][0]
    c.w(1, "amount", money(t.tax), "challan-total", "amount:2", total.x0 + 3, total.y1 - 4, total.width - 6, size=8, role="tds-total")

    # Verification: the blanks of "I, ..., son/daughter of ..., working in the capacity of ..." are dotted
    # leaders too short for a name; the values go just above them, in the free parts of the "Verification" row.
    strip = 232.5
    father = c.c(signer.father)
    if not c.fits(father, 67, 1, 7, 5.5):
        father = c.c(initials(signer.father))
    c.w(1, "person", c.name(signer, titled=False), "verification-name", "person:2", 92, strip, 118, size=7, min_size=5.5, origin=signer.origin, role="signatory")
    c.w(1, "person", father, "verification-father", "person:3", 213, strip, 67, size=7, min_size=5.5, origin=signer.origin, role="father")
    c.w(1, "designation", designation, "verification-designation", "designation:1", 357, strip, 160, size=7, role="signatory")
    rs = [r for r in cells(p1, 245, 246) if r.x0 < 150][0]
    c.w(1, "amount", money(t.tax), "verification-sum", "amount:2", rs.x0 + 1, rs.y1 - 3, rs.width - 2, size=7, min_size=5, check=False, role="tds-certified")

    place, date = [r for r in cells(p1, 281, 308) if r.x0 > 170 and r.x1 < 290][:2]
    c.w(1, "address", c.c(a1.fields()["town"]), "place", "address:1", place.x0 + 3, place.y0 + 8.5, place.width - 6, size=8.5, role="part:place")
    c.w(1, "date", day(t.signed_on, "in_slash" if caps else "in_mon"), "date-signed", "date:8", date.x0 + 3, date.y0 + 9, date.width - 6, size=8.5, role="signature")
    # Designation and Full Name: their blanks are underscores, a ruled line printed as text; the values sit on it.
    c.w(1, "designation", designation, "designation", "designation:1", 142, 344.5, 130, size=8, check=False, role="signatory")
    c.w(1, "person", c.name(signer), "full-name", "person:2", 337, 344.5, 132, size=8, min_size=6, check=False, origin=signer.origin, role="signatory")
    return c.save()
