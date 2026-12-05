"""Form 26AS (copies 01, 02) and Form No. 168, the Annual Information Statement (03, 04).

26AS is drawn after the statement TRACES issues: the taxpayer's particulars, then Part I with
each deductor's totals and its booking rows, and the other parts on page 2. Form 168 copies the
notified page (blanks/in/form-no-168.pdf: Part A, the particulars of the person, and Part B, the
nature of information, in the notified order) on page 1, and on page 2 the information under
the first four heads of Part B, laid out the way the AIS prints it. The layout is copied, not
the file. Two pages each, the break forced by the page frame.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc, rng_for
from .base import LICENCE, Sheet, copy_number, day, esc, finish, inr, origins, paise

KIND = "form26as"
FY = 2025  # FY 2025-26, AY 2026-27
FY_START, FY_END = datetime.date(FY, 4, 1), datetime.date(FY + 1, 3, 31)


def _date_in(rng, start: datetime.date, end: datetime.date) -> datetime.date:
    return start + datetime.timedelta(days=rng.randint(0, (end - start).days))


def _orgs(rng):
    """The employer, two banks and a company paying a dividend, all different."""
    employer = W.in_business(rng)
    banks = [W.bank(rng, "IN")]
    while len(banks) < 2:
        bank = W.bank(rng, "IN")
        if bank.name != banks[0].name:
            banks.append(bank)
    company = W.in_business(rng)
    while company.name == employer.name:
        company = W.in_business(rng)
    return employer, banks, company


def _deductors(rng, employer, banks, company):
    """Each deductor with its TAN, section and booking rows (amount paid, tax deducted, dates) in paise."""
    out = []
    plan = [(employer, "192", 4, (180_000, 420_000), 0.08), (banks[0], "194A", rng.randint(1, 2), (12_000, 70_000), 0.10)]
    plan += [(banks[1], "194A", 1, (11_000, 45_000), 0.10), (company, "194", 1, (6_000, 40_000), 0.10)]
    for org, section, count, (low, high), rate in plan:
        rows = []
        for _ in range(count):
            paid = paise(rng, low, high)
            rows.append({"paid": paid, "tds": int(paid * rate) // 100 * 100, "on": _date_in(rng, FY_START, FY_END - datetime.timedelta(days=20))})
        rows.sort(key=lambda row: row["on"])
        for row in rows:
            row["booked"] = row["on"] + datetime.timedelta(days=rng.randint(8, 40))
        out.append({"org": org, "tan": W.tan(rng, name=org.name, city=rng.choice(W.TAN_CITIES)), "section": section, "rows": rows})
    return out


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    ais = copy >= 3
    layout = ("grid", "nested", "notified", "portal")[copy - 1]
    font = rng.choice(("times", "georgia") if ais else ("helvetica", "arial", "verdana"))
    rule = "ruled" if ais or rng.random() < 0.6 else "lined"
    date_style = rng.choice(("dash", "mon", "slash"))
    variant = f"{'form168' if ais else '26as'}-{layout}-{font}-{rule}-{date_style}"
    doc = Doc(doc_id, KIND, "IN", variant=variant, source=f"template in_templates.form26as, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)

    cycle = origins(KIND, copy, 1)
    person = W.in_person(rng, origin=next(cycle))
    pan = W.pan_for(rng, person)
    home = W.in_address(rng, length="long" if copy % 2 else None, origin=person.origin)
    employer, banks, company = _orgs(rng)
    deductors = _deductors(rng, employer, banks, company)
    links = {"person": s.link("person"), "pan": s.link("pan"), "address": s.link("address")}
    for entry in deductors:
        entry["link"], entry["tan_link"] = s.link("org"), s.link("tan")

    if ais:
        pages = _form168(s, rng, layout, rule, date_style, person, pan, home, deductors, links)
        css = ".title{text-align:center;font-weight:bold;font-size:11.5pt;margin:0} .see{text-align:center;font-weight:bold;margin:2pt 0} .ty{text-align:right;margin:6pt 0 10pt 0} .rowno{width:11mm} .lab168{width:62mm} .partb td{padding:4pt 5pt} .sub td,.sub th{font-size:8pt} h2{margin-top:10pt}"
    else:
        pages = _form26as(s, rng, layout, rule, date_style, person, pan, home, deductors, links)
        css = ".banner{text-align:center} .banner h1{font-size:14pt} .k{width:38mm;color:#333} .det td,.det th{font-size:7.8pt} .sum td:nth-child(2),.sum th:nth-child(2){width:30%} .sum th,.det th{background:#e8e8e8} .dhead{margin:6pt 0 2pt 0;font-weight:bold}"
    return finish(doc, css, font, pages)


# --------------------------------------------------------------------------- Form 26AS


def _form26as(s: Sheet, rng, layout, rule, ds, person, pan, home, deductors, links) -> list[str]:
    name = s.person(person.upper, "assessee.name", links["person"], person.origin, "taxpayer")
    updated = s.date(day(datetime.date(FY + 1, rng.randint(5, 9), rng.randint(1, 28)), ds), "data-updated-till", "statement")
    head = f"""<div class="banner"><h1>Form 26AS</h1><div class="b">Annual Tax Statement</div>
