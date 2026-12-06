"""Form 3CA (1962 rules): audit report where the accounts were audited under another law.

The single page of `form-3CA-rules-1962.pdf` is kept. The form is prose with dotted leaders
for every blank; values are written on the leaders with the print check off (only dots under
them). The leader for the assessee holds the name and, when it fits, the PAN; there is no
room on the page for the assessee's address, so it is not printed. The firm's stamp ("For
... / Chartered Accountants") goes in the free space above the signature leader. The
signatory's full address runs from its leader into the free right margin and onto a second
line below.
"""

from __future__ import annotations

import pymupdf

from ..common import Doc
from .audit import facts
from .base import Copy, day

BLANK = "form-3CA-rules-1962.pdf"


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form3ca", BLANK, None)
    caps = c.caps
    a = facts(c, 2024, 236, 2, 8)
    style = "in_slash" if caps else "in_long"

    name = c.c(a.assessee.name)
    c.w(0, "organisation", name, "assessee-name", "org:1", 309, 168, 154, size=8.5, min_size=6.5, check=False, org_kind="employer-or-client")
    end = pymupdf.Rect(c.doc.plants[-1].rect).x1
    if 463 - end - 4 >= pymupdf.get_text_length(a.assessee_pan, fontname=c.font, fontsize=7):
        c.w(0, "in-pan", a.assessee_pan, "assessee-pan", "pan:1", end + 4, 168, 463 - end - 4, size=7, check=False)
    c.w(0, "organisation", c.c(a.firm.ms if not caps else a.firm.name), "auditor-firm", "org:2", 222, 195.6, 234, size=9, min_size=6.5, check=False, org_kind="employer-or-client")
    c.t(0, "Companies", 270, 209.3, 88, size=9, check=False)
    c.w(0, "date", day(a.statutory_report, style), "statutory-report-date", "date:1", 249, 223.2, 132, size=9, min_size=6.5, check=False, role="audit-report")
    c.w(0, "date", day(a.start, style), "period-start", "date:2", 230, 268.6, 200, size=9, check=False, role="period-start")
    c.w(0, "date", day(a.end, style), "period-end", "date:3", 120, 282.2, 130, size=9, check=False, role="period-end")
    c.w(0, "date", day(a.end, style), "balance-sheet-date", "date:3", 267, 300.2, 85, size=9, min_size=6.5, check=False, role="balance-sheet")

    # The stamp above the signature leader, then the signatory's details.
    x = c.t(0, c.c("For"), 288, 490, 20, size=8.5).x1 + 4
    c.w(0, "organisation", c.c(a.firm.name), "stamp-firm", "org:2", x, 490, 518 - x, size=8.5, min_size=6.5, org_kind="employer-or-client")
    c.t(0, c.c("Chartered Accountants"), 288, 500, 230, size=8)
    c.w(0, "address", c.c(a.firm_address.fields()["town"]), "place", "address:1", 126, 547.4, 150, size=9, min_size=6.5, check=False, role="part:place")
    c.w(0, "date", day(a.signed, "in_slash"), "date-signed", "date:4", 123, 565.2, 150, size=9, check=False, role="signature")
    c.w(0, "person", c.name(a.auditor), "signatory", "person:1", 398, 547.4, 186, size=9, min_size=6.5, check=False, origin=a.auditor.origin, role="signatory")
    c.lines(0, "address", c.c(a.firm_address.one_line), "signatory-address", "address:1", 350, 565.2, 236, lines=2, pitch=10, size=8, min_size=5.5, check=False, role="full")
    return c.save()
