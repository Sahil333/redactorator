"""ITR-1 (Sahaj) as filed: page 1 with Part A, the general information (name in first, middle
and last fields, date of birth, Aadhaar, contact, the address one part to a field) and the
income; page 2 with the tax deducted, the bank accounts and the verification, which names the
taxpayer's father. Labels follow the return's own; the layout is ours.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc, rng_for
from .base import LICENCE, Sheet, copy_number, day, esc, finish, inr, origins, paise

KIND = "itr1"
FY = 2025
EMPLOYMENT = ("Central Government", "State Government", "Public Sector Undertaking", "Others")


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    layout = ("grid", "list")[copy % 2]
    font = rng.choice(("arial", "helvetica") if layout == "grid" else ("times", "verdana"))
    ds = rng.choice(("slash", "dash", "mon"))
    variant = f"itr1-{layout}-{font}-{ds}"
    doc = Doc(doc_id, KIND, "IN", variant=variant, source=f"template in_templates.itr1, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)

    cycle = origins(KIND, copy, 2)
    person = W.in_person(rng, origin=next(cycle), age=(24, 58))
    father_origin = person.origin  # the father's name is drawn with the person, in the same group
    pan, aadhaar = W.pan_for(rng, person), W.aadhaar(rng)
    phone, email = W.in_phone(rng), W.email(rng, person=person, country="IN")
    home = W.in_address(rng, origin=person.origin)
    employer = W.in_business(rng)
    banks = [W.bank(rng, "IN")]
    while len(banks) < 2:
        bank = W.bank(rng, "IN")
        if bank.name != banks[0].name:
            banks.append(bank)
    links = {key: s.link(key) for key in ("person", "father", "pan", "address", "employer", "bank1", "bank2")}

    salary = paise(rng, 720_000, 2_400_000, 100)
    interest = paise(rng, 3_000, 38_000)
    standard = 75_000_00
    deduction = min(interest, 10_000_00)
    total = salary - standard + interest - deduction
    tds_salary = int(total * rng.uniform(0.04, 0.12)) // 100 * 100
    tds_bank = interest // 10 // 100 * 100
    tax = int((tds_salary + tds_bank) * rng.uniform(0.72, 0.96)) // 100 * 100
    refund = tds_salary + tds_bank - tax
    filed = datetime.date(FY + 1, 7, 1) + datetime.timedelta(days=rng.randint(0, 45))
    verified = filed + datetime.timedelta(days=rng.randint(1, 6))

    # ------------------------------------------------------------ page 1: Part A and the income
    names = {"First Name": person.first, "Middle Name": person.middle, "Last Name": person.last}
    name_cells = {label: (s.person(value, f"part-a.{label.split()[0].lower()}-name", links["person"], person.origin, "taxpayer") if value else "") for label, value in names.items()}
    born = s.put("date-of-birth", day(person.dob, ds), "part-a.dob", s.link("dob"))
    filed_text = s.date(day(filed, ds), "part-a.date-of-filing", "filing")
    fields = s.address_fields(home.fields(), "part-a.address", links["address"])
    country = s.address_fields({"country": "India" if layout == "grid" else "91-INDIA"}, "part-a.address", links["address"])["country"]
    general = [
        ("PAN", s.ident(pan, "part-a.pan", links["pan"])), *name_cells.items(),
        ("Date of Birth", born), ("Date of filing of return", filed_text),
        ("Aadhaar Number", s.ident(aadhaar, "part-a.aadhaar", form="spaced")), ("Mobile No.", s.ident(phone, "part-a.mobile", form="plain")),
        ("Email Address", s.ident(email, "part-a.email")),
        ("Flat / Door / Block No.", fields["flat"]), ("Name of Premises / Building / Village", fields["premises"]),
        ("Road / Street / Post Office", fields["road"]), ("Area / Locality", fields["area"]),
        ("Town / City / District", fields["town"]), ("State", fields["state"]), ("Country / Region", country), ("PIN Code", fields["pin"]),
        ("Residential Status", s.put("status", "Resident", "part-a.residential-status", role="residential")),
        ("Nature of employment", s.put("status", rng.choice(EMPLOYMENT), "part-a.nature-of-employment", role="employment")),
        ("Filed u/s", "139(1) - On or before due date"),
    ]  # fmt: skip
    if layout == "grid":
        cells = [f"<td><div class='lab small'>{esc(label)}</div><div class='val'>{value or '&nbsp;'}</div></td>" for label, value in general]
        rows = "".join("<tr>" + "".join(cells[i : i + 4]) + "</tr>" for i in range(0, len(cells), 4))
        part_a = f"<table class='ruled grid'>{rows}</table>"
    else:
        part_a = "<table class='lined'>" + "".join(f"<tr><td class='k'>{esc(label)}</td><td>{value}</td></tr>" for label, value in general) + "</table>"

    income = [
        ("B1", "Gross Salary: Salary as per section 17(1)", s.amount(inr(salary), "b1.salary", "salary")),
        ("", f"Name of Employer: {s.org(employer.name, 'b1.employer', links['employer'], employer.org_kind, 'employer')}", ""),
        ("", "Less: Standard deduction u/s 16(ia)", s.amount(inr(standard), "b1.standard-deduction", "deduction")),
        ("B2", "Income from Other Sources: Interest from saving account", s.amount(inr(interest), "b2.interest", "interest")),
        ("B3", "Gross Total Income", s.amount(inr(salary - standard + interest), "b3.gross-total", "income")),
        ("C", "Deduction u/s 80TTA", s.amount(inr(deduction), "c.80tta", "deduction")),
        ("D", "Total Income", s.amount(inr(total), "d.total-income", "income")),
        ("E", "Tax payable on total income, with cess", s.amount(inr(tax), "e.tax", "tax")),
        ("F", "Total TDS claimed", s.amount(inr(tds_salary + tds_bank), "f.tds", "tds")),
        ("G", "Refund", s.amount(inr(refund), "g.refund", "refund")),
    ]  # fmt: skip
    part_b = "<table class='ruled'>" + "".join(f"<tr><td class='code'>{code}</td><td>{label}</td><td class='num'>{value}</td></tr>" for code, label, value in income) + "</table>"
    ay = s.date(f"{FY + 1}-{(FY + 2) % 100:02d}", "assessment-year", "tax-year")
    page1 = f"""<div class="hd"><div class="small">INDIAN INCOME TAX RETURN</div><h1>ITR-1 SAHAJ</h1>