<div class="small">See Section 203AA and second provision to Section 206C(5) of the Income Tax Act, 1961</div>
<div class="small">Data updated till {updated}</div></div>
<table class="{rule}" style="margin-top:8pt">
<tr><td class="k">Permanent Account Number (PAN)</td><td>{s.ident(pan, "assessee.pan", links["pan"])}</td><td class="k">Current Status of PAN</td><td>{s.put("status", "Active", "pan-status", role="pan-status")}</td></tr>
<tr><td class="k">Financial Year</td><td>{s.date(f"{FY}-{(FY + 1) % 100:02d}", "financial-year", "tax-year")}</td><td class="k">Assessment Year</td><td>{s.date(f"{FY + 1}-{(FY + 2) % 100:02d}", "assessment-year", "tax-year")}</td></tr>
<tr><td class="k">Name of Assessee</td><td colspan="3">{name}</td></tr>
<tr><td class="k">Address of Assessee</td><td colspan="3">{s.address_full(home.one_line.upper(), "assessee.address", links["address"])}</td></tr>
</table>
<p class="small muted">Above data / status of PAN is as per PAN details. For any changes in data as mentioned above, you may submit request for corrections.</p>"""

    summary_head = "<tr><th>Sr. No.</th><th>Name of Deductor</th><th>TAN of Deductor</th><th class='r'>Total Amount Paid / Credited</th><th class='r'>Total Tax Deducted</th><th class='r'>Total TDS Deposited</th></tr>"
    detail_head = "<tr><th>Sr. No.</th><th>Section</th><th>Transaction Date</th><th>Status of Booking</th><th>Date of Booking</th><th>Remarks</th><th class='r'>Amount Paid / Credited</th><th class='r'>Tax Deducted</th><th class='r'>TDS Deposited</th></tr>"

    def summary_row(index, entry):
        paid = sum(row["paid"] for row in entry["rows"])
        tds = sum(row["tds"] for row in entry["rows"])
        org = entry["org"]
        return (f"<tr><td>{index}</td><td>{s.org(org.upper, f'deductor{index}.name', entry['link'], org.org_kind, 'deductor')}</td>"
                f"<td>{s.ident(entry['tan'], f'deductor{index}.tan', entry['tan_link'])}</td><td class='num'>{s.amount(inr(paid), f'deductor{index}.total-paid', 'paid')}</td>"
                f"<td class='num'>{s.amount(inr(tds), f'deductor{index}.total-tds', 'tds')}</td><td class='num'>{s.amount(inr(tds), f'deductor{index}.total-deposited', 'tds')}</td></tr>")  # fmt: skip

    def detail_rows(index, entry):
        out = []
        for number, row in enumerate(entry["rows"], 1):
            slot = f"deductor{index}.row{number}"
            out.append(f"<tr><td>{number}</td><td>{entry['section']}</td><td class='nw'>{s.date(day(row['on'], ds), slot + '.date', 'transaction')}</td><td class='c'>F</td>"
                       f"<td class='nw'>{s.date(day(row['booked'], ds), slot + '.booked', 'booking')}</td><td>-</td><td class='num'>{s.amount(inr(row['paid']), slot + '.paid', 'paid')}</td>"
                       f"<td class='num'>{s.amount(inr(row['tds']), slot + '.tds', 'tds')}</td><td class='num'>{s.amount(inr(row['tds']), slot + '.deposited', 'tds')}</td></tr>")  # fmt: skip
        return "".join(out)

    part1 = "<h2>PART-I - Details of Tax Deducted at Source</h2>"
    if layout == "grid":
        part1 += f"<table class='{rule} sum'>{summary_head}{''.join(summary_row(i, e) for i, e in enumerate(deductors, 1))}</table>"
        for index, entry in enumerate(deductors, 1):
            org = entry["org"]
            part1 += (f"<div class='dhead'>{index}. {s.org(org.upper, f'deductor{index}.detail-name', entry['link'], org.org_kind, 'deductor')} "
                      f"({s.ident(entry['tan'], f'deductor{index}.detail-tan', entry['tan_link'])})</div><table class='{rule} det'>{detail_head}{detail_rows(index, entry)}</table>")  # fmt: skip
    else:
        for index, entry in enumerate(deductors, 1):
            part1 += f"<table class='{rule} sum' style='margin-top:6pt'>{summary_head}{summary_row(index, entry)}</table><table class='{rule} det'>{detail_head}{detail_rows(index, entry)}</table>"

    s.page = 1
    none = "<p class='small'>No Transactions Present</p>"
    if layout == "nested":
        part4 = _sale_of_property(s, rng, rule, ds)
    else:
        part4 = none
    tax_paid = _tax_paid(s, rng, rule, ds, labels=("Major Head", "Minor Head", "Tax", "Surcharge", "Education Cess", "Total Tax", "BSR Code", "Date of Deposit", "Challan Serial Number"))
    refund = _refund(s, rng, rule, ds)
    page2 = f"""<h2>PART-II - Details of Tax Deducted at Source for 15G / 15H</h2>{none}
