"""The tax audit report on the official pages: Form 3CB (1962 rules) followed by
the first page of Form 3CD, as one PDF.

Pages kept: form-3CB-rules-1962.pdf pages 1-2 (all of it) and
form-3CD-rules-1962.pdf page 1 (Part A and the start of Part B). The audited
business is a firm or an LLP, so item 9(a) lists its partners.
"""

from __future__ import annotations

import datetime

import pymupdf

from .. import world as W
from ..common import Doc, rng_for, save_pdf
from ..flatform import blank_source, label_rect, open_blank
from .kit import FONTS, Writer, copy_number, leader_near, new_doc, origins_for

KIND = "tax-audit"
CB, CD = "form-3CB-rules-1962.pdf", "form-3CD-rules-1962.pdf"


def fits(text: str, width: float, font: str, size: float) -> bool:
    return pymupdf.get_text_length(text, fontname=font, fontsize=size) <= width


def make(doc_id: str, seed: int) -> Doc:
    copy = copy_number(doc_id)
    rng = rng_for(seed, doc_id)
    origins = origins_for(seed, KIND, 3, 3)[copy - 1]
    font, upper = FONTS[(copy + 2) % 3], copy == 3
    case = (lambda s: s.upper()) if upper else (lambda s: s)
    doc = new_doc(doc_id, KIND, CB, seed, f"3CB with page 1 of 3CD, {font}{', capitals' if upper else ''}")
    doc.source = f"{blank_source(CB, seed)}; {blank_source(CD, seed).split(';')[0]}"
    document = open_blank(CB)
    document.insert_pdf(open_blank(CD), from_page=0, to_page=0)

    business = W.in_business(rng)
    while business.kind not in ("firm", "llp") or not fits(case(business.name), 95, font, 6.5):
        business = W.in_business(rng)
    status = "Limited Liability Partnership" if business.kind == "llp" else "Partnership Firm"
    partners = [W.in_person(rng, origin=origin, age=(28, 70)) for origin in origins[: 2 + (copy != 1)]]
    shares = {2: ["60%", "40%"], 3: ["40%", "35%", "25%"]}[len(partners)]
    address = W.in_address(rng, length="long" if copy != 2 else None)
    while not fits(case(address.one_line), 360, font, 6.5):
        address = W.in_address(rng, length="long" if copy != 2 else None)
    firm = W.in_ca_firm(rng)
    while not fits(firm.name, 160, font, 9):
        firm = W.in_ca_firm(rng)
    auditor = firm.named_after[0] if firm.named_after and copy != 3 else W.in_person(rng, origin=origins[-1], age=(30, 65))
    firm_address = W.in_address(rng, state=address.state)
    while not fits(firm_address.one_line, 275, font, 6.5):
        firm_address = W.in_address(rng, state=address.state)
    style = rng.choice(["in_dash", "in_slash", "in_dot"])
    start, end = W.when(datetime.date(2025, 4, 1), "IN").form(style), W.when(datetime.date(2026, 3, 31), "IN").form(style)
    pan = W.pan_for(rng, business).value
    signed = W.when(datetime.date(2026, rng.randint(8, 9), rng.randint(1, 28)), "IN").form(style)

    page = document[0]
    w = Writer(doc, page, 0, font, upper)
    found = w.leader_list
    w.on_leader("date", end, "balance-sheet-date", "date:end", found[0], size=9, role="balance-sheet")
    w.on_leader("date", start, "period-from", "date:start", found[1], size=9, role="period-start")
    w.on_leader("date", end, "period-to", "date:end", found[2], size=9, role="period-end")
    w.on_leader("organisation", case(business.name), "assessee-name", "org:1", found[3], size=9, org_kind="employer-or-client")
    w.on_leader("address", case(address.one_line), "assessee-address", "address:1", found[4], size=8.5, role="full")
    w.on_leader("in-pan", pan, "assessee-pan", "pan:1", found[5], size=9)
    w.on_leader("address", case(address.town), "head-office-at", "address:1", found[6], size=9, role="part:town")
    sign = [r for r in found if r.y0 > 650][0]
    w.text("For", sign.x0, sign.y0 - 6, 20, size=9)
    w.put("organisation", case(firm.name), "audit-firm", "org:2", sign.x0 + 18, sign.y0 - 6, sign.width - 18, size=9, org_kind="employer-or-client")
    w.text("Chartered Accountants", sign.x0, sign.y1 + 10, 150, size=8.5)
    w.text("FRN:", sign.x0, sign.y1 + 21, 30, size=8.5)
    w.put("reference-number", W.ref(rng, "firm-registration-number").value, "frn", "ref:frn", sign.x0 + 24, sign.y1 + 21, 100, size=8.5, role="firm-registration-number")

    page = document[1]
    w = Writer(doc, page, 1, font, upper)
    w.on_leader("address", case(firm_address.town), "place", "address:2", leader_near(page, label_rect(page, "Place:")), extend_to=225, size=9, role="part:place")
    w.on_leader("date", signed, "signed-on", "date:signed", leader_near(page, label_rect(page, "Date:")), extend_to=225, size=9, role="signature")
    name = label_rect(page, "Name of the signatory")
    w.on_leader("person", case(auditor.titled if copy == 1 else auditor.full), "signatory-name", "person:1", leader_near(page, name), extend_to=575, size=9, origin=auditor.origin, role="auditor")
    full = label_rect(page, "Full address")
    w.on_leader("address", case(firm_address.one_line), "signatory-address", "address:2", leader_near(page, full), extend_to=576, size=8.5, role="full")
    w.text("Membership No.", full.x0, full.y1 + 12, 70, size=8.5)
    w.put("reference-number", W.ref(rng, "membership-number").value, "membership-number", "ref:membership", full.x0 + 68, full.y1 + 12, 60, size=8.5, role="membership-number")
    w.text("UDIN:", full.x0 + 140, full.y1 + 12, 30, size=8.5)
    w.put("reference-number", W.ref(rng, "udin").value, "udin", "ref:udin", full.x0 + 168, full.y1 + 12, 170, size=8.5, role="udin")

    page = document[2]
    w = Writer(doc, page, 2, font, upper)
    x, width = 305, 199

    def line(label: str) -> float:
        return label_rect(page, label).y1 - 1.8

    w.put("organisation", case(business.name), "3cd-name", "org:1", x, line("1. Name of the assessee"), width, size=8.5, org_kind="employer-or-client")
    lines = wrap(case(address.one_line), width, font, 7.5)
    w.lines("address", lines, "3cd-address", "address:1", x, line("2. Address"), width, 8.6, size=7.5, min_size=6.5, role="full")
    w.put("in-pan", pan, "3cd-pan", "pan:1", x, line("Aadhaar Number]"), width, size=8.5)
    w.put("in-gstin", W.gstin(rng, pan, state=address.state).value, "gstin", "gstin:1", x, line("4. Whether the assessee is liable"), width, size=8.5)
    w.put("status", case(status), "status", "status:1", x, line("5. Status"), width, size=8.5, role="entity")
    year = [r for r in w.leader_list if abs(r.baseline - (label_rect(page, "6. Previous year").y1 - 2)) < 4]
    w.on_leader("date", start, "previous-year-from", "date:start", year[0], size=7.5, min_size=6.5, role="period-start")
    w.on_leader("date", end, "previous-year-to", "date:end", year[1], extend_to=508, size=7.5, min_size=6.5, role="period-end")
    w.put("date", W.tax_year(2025, "IN").form("ay"), "assessment-year", "date:ay", x, line("7. Assessment year"), width, size=8.5, role="tax-year")
    top = label_rect(page, "ners/members and their profit sharing ratios").y0 - 2.5
    for index, (partner, share) in enumerate(zip(partners, shares)):
        baseline = top + index * 10.5
        w.put("person", case(partner.full), f"partner-{index + 1}", f"person:{index + 2}", 402, baseline, 82, size=7.5, min_size=6, origin=partner.origin, role="partner")
        # A profit-sharing ratio has no type of its own; it is planted as a status with its role.
        w.put("status", share, f"partner-{index + 1}-share", f"share:{index + 1}", 486, baseline, 20, size=7.5, min_size=6, role="profit-sharing-ratio")
    save_pdf(document, doc.pdf_path)
    return doc


def wrap(text: str, width: float, font: str, size: float) -> list[str]:
    """Split at commas into as few lines as fit `width` at `size`."""
    lines: list[str] = []
    for chunk in text.split(", "):
        candidate = f"{lines[-1]}, {chunk}" if lines else chunk
        if lines and pymupdf.get_text_length(candidate + ",", fontname=font, fontsize=size) <= width:
            lines[-1] = candidate
        else:
            if lines:
                lines[-1] += ","
            lines.append(chunk)
    return lines