<div class="small">[For individuals being a resident (other than not ordinarily resident) having total income up to Rs. 50 lakh, having income from salaries, one house property, other sources (interest etc.), and agricultural income up to Rs. 5 thousand]</div>
<div class="b">Assessment Year {ay}</div></div>
<h2>PART A - GENERAL INFORMATION</h2>{part_a}
<h2>PART B - GROSS TOTAL INCOME AND COMPUTATION</h2>{part_b}"""

    # ------------------------------------------------------------ page 2: TDS, banks, verification
    s.page = 1
    tan = W.tan(rng, name=employer.name, city=rng.choice(W.TAN_CITIES))
    bank_tan = W.tan(rng, name=banks[0].name, city=rng.choice(W.TAN_CITIES))
    tds_rows = [
        (s.ident(tan, "tds1.tan"), s.org(employer.name, "tds1.deductor", links["employer"], employer.org_kind, "employer"), s.amount(inr(salary), "tds1.income", "salary"), s.amount(inr(tds_salary), "tds1.tds", "tds")),
        (s.ident(bank_tan, "tds2.tan"), s.org(banks[0].name, "tds2.deductor", links["bank1"], "bank", "bank"), s.amount(inr(interest), "tds2.income", "interest"), s.amount(inr(tds_bank), "tds2.tds", "tds")),
    ]  # fmt: skip
    tds = "".join(f"<tr><td>{i}</td><td>{a}</td><td>{b}</td><td class='num'>{c}</td><td class='num'>{d}</td></tr>" for i, (a, b, c, d) in enumerate(tds_rows, 1))
    bank_rows = []
    for index, bank in enumerate(banks, 1):
        ifsc, account = W.ifsc(rng, bank), W.in_account(rng, bank)
        kind = s.put("status", rng.choice(("Savings", "Current")) if index == 2 else "Savings", f"bank{index}.type", role="account-type")
        bank_rows.append(f"<tr><td>{index}</td><td>{s.ident(ifsc, f'bank{index}.ifsc')}</td><td>{s.org(bank.name, f'bank{index}.name', links[f'bank{index}'], 'bank', 'bank')}</td>"
                         f"<td>{s.ident(account, f'bank{index}.account')}</td><td>{kind}</td><td class='c'>{'Yes' if index == 1 else 'No'}</td></tr>")  # fmt: skip
    place = s.put("address", home.fields()["town"], "verification.place", links["address"], role="part:place")
    verify = f"""<p>I, {s.person(person.upper, "verification.name", links["person"], person.origin, "taxpayer")} son/daughter of
{s.person(person.father.upper(), "verification.father", links["father"], father_origin, "father")}, solemnly declare that to the best of my knowledge and belief,
the information given in the return is correct and complete and is in accordance with the provisions of the Income-tax Act, 1961.
I further declare that I am making this return in my capacity as Self and I am also competent to make this return and verify it.
I am holding permanent account number {s.ident(pan, "verification.pan", links["pan"])}.</p>
<table style="margin-top:6pt;width:70%"><tr><td class="k">Place</td><td>{place}</td></tr><tr><td class="k">Date</td><td>{s.date(day(filed, ds), "verification.date", "filing")}</td></tr></table>"""
    page2 = f"""<h2>SCHEDULE TDS - Details of Tax Deducted at Source</h2>
<table class="ruled"><tr><th>Sl.</th><th>TAN of the Deductor</th><th>Name of the Deductor</th><th class="r">Income chargeable</th><th class="r">Total tax deducted</th></tr>{tds}</table>
<h2>Details of all Bank Accounts held in India at any time during the previous year (excluding dormant accounts)</h2>
<table class="ruled"><tr><th>Sl.</th><th>IFS Code of the Bank</th><th>Name of the Bank</th><th>Account Number</th><th>Type of Account</th><th>Select for refund</th></tr>{"".join(bank_rows)}</table>
<h2>VERIFICATION</h2>{verify}
<h2>Filing details</h2>
<table class="lined" style="width:80%"><tr><td class="k">Acknowledgement Number</td><td>{s.ref("".join(str(rng.randint(0, 9)) for _ in range(15)), "ack.number", "acknowledgement-number")}</td></tr>
<tr><td class="k">Date of e-verification</td><td>{s.date(day(verified, ds), "ack.e-verified", "verification")}</td></tr>
<tr><td class="k">Mode of verification</td><td>Aadhaar OTP</td></tr></table>"""
    css = ".hd{text-align:center} .hd h1{font-size:15pt;margin:2pt 0} .grid td{width:25%;height:24pt} .val{font-weight:bold;margin-top:1pt} .k{width:52mm;color:#333} .code{width:9mm;font-weight:bold}"
    return finish(doc, css, font, [page1, page2])