<h2>PART-III - Details of Transactions under Proviso to section 194B / First Proviso to sub-section (1) of section 194R / Proviso to sub-section (1) of section 194S / sub-section (2) of section 194BA</h2>{none}
<h2>PART-IV - Details of Tax Deducted at Source u/s 194IA / 194IB / 194M / 194S (For Seller of Property / Landlord of Property / Contractors or Professionals / Seller of Virtual Digital Asset)</h2>{part4}
<h2>PART-V - Details of Transactions under Proviso to sub-section (1) of section 194S as per Form-26QE</h2>{none}
<h2>PART-VI - Details of Tax Collected at Source</h2>{none}
<h2>PART-VII - Details of Paid Refund</h2>{refund}
<h2>PART-VIII - Details of Tax Deducted at Source u/s 194IA / 194IB / 194M / 194S (For Buyer of Property / Tenant of Property / Deductor of Contractors or Professionals / Buyer of Virtual Digital Asset)</h2>{none}
<h2>PART-IX - Details of Transactions / Demand Payments under Proviso to section 194S as per Form 26QE</h2>{none}
<h2>PART-X - TDS / TCS Defaults (Processing of Statements)</h2>{none}
<h2>Details of Tax Paid (other than TDS or TCS)</h2>{tax_paid}
<h3>Legends used in Form 26AS</h3>
<table class="{rule} small"><tr><th>Legend</th><th>Description</th><th>Definition</th></tr>
<tr><td>U</td><td>Unmatched</td><td>Deductors have not deposited taxes or have furnished incorrect particulars of tax payment.</td></tr>
<tr><td>P</td><td>Provisional</td><td>Provisional tax credit is effected only for TDS / TCS Statements filed by Government deductors.</td></tr>
<tr><td>F</td><td>Final</td><td>In case of non-government deductors, payment details of TDS / TCS deposited in bank by deductor have matched with the payment details mentioned in the TDS / TCS statement.</td></tr>
<tr><td>O</td><td>Overbooked</td><td>Payment details of TDS / TCS deposited in bank by deductor have matched with details mentioned in the statement, but the amount is over claimed.</td></tr></table>"""
    return [head + part1, page2]


def _sale_of_property(s: Sheet, rng, rule, ds) -> str:
    """A buyer who deducted tax on a flat the taxpayer sold: a second person, with a PAN."""
    buyer = W.in_person(rng, origin=rng.choice(W.IN_ORIGINS))
    pan = W.pan_for(rng, buyer)
    total = paise(rng, 5_500_000, 12_000_000, 1000)
    tds = total // 100
    when = _date_in(rng, FY_START, FY_END)
    link = s.link("person")
    return (f"<table class='{rule} det'><tr><th>Sr. No.</th><th>Acknowledgement Number</th><th>Name of Deductor</th><th>PAN of Deductor</th><th>Transaction Date</th>"
            f"<th class='r'>Total Transaction Amount</th><th class='r'>Total TDS Deposited</th></tr><tr><td>1</td><td>{s.ref(_ack(rng), 'part4.ack', 'acknowledgement-number')}</td>"
            f"<td>{s.person(buyer.upper, 'part4.buyer', link, buyer.origin, 'buyer')}</td><td>{s.ident(pan, 'part4.buyer-pan')}</td>"
            f"<td class='nw'>{s.date(day(when, ds), 'part4.date', 'transaction')}</td><td class='num'>{s.amount(inr(total), 'part4.total', 'sale-consideration')}</td>"
            f"<td class='num'>{s.amount(inr(tds), 'part4.tds', 'tds')}</td></tr></table>")  # fmt: skip


def _ack(rng) -> str:
    return "".join(rng.choice("ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(2)) + "".join(str(rng.randint(0, 9)) for _ in range(8))


def _tax_paid(s: Sheet, rng, rule, ds, labels) -> str:
    """One advance-tax or self-assessment challan."""
    tax = paise(rng, 8_000, 90_000, 100)
    cess = tax * 4 // 100 // 100 * 100
    when = _date_in(rng, datetime.date(FY, 6, 1), FY_END)
    cells = ["0021", "100", s.amount(inr(tax), "challan.tax", "tax"), "-", s.amount(inr(cess), "challan.cess", "cess"), s.amount(inr(tax + cess), "challan.total", "tax-paid"),
             s.ref(W.ref(rng, "bsr-code").value, "challan.bsr", "bsr-code"), s.date(day(when, ds), "challan.date", "deposit"), s.ref(W.ref(rng, "challan-serial").value, "challan.serial", "challan-serial")]  # fmt: skip
    return f"<table class='{rule} det'><tr><th>Sr. No.</th>{''.join(f'<th>{label}</th>' for label in labels)}</tr><tr><td>1</td>{''.join(f'<td>{cell}</td>' for cell in cells)}</tr></table>"


def _refund(s: Sheet, rng, rule, ds) -> str:
    amount = paise(rng, 1_500, 40_000)
    interest = amount * rng.randint(2, 9) // 100
    when = _date_in(rng, FY_START, FY_END)
    return (f"<table class='{rule} det'><tr><th>Sr. No.</th><th>Assessment Year</th><th>Mode</th><th>Refund Issued</th><th>Nature of Refund</th><th class='r'>Amount of Refund</th>"
            f"<th class='r'>Interest</th><th>Date of Payment</th><th>Remarks</th></tr><tr><td>1</td><td>{s.date(f'{FY}-{(FY + 1) % 100:02d}', 'refund.ay', 'tax-year')}</td><td>ECS</td><td>IT</td>"
            f"<td>-</td><td class='num'>{s.amount(inr(amount), 'refund.amount', 'refund')}</td><td class='num'>{s.amount(inr(interest), 'refund.interest', 'interest')}</td>"
            f"<td class='nw'>{s.date(day(when, ds), 'refund.date', 'payment')}</td><td>-</td></tr></table>")  # fmt: skip


# --------------------------------------------------------------------------- Form No. 168


def _form168(s: Sheet, rng, layout, rule, ds, person, pan, home, deductors, links) -> list[str]:
    phone = W.in_phone(rng)
    email = W.email(rng, person=person, country="IN")
    name = person.upper if layout == "portal" else person.full
    head = f"""<p class="title">FORM NO. 168</p><p class="see">[<i>See</i> rule 245]</p><p class="title">Annual Information Statement</p>
