"""Form 26 (2026 rules): the tax audit report (the old Forms 3CA, 3CB and 3CD).

Pages 1 to 4 of the 30-page `form-no-26.pdf` are kept: Part A (pages 1-2), Part B (pages 2-3),
and Part C with the start of Part D (page 4), which holds the assessee's particulars and the
partners table (item 11(a)). Copy 01 is an assessee of category (i) and fills Part A; copy 02
is of category (ii) and fills Part B. Both fill Parts C and D item 11.

The reports are prose with dotted leaders; dates and the Act's name are written on the leaders
with the print check off (only dots under them). The leaders for the assessee's and the
firm's names in Part A line 1 are about 25 pt long between printed words and are left empty;
the names are in Part C and in the stamp. The signature block prints its labels right-aligned
to the margin: the firm's stamp and the accountant's name go in the free space above
"Signature"; the membership number, PAN, UDIN and firm registration number go in the margin
after their labels; "Name of the Accountant:" and "Name of the proprietorship/ firm:" have no
room after them and stay empty.

In Part C the value cells of Name, Address, Status and Residential status print
"(refer Note N)" in their upper half; the value goes in the cell's lower half.
"""

from __future__ import annotations

from .. import world as W
from ..common import Doc
from .audit import facts
from .base import Copy, day

