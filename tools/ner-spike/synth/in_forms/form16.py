"""Form 16, Parts A and B, on the official page: copies 01-03 on the 1962 form,
04-06 on Form 130 (its 2026 number).

Pages kept: form-16-rules-1962.pdf pages 1-4 (Part A, Part B Annexure I and
its verification; pages 5-6, Annexure II for senior citizens and the notes,
are dropped). form-no-130.pdf pages 1-5 (Parts A and B with the declaration,
Part C Annexure I with its declaration; pages 6-7, Annexure II, are dropped).
"""

from __future__ import annotations

import datetime

import pymupdf

from .. import world as W
from ..common import Doc, rng_for, save_pdf
from ..flatform import label_rect, open_blank
from .kit import FONTS, Writer, copy_number, leader_near, new_doc, origins_for

KIND = "form16"
OLD, NEW = "form-16-rules-1962.pdf", "form-no-130.pdf"


def fits(text: str, width: float, font: str, size: float) -> bool:
    return pymupdf.get_text_length(text, fontname=font, fontsize=size) <= width


def names(person, upper: bool, honorific: bool = False) -> list[str]:
    """Spellings of one person, the preferred first, for fields that may be short."""
    first = person.titled if honorific else person.full
    out = [first, person.full, person.expanded, person.initials_form]
    return [value.upper() if upper else value for value in out]


def initials(name: str) -> str:
    """"Awadhesh Shankar Upadhyay" -> "A. S. Upadhyay": a father's name shortened to fit a leader."""
    words = name.split()
    return " ".join([word[0] + "." for word in words[:-1]] + words[-1:]) if len(words) > 1 else name


def make(doc_id: str, seed: int) -> Doc:
    copy = copy_number(doc_id)
    rng = rng_for(seed, doc_id)
    origins = origins_for(seed, KIND, 6, 2)[copy - 1]
    font = FONTS[copy % 3]
    upper = copy in (2, 4)
    w = World(rng, origins, font, upper, copy)
    if copy <= 3:
        doc = new_doc(doc_id, KIND, OLD, seed, f"1962 form, {font}{', capitals' if upper else ''}")
        document = open_blank(OLD, [0, 1, 2, 3])
        old_form(doc, document, w)
    else:
        doc = new_doc(doc_id, KIND, NEW, seed, f"Form 130, {font}{', capitals' if upper else ''}")
        document = open_blank(NEW, [0, 1, 2, 3, 4])
        new_form(doc, document, w)
    save_pdf(document, doc.pdf_path)
    return doc