<p class="ty">Tax Year: {s.date(f"{FY}-{(FY + 1) % 100:02d}", "tax-year", "tax-year")}</p>
<table class="ruled"><tr><th class="rowno">Row No.</th><th colspan="3">Part A: Particulars of the Person</th></tr>
<tr><td class="b">1.</td><td class="lab168">Name</td><td colspan="2">{s.person(name, "part-a.name", links["person"], person.origin, "taxpayer")}</td></tr>
<tr><td class="b">2.</td><td>Date of Birth / Incorporation</td><td colspan="2">{s.put("date-of-birth", day(person.dob, ds), "part-a.dob", s.link("dob"))}</td></tr>
<tr><td class="b">3.</td><td>Address</td><td colspan="2">{s.address_full(home.one_line, "part-a.address", links["address"])}</td></tr>
<tr><td class="b">4.</td><td>PAN</td><td colspan="2">{s.ident(pan, "part-a.pan", links["pan"])}</td></tr>
<tr><td class="b">5.</td><td>Email id</td><td colspan="2">{s.ident(email, "part-a.email")}</td></tr>
<tr><td class="b">6.</td><td>Contact Number</td><td class="small">Country Code &nbsp; +91</td><td>Number &nbsp; {s.ident(phone, "part-a.phone", form="plain")}</td></tr></table>
<table class="ruled partb" style="margin-top:22pt"><tr><th class="rowno c"><i>Sl. No.</i></th><th class="c">Part B: Nature of Information</th></tr>
<tr><td class="c b">1.</td><td>Information relating to tax deducted or collected at source</td></tr>
<tr><td class="c b">2.</td><td>Information relating to specified financial transaction</td></tr>
<tr><td class="c b">3.</td><td>Information relating to payment of taxes</td></tr>
<tr><td class="c b">4.</td><td>Information relating to demand and refund</td></tr>
<tr><td class="c b">5.</td><td>Information relating to pending proceedings</td></tr>
<tr><td class="c b">6.</td><td>Information relating to completed proceedings</td></tr>
<tr><td class="c b">7.</td><td>Any other information in relation to sub-rule (2) of rule 245</td></tr></table>"""

    s.page = 1
    tds_rows = []
    for index, entry in enumerate(deductors, 1):
        org, slot = entry["org"], f"tds{index}"
        paid = sum(row["paid"] for row in entry["rows"])
        tds = sum(row["tds"] for row in entry["rows"])
        source = s.org(org.upper, slot + ".source", entry["link"], org.org_kind, "deductor")
        tan = s.ident(entry["tan"], slot + ".tan", entry["tan_link"])
        code = f"TDS-{entry['section']}"
        source_cells = f"<td>{source} ({tan})</td>" if layout == "portal" else f"<td>{source}</td><td>{tan}</td>"
        tds_rows.append(f"<tr><td>{index}</td><td>{code}</td>{source_cells}"
                        f"<td class='num'>{s.amount(inr(paid), slot + '.paid', 'paid')}</td><td class='num'>{s.amount(inr(tds), slot + '.tds', 'tds')}</td></tr>")  # fmt: skip
    source_head = "<th>Information Source</th>" if layout == "portal" else "<th>Information Source</th><th>TAN</th>"
    part1 = f"<table class='ruled sub'><tr><th>Sr.</th><th>Information Code</th>{source_head}<th class='r'>Amount Paid / Credited</th><th class='r'>TDS Deducted</th></tr>{''.join(tds_rows)}</table>"

    # SFT: interest reported by both banks and the dividend by the company. The banks' and the
    # company's PANs are printed in the portal layout.
    sft_rows = []
    for index, entry in enumerate(deductors[1:], 1):
        org, slot = entry["org"], f"sft{index}"
        code, what = ("SFT-016", "Interest from savings bank") if org.org_kind == "bank" else ("SFT-015", "Dividend")
        source = s.org(org.upper, slot + ".source", entry["link"], org.org_kind, "deductor")
        if layout == "portal":
            source += f" ({s.ident(W.pan_for(rng, org), slot + '.pan')})"
        amount = paise(rng, 2_000, 95_000)
        sft_rows.append(f"<tr><td>{index}</td><td>{code}</td><td>{what}</td><td>{source}</td><td class='num'>{s.amount(inr(amount), slot + '.amount', 'reported-value')}</td></tr>")
    part2 = f"<table class='ruled sub'><tr><th>Sr.</th><th>Information Code</th><th>Information Description</th><th>Information Source</th><th class='r'>Amount</th></tr>{''.join(sft_rows)}</table>"
    part3 = _tax_paid(s, rng, "ruled sub", ds, labels=("Major Head", "Minor Head", "Tax", "Surcharge", "Cess", "Total", "BSR Code", "Date of Deposit", "Challan No."))
    part4 = _refund(s, rng, "ruled sub", ds)
    none = "<p class='small'>No information available</p>"
    page2 = f"""<p class="title">Annual Information Statement</p><p class="see">Part B: Information</p>
<h2>1. Information relating to tax deducted or collected at source</h2>{part1}
<h2>2. Information relating to specified financial transaction</h2>{part2}
<h2>3. Information relating to payment of taxes</h2>{part3}
<h2>4. Information relating to demand and refund</h2>{part4}
<h2>5. Information relating to pending proceedings</h2>{none}
<h2>6. Information relating to completed proceedings</h2>{none}
<h2>7. Any other information in relation to sub-rule (2) of rule 245</h2>{none}
<p class="small muted" style="margin-top:12pt">The information is as reported by the reporting entities. The person may give feedback on any information shown above.</p>"""
    return [head, page2]