BLANK = "form-no-26.pdf"
VX, VW = 274, 262  # Part C value cells: 270.3-539.6


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form26", BLANK, [0, 1, 2, 3])
    rng = c.rng
    caps = c.caps
    a = facts(c, 2026, VW, 1, 7)
    while a.assessee.kind not in ("firm", "llp"):  # a firm, so that item 11(a) has partners
        a.assessee = W.in_business(rng)
        a.assessee_pan = W.pan_for(rng, a.assessee).value
    style = "in_slash" if caps else "in_dash"

    def leader_date(page: int, when, slot: str, link: str, role: str, x: float, base: float, room: float) -> None:
        c.w(page, "date", day(when, style), slot, link, x, base - 1.5, room, size=8.5, min_size=6.5, check=False, role=role)

    def signature_block(page: int, stamp_top: float, place_base: float, date_base: float, block_top: float) -> None:
        x = c.t(page, c.c("For"), 330, stamp_top, 18, size=8).x1 + 4
        c.w(page, "organisation", c.c(a.firm.name), f"stamp-firm-{page}", "org:2", x, stamp_top, 536 - x, size=8, min_size=6, org_kind="employer-or-client")
        c.t(page, c.c("Chartered Accountants"), 330, stamp_top + 9, 200, size=7.5)
        c.w(page, "person", c.name(a.auditor), f"stamp-name-{page}", "person:1", 330, stamp_top + 18, 206, size=8, min_size=6, origin=a.auditor.origin, role="signatory")
        c.w(page, "address", c.c(a.firm_address.fields()["town"]), f"place-{page}", "address:1", 102, place_base, 140, size=9, role="part:place")
        c.w(page, "date", day(a.signed, style), f"date-signed-{page}", "date:5", 102, date_base, 140, size=9, role="signature")
        c.w(page, "reference-number", a.membership, f"membership-{page}", "ref:1", 542, block_top + 11.5 + 8.5, 48, size=7.5, min_size=6, role="membership-number")
        c.w(page, "in-pan", auditor_pan, f"accountant-pan-{page}", "pan:2", 540, block_top + 23 + 8.5, 50, size=7, min_size=5.5)
        c.w(page, "reference-number", a.udin, f"udin-{page}", "ref:2", 508, block_top + 34.4 + 8.5, 78, size=7, min_size=5, role="udin")
        c.w(page, "reference-number", a.frn, f"frn-{page}", "ref:3", 542, block_top + 65.6 + 8.5, 48, size=7.5, min_size=6, role="firm-registration-number")

    auditor_pan = W.pan_for(rng, a.auditor).value
    office = c.address(VW, 1, 7, 5.5, origin=a.auditor.origin)
    if not caps:
        # Part A (category (i)).
        c.t(0, "Companies", 160, 302.4, 82, size=8.5, check=False)
        leader_date(0, a.statutory_report, "statutory-report-date", "date:1", "audit-report", 281, 328.8, 110)
        leader_date(0, a.start, "period-start", "date:2", "period-start", 141, 355.2, 60)
        leader_date(0, a.end, "period-end", "date:3", "period-end", 258, 355.2, 104)
        leader_date(0, a.end, "balance-sheet-date", "date:3", "balance-sheet", 305, 368.5, 70)
        c.w(0, "status", "No", "qualification", "status:1", 440, 443.2, 30, size=9, role="audit-qualification")
        signature_block(1, 147, 167.5, 190.5, 205.1)
    else:
        # Part B (category (ii)), pages 2 and 3.
        leader_date(1, a.end, "balance-sheet-date", "date:3", "balance-sheet", 258, 480.6, 80)
        leader_date(1, a.start, "period-start", "date:2", "period-start", 371, 492.2, 75)
        leader_date(1, a.end, "period-end", "date:3", "period-end", 63, 503.7, 130)
        c.w(1, "address", c.c(office.fields()["town"]), "head-office", "address:3", 451, 537.6, 82, size=8, min_size=5.5, check=False, role="part:town")
        c.w(1, "status", "No", "qualification", "status:1", 347, 642.2, 30, size=9, role="audit-qualification")
        signature_block(2, 535, 557.6, 569, 583.6)

    # Part C (page 4): the assessee. Rows of about 21 pt from 139.7.
    c.w(3, "organisation", c.c(a.assessee.name), "assessee-name", "org:1", VX, 158.6, VW, size=8, min_size=6, org_kind="employer-or-client")
    c.lines(3, "address", c.c(office.one_line), "assessee-address", "address:3", VX, 179.6, VW, lines=1, size=7, min_size=5.5, role="full")
    c.w(3, "in-pan", a.assessee_pan, "assessee-pan", "pan:1", VX, 195.5, VW, size=9)
    c.w(3, "status", c.c("LLP" if a.assessee.kind == "llp" else "Firm"), "status", "status:2", VX, 221.3, VW, size=8, role="entity")
    c.w(3, "status", c.c("Resident"), "residential-status", "status:3", VX, 242.2, VW, size=8, role="residential")
    c.w(3, "email", W.email(rng, org=a.assessee, country="IN").value, "assessee-email", "email:1", VX, 258, VW, size=9)
    c.t(3, "+91", 300, 300, 50, size=9)
    c.w(3, "phone", W.in_phone(rng, landline=True).form("std_paren"), "assessee-phone", "phone:1", 372, 300, 150, size=9)
    c.w(3, "date", W.tax_year(2026).form("fy"), "tax-year", "date:4", VX, 320.6, VW, size=9, role="tax-year")

    # Part D, item 10 and the partners of item 11(a).
    c.w(3, "status", "No", "presumptive", "status:4", 398, 559.5, 30, size=9, role="presumptive-taxation")
    shares = [60, 40] if rng.random() < 0.5 else [50, 50]
    for number, share in enumerate(shares):
        partner = c.person()
        top = 636.7 + 20.9 * number
        c.t(3, str(number + 1), 288, top + 13, 20, size=8)
        c.lines(3, "person", c.c(partner.full), f"partner-{number + 1}", f"person:{2 + number}", 313.5, top + 8, 46, lines=2, pitch=7.2, size=7, min_size=5, origin=partner.origin, role="partner")
        c.w(3, "in-pan", W.pan_for(rng, partner).value, f"partner-pan-{number + 1}", f"pan:{3 + number}", 364, top + 13.5, 74, size=8, min_size=6.5)
        c.w(3, "status", f"{share}%", f"partner-share-{number + 1}", f"share:{1 + number}", 444, top + 13.5, 92, size=8.5, role="profit-sharing-ratio")
    return c.save()