class World:
    """The made-up values of one certificate."""

    def __init__(self, rng, origins: list[str], font: str, upper: bool, copy: int):
        self.rng, self.font, self.upper = rng, font, upper
        self.employee = W.in_person(rng, origin=origins[0], age=(24, 58))
        self.signer = W.in_person(rng, origin=origins[1], age=(35, 62))
        self.employer = W.in_business(rng)
        while not fits(self.employer.name, 200, font, 7):
            self.employer = W.in_business(rng)
        self.employer_address = self.address(rng, 205, 6.5)
        self.employee_address = self.address(rng, 205, 6.5)
        self.employer_pan = W.pan_for(rng, self.employer).value
        self.employee_pan = W.pan_for(rng, self.employee).value
        self.tan = W.tan(rng, name=self.employer.name, city=rng.choice(W.TAN_CITIES)).value
        self.cit_address = W.in_address(rng, length="short")
        self.cit = W.public_body(rng, "IN", "cit-tds")
        if "," in self.cit.name:  # the office's city follows its address
            self.cit = W.Org(self.cit.name.rsplit(",", 1)[0] + ", " + self.cit_address.town, "public-body", "IN", "cit-tds")
        self.designation = W.designation(rng, "IN", kind=rng.choice(["job", "capacity"]))
        while not fits(self.designation, 42, font, 6.5):
            self.designation = W.designation(rng, "IN", kind="job")
        self.place = self.employer_address.town
        self.year = 2025
        start = datetime.date(2025, 4, 1) if rng.random() < 0.6 else datetime.date(2025, rng.randint(5, 9), rng.randint(1, 28))
        self.start, self.end = start, datetime.date(2026, 3, 31)
        self.signed = W.when(datetime.date(2026, rng.randint(4, 6), rng.randint(1, 28)), "IN")
        self.date_style = rng.choice(["in_slash", "in_dash", "in_dot"])
        self.certificate = W.ref(rng, "certificate-number").value
        self.employee_number = W.ref(rng, "employee-number").value if copy != 3 else ""
        # Salary and tax for the last two quarters (the period is the whole year or joins mid-year).
        self.paid = [rng.randint(150_000, 900_000) * 100 for _ in range(2)]
        self.tax = [p // rng.randint(8, 14) // 100 * 100 for p in self.paid]
        self.receipts = ["".join(rng.choice("ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(8)) for _ in range(2)]
        self.bsr = W.ref(rng, "bsr-code").value
        self.challan = W.ref(rng, "challan-serial").value
        self.deposited = W.when(datetime.date(2026, 4, rng.randint(1, 7)), "IN")
        self.email = W.email(rng, org=self.employer).value
        self.phone = W.in_phone(rng).form("plain")

    def address(self, rng, width: float, size: float):
        for _ in range(60):
            address = W.in_address(rng)
            if fits(address.one_line, width, self.font, size):
                return address
        raise RuntimeError("no address fits")

    def date(self, day: datetime.date) -> str:
        return W.when(day, "IN").form(self.date_style)

    def money(self, rupees_x100: int) -> str:
        return W.money(rupees_x100, "IN").form("plain")

    def case(self, value: str) -> str:
        return value.upper() if self.upper else value


def amounts(w: Writer, values: list[tuple[str, str, float, float, float]]) -> None:
    for value, role, x, baseline, width in values:
        w.put("amount", value, role, f"amount:{role}", x, baseline, width, size=8)


def old_form(doc: Doc, document, v: World) -> None:
    page = document[0]
    w = Writer(doc, page, 0, v.font, v.upper)
    employer, employee = v.case(v.employer.name), v.employee.upper if v.upper else v.employee.full
    w.put("reference-number", v.certificate, "certificate-no", "ref:certificate", 64, 225, 205, size=8, role="certificate-number")
    w.put("date", v.signed.form(v.date_style), "last-updated", "date:signed", 282, 225, 240, size=8, role="issue")
    w.put("organisation", employer, "employer-name", "org:1", 63, 263.6, 210, size=7, min_size=6, org_kind="employer-or-client")
    w.put("address", v.case(v.employer_address.one_line), "employer-address", "address:1", 63, 271.6, 210, size=7, min_size=6, role="full")
    w.put("person", employee, "employee-name", "person:1", 281, 263.6, 250, size=7, min_size=6, origin=v.employee.origin, role="employee")
    w.put("address", v.case(v.employee_address.one_line), "employee-address", "address:2", 281, 271.6, 250, size=7, min_size=6, role="full")
    w.put("in-pan", v.employer_pan, "deductor-pan", "pan:employer", 64, 346, 84, size=8)
    w.put("in-tan", v.tan, "deductor-tan", "tan:1", 155, 346, 118, size=8)
    w.put("in-pan", v.employee_pan, "employee-pan", "pan:employee", 281, 346, 96, size=8)
    if v.employee_number:
        w.put("reference-number", v.employee_number, "employee-reference", "ref:employee", 384, 346, 148, size=8, role="employee-number")
    # The tax office: its name after the printed "CIT (TDS)", its address on the dotted lines.
    w.put("organisation", v.cit.name, "cit-tds", "org:2", 112, 363, 162, size=7, min_size=6, org_kind="public-body")
    fields = v.cit_address.fields()
    cit = [r for r in w.leader_list if 360 < r.y0 < 412]
    line1 = ", ".join(x for x in (fields["flat"], fields["premises"]) if x)
    w.on_leader("address", line1, "cit-address-1", "address:3", cit[0], extend_to=274, size=7, role="part:premises")
    line2 = ", ".join(x for x in (fields["road"], fields["area"]) if x)
    if line2:
        w.on_leader("address", line2, "cit-address-2", "address:3", cit[1], extend_to=274, size=7, role="part:road")
    w.on_leader("address", fields["town"], "cit-city", "address:3", cit[2], extend_to=274, size=7, role="part:town")
    w.on_leader("address", fields["pin"], "cit-pin", "address:3", cit[3], extend_to=274, size=7, role="part:pin")
    w.put("date", W.tax_year(v.year, "IN").form("ay"), "assessment-year", "date:ay", 300, 385, 75, size=8, role="tax-year")
    w.put("date", v.date(v.start), "period-from", "date:from", 384, 385, 70, size=7.5, role="period-start")
    w.put("date", v.date(v.end), "period-to", "date:to", 460, 385, 72, size=7.5, role="period-end")
    # Summary: two quarters and the total.
    for row, (baseline, quarter) in enumerate(((544, "Q3"), (562, "Q4"))):
        w.text(quarter, 64, baseline, 80, size=8)
        w.put("reference-number", v.receipts[row], f"receipt-q{row + 3}", f"ref:receipt{row}", 158, baseline, 114, size=8, role="tds-receipt-number")
        amounts(w, [(v.money(v.paid[row]), f"paid-q{row + 3}", 280, baseline, 72), (v.money(v.tax[row]), f"tds-q{row + 3}", 358, baseline, 67),
                    (v.money(v.tax[row]), f"deposited-q{row + 3}", 431, baseline, 102)])  # fmt: skip
    total_paid, total_tax = v.money(sum(v.paid)), v.money(sum(v.tax))
    amounts(w, [(total_paid, "paid-total", 280, 576, 72), (total_tax, "tds-total", 358, 576, 67), (total_tax, "deposited-total", 431, 576, 102)])

    page = document[1]
    w = Writer(doc, page, 1, v.font, v.upper)
    amounts(w, [(total_tax, "challan-amount", 130, 245, 105), (total_tax, "challan-total", 130, 263, 105)])
    w.text("1", 64, 245, 60, size=8)
    w.put("reference-number", v.bsr, "bsr-code", "ref:bsr", 241, 245, 69, size=8, role="bsr-code")
    w.put("date", v.deposited.form(v.date_style), "deposited-on", "date:deposited", 316, 245, 98, size=8, role="tax-deposit")
    w.put("reference-number", v.challan, "challan-serial", "ref:challan", 420, 245, 54, size=8, role="challan-serial")
    verification(w, v, total_tax, top=290)
    w.put("amount", v.money(sum(v.paid)), "gross-total", "amount:gross-total", 466, 608.5, 68, size=8)

    page = document[3]
    w = Writer(doc, page, 3, v.font, v.upper)
    verification(w, v, None, top=550)


def verification(w: Writer, v: World, total: str | None, top: float) -> None:
    """The 1962 form's verification: "I, ..., son/daughter of ... working in the capacity of ...", place, date, full name."""
    signer = v.signer
    found = [r for r in w.leader_list if top < r.y0 < top + 150]
    first_line = [r for r in found if abs(r.baseline - found[0].baseline) < 3]
    name_leader, father_leader = first_line[0], first_line[1]
    designation_leader = [r for r in found if r.baseline > found[0].baseline + 5][0]
    w.on_leader_first("person", names(signer, v.upper), "verification-name", "person:2", name_leader, size=7.5, origin=signer.origin, role="signatory")
    father = signer.father.upper() if v.upper else signer.father
    w.on_leader_first("person", [father, initials(father)], "verification-father", "person:3", father_leader, size=7.5, origin=signer.origin, role="father")
    w.on_leader("designation", v.case(v.designation), "verification-designation", "designation:1", designation_leader, size=7, role="signatory")
    if total:
        sum_leader = [r for r in found if abs(r.baseline - designation_leader.baseline) < 3][1]
        w.on_leader("amount", total, "verification-sum", "amount:verified", sum_leader, size=7, role="tds-total")
    place = w.page.search_for("Place", clip=pymupdf.Rect(0, top, 600, top + 160))[0]
    date = w.page.search_for("Date", clip=pymupdf.Rect(0, place.y1 - 2, 300, top + 160))[0]
    full = label_rect(w.page, "Full Name", clip=pymupdf.Rect(0, top, 600, top + 160))
    w.on_leader("address", v.case(v.place), "place", "address:1", leader_near(w.page, place), size=8, role="part:place")
    w.on_leader("date", v.signed.form(v.date_style), "signed-on", "date:signed", leader_near(w.page, date), size=8, role="signature")
    w.on_leader_first("person", [signer.upper] + names(signer, True), "full-name", "person:2", leader_near(w.page, full), extend_to=540, size=8, origin=signer.origin, role="signatory")
    designation = [r for r in w.leader_list if abs(r.y0 - full.y0) < 4 and r.x1 < full.x0]
    if designation:  # "Designation: ...." beside "Full Name" (Part A only)
        w.on_leader("designation", v.case(v.designation), "designation", "designation:1", designation[0], size=7.5, role="signatory")


def new_form(doc: Doc, document, v: World) -> None:
    page = document[0]
    w = Writer(doc, page, 0, v.font, v.upper)
    col, width = 326, 210
    employer, employee = v.case(v.employer.name), v.employee.upper if v.upper else v.employee.full
    w.put("reference-number", v.certificate, "certificate-no", "ref:certificate", 126, 164, 150, size=8, role="certificate-number")
    w.put("date", v.signed.form(v.date_style), "last-updated", "date:signed", 352, 164, 180, size=8, role="issue")

    def row(label: str, nth: int = 0) -> float:
        """The baseline under a row's label, below the italic note in the value column."""
        return label_rect(page, label, nth).y1 + 6.8

    w.put("organisation", employer, "employer-name", "org:1", col, row("Name"), width, size=7.5, min_size=6, org_kind="employer-or-client")
    w.put("address", v.case(v.employer_address.one_line), "employer-address", "address:1", col, row("Address"), width, size=7.5, min_size=6, role="full")
    w.put("in-pan", v.employer_pan, "deductor-pan", "pan:employer", col, row("Permanent Account Number") - 9.3, width, size=8.5)
    w.put("in-tan", v.tan, "deductor-tan", "tan:1", col, row("Tax Deduction and Collection") - 9.3, width, size=8.5)
    w.put("email", v.email, "employer-email", "email:1", col, row("Email id") - 9.3, width, size=8.5)
    w.text("+91", 360, row("Contact number") + 4, 60, size=8.5)
    w.put("phone", v.phone, "employer-phone", "phone:1", 440, row("Contact number") + 4, 96, size=8.5)
    w.put("date", W.tax_year(v.year, "IN").form("fy"), "tax-year", "date:fy", col, row("Tax year") - 9.3, width, size=8.5, role="tax-year")
    w.put("date", v.date(v.start), "period-from", "date:from", col + 4, label_rect(page, "(dd/mm/yyyy)").y1 - 2.5, 74, size=8, role="period-start")
    w.put("date", v.date(v.end), "period-to", "date:to", col + 4, label_rect(page, "(dd/mm/yyyy)", 1).y1 - 2.5, 74, size=8, role="period-end")
    w.put("person", employee, "employee-name", "person:1", col, row("Name", 1), width, size=7.5, min_size=6, origin=v.employee.origin, role="employee")
    w.put("address", v.case(v.employee_address.one_line), "employee-address", "address:2", col, row("Address", 1), width, size=7.5, min_size=6, role="full")
    w.put("in-pan", v.employee_pan, "employee-pan", "pan:employee", col, row("Permanent Account Number", 1) - 9.3, width, size=8.5)
    # Part B summary: two quarters and the total. Columns from the ruled lines.
    for index, (baseline, quarter) in enumerate(((611, "Q3"), (632.5, "Q4"))):
        w.text(quarter, 60, baseline, 60, size=8)
        w.put("reference-number", v.receipts[index], f"receipt-q{index + 3}", f"ref:receipt{index}", 130, baseline, 132, size=8, role="tds-receipt-number")
        amounts(w, [(v.money(v.paid[index]), f"paid-q{index + 3}", 270, baseline, 57), (v.money(v.tax[index]), f"tds-q{index + 3}", 388, baseline, 57),
                    (v.money(v.tax[index]), f"deposited-q{index + 3}", 451, baseline, 86)])  # fmt: skip
    total_paid, total_tax = v.money(sum(v.paid)), v.money(sum(v.tax))
    amounts(w, [(total_paid, "paid-total", 270, 650.5, 57), (total_tax, "tds-total", 388, 650.5, 57), (total_tax, "deposited-total", 451, 650.5, 86)])

    page = document[1]
    w = Writer(doc, page, 1, v.font, v.upper)
    w.text("1", 60, 250, 55, size=8)
    amounts(w, [(total_tax, "challan-amount", 122, 250, 78), (total_tax, "challan-total", 122, 271, 78)])
    w.put("reference-number", v.bsr, "bsr-code", "ref:bsr", 207, 250, 64, size=8, role="bsr-code")
    w.put("date", v.deposited.form(v.date_style), "deposited-on", "date:deposited", 278, 250, 96, size=8, role="tax-deposit")
    w.put("reference-number", v.challan, "challan-serial", "ref:challan", 382, 250, 60, size=8, role="challan-serial")
    declaration(w, v, total_tax, top=300)

    page = document[4]
    declaration(Writer(doc, page, 4, v.font, v.upper), v, None, top=575)


def declaration(w: Writer, v: World, total: str | None, top: float) -> None:
    """Form 130's declaration. The paragraph's leaders are a few dots long: the signer's name goes on the
    first only when a spelling fits it; the sum goes on its leader; the deductor's name, PAN and capacity
    leaders are too short and stay empty. Place, date, name and designation go beside their labels."""
    signer, page = v.signer, w.page
    area = pymupdf.Rect(0, top, 600, top + 140)
    first = [r for r in w.leader_list if area.contains(r)][0]
    w.on_leader_first("person", names(signer, v.upper)[1:], "declaration-name", "person:2", first, size=7, min_size=6, origin=signer.origin, role="signatory")
    if total:
        rupee = [r for r in w.leader_list if area.contains(r) and r.y0 > first.y0 + 20][0]
        w.on_leader("amount", total, "declaration-sum", "amount:verified", rupee, size=7, min_size=6, role="tds-total")
    place = label_rect(page, "Place:", clip=area)
    date = label_rect(page, "Date:", clip=area)
    name = label_rect(page, "Name:", clip=area)
    designation = label_rect(page, "Designation:", clip=area)
    w.put("address", v.case(v.place), "place", "address:1", place.x1 + 4, place.y1 - 2.5, 140, size=8.5, role="part:place")
    w.put("date", v.signed.form(v.date_style), "signed-on", "date:signed", date.x1 + 4, date.y1 - 2.5, 140, size=8.5, role="signature")
    name_leader = leader_near(page, name)
    w.put("person", signer.upper, "name", "person:2", name_leader.x1 + 3, name.y1 - 2.5, 538 - name_leader.x1, size=8.5, origin=signer.origin, role="signatory")
    leader = leader_near(page, designation)
    w.put("designation", v.case(v.designation), "designation", "designation:1", leader.x1 + 3, designation.y1 - 2.5, 538 - leader.x1, size=8.5, role="signatory")
