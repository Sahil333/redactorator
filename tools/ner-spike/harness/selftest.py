"""Six small documents for testing the harness end to end, in a scratch data folder.

    REDACTORATOR_DATA=<scratch folder> uv run python -m harness.selftest

They are not part of the set and say nothing about the model: they only exercise every path of
the harness (persons of several origins and roles, a narration-cut name, addresses whole and in
boxes, a PIN one digit to a box, organisations of each kind, a printed public body that is not
planted, identifiers and side kinds, US and IN). Refuses to write into the real data folder.
"""

from __future__ import annotations

import sys
from pathlib import Path

from synth.common import DEFAULT_SEED, Doc, data_dir
from synth.htmlpdf import render_many
from synth.locate import extract_text, locate

STYLE = "<style>@page{size:Letter;margin:15mm} body{font-family:Helvetica;font-size:10pt} td{border:1px solid #999;padding:2pt 6pt} .b{break-before:page}</style>"
LICENCE = "made for the harness self-test; no real person"


def _doc(doc_id: str, kind: str, country: str) -> Doc:
    return Doc(doc_id, kind, country, variant="selftest", source="harness self-test", licence=LICENCE, seed=DEFAULT_SEED)


def us_letter() -> tuple[Doc, str]:
    d = _doc("hs-us-letter", "us-engagement-letter", "US")
    p = lambda *a, **k: d.plant(*a, **k).replace("&", "&amp;")  # noqa: E731
    firm = p("organisation", "Hartwell & Okafor LLP", 0, "firm", "org:1", org_kind="employer-or-client")
    addr = p("address", "1200 Main St Ste 4 Dayton, OH 45402", 0, "firm-address", "address:1", role="full")
    client = p("person", "Maria T Okafor", 0, "client", "person:1", origin="us-west-african", role="client")
    partner = p("person", "Daniel Reyes-Garcia", 0, "partner", "person:2", origin="us-hispanic", role="signatory")
    title = p("designation", "Engagement Partner", 0, "title", "designation:1")
    fee = p("amount", "$4,750.00", 0, "fee", "amount:1")
    dated = p("date", "March 3, 2026", 0, "dated", "date:1", role="issue")
    email = p("email", "dreyes@hartwellokafor.com", 0, "email", "email:1")
    phone = p("phone", "(937) 555-0142", 0, "phone", "phone:1")
    client2 = p("person", "Okafor", 1, "salutation", "person:1", origin="us-west-african", role="client")
    ein = p("us-ein", "31-4417726", 1, "ein", "ein:1")
    html = f"""<html><head>{STYLE}</head><body><p>{firm}<br>1200 Main St Ste 4<br>Dayton, OH 45402<br>{phone} · {email}</p>
    <p>{dated}</p><p>Dear {client},</p><p>This letter confirms that we will prepare your returns for filing with the Internal Revenue Service. Our fee is {fee}.</p>
    <p>{partner}<br>{title}</p><p class="b">Ms {client2}, our employer identification number is {ein}.</p></body></html>"""
    del addr
    return d, html


def us_register() -> tuple[Doc, str]:
    d = _doc("hs-us-register", "us-payroll-register", "US")
    p = d.plant
    employer = p("organisation", "Cedar Ridge Dental PC", 0, "employer", "org:1", org_kind="employer-or-client")
    bank = p("organisation", "Fifth Third Bank", 0, "bank", "org:2", org_kind="bank")
    people = [("CHEN, WEI L", "us-east-asian", "602-11-4471", "Hygienist", "$3,104.17"), ("NOWAK, ANNA", "us-eastern-european", "511-62-9013", "Office Manager", "$4,012.50"),
              ("HADDAD, SAMIR", "us-arabic", "430-27-8890", "Dental Assistant", "$2,388.00"), ("JOHNSON, TAMIKA R", "us-african-american", "219-84-5536", "Receptionist", "$2,150.25"),
              ("O'BRIEN, KEVIN", "us-anglo", "377-19-2045", "Associate Dentist", "$9,870.00")]
    rows = ""
    for i, (name, origin, ssn, job, pay) in enumerate(people):
        rows += f"<tr><td>{p('person', name, 0, f'row{i}', f'person:{i+1}', origin=origin, role='employee')}</td><td>{p('us-ssn', ssn, 0, f'ssn{i}', f'ssn:{i+1}')}</td><td>{p('designation', job, 0, f'job{i}', f'designation:{i+1}')}</td><td>{p('amount', pay, 0, f'pay{i}', f'amount:{i+1}')}</td></tr>"
    html = f"""<html><head>{STYLE}</head><body><p>{employer} — payroll register</p><p>Paid through {bank}</p>
    <table><tr><td>Employee</td><td>SSN</td><td>Job</td><td>Net pay</td></tr>{rows}</table></body></html>"""
    return d, html


def in_salary_slip() -> tuple[Doc, str]:
    d = _doc("hs-in-slip", "in-salary-slip", "IN")
    p = d.plant
    employer = p("organisation", "Sundaram Textiles Private Limited", 0, "employer", "org:1", org_kind="employer-or-client")
    addr = "Plot No. 14, SIDCO Industrial Estate, Ambattur, Chennai, Tamil Nadu 600098"
    p("address", addr, 0, "employer-address", "address:1", role="full")
    name = p("person", "Karthikeyan Subramaniam", 0, "employee", "person:1", origin="in-tamil", role="employee")
    father = p("person", "Subramaniam Ramasamy", 0, "father", "person:2", origin="in-tamil", role="father")
    pan = p("in-pan", "BQZPK4417M", 0, "pan", "pan:1")
    job = p("designation", "Senior Dyeing Supervisor", 0, "designation", "designation:1")
    gender = p("gender", "Male", 0, "gender", "gender:1")
    joined = p("date", "12-07-2019", 0, "joined", "date:1", role="joining")
    dob = p("date-of-birth", "04-11-1986", 0, "dob", "dob:1")
    gross = p("amount", "₹68,450", 0, "gross", "amount:1")
    empno = p("reference-number", "STPL-04471", 0, "employee-number", "ref:1", role="employee-number")
    html = f"""<html><head>{STYLE}</head><body><p>{employer}<br>{addr}</p><p>Salary slip, this month</p>
    <table><tr><td>Name</td><td>{name}</td></tr><tr><td>Father's name</td><td>{father}</td></tr><tr><td>Employee no.</td><td>{empno}</td></tr>
    <tr><td>PAN</td><td>{pan}</td></tr><tr><td>Designation</td><td>{job}</td></tr><tr><td>Gender</td><td>{gender}</td></tr>
    <tr><td>Date of joining</td><td>{joined}</td></tr><tr><td>Date of birth</td><td>{dob}</td></tr><tr><td>Gross</td><td>{gross}</td></tr></table>
    <p>Tax deducted is paid to the Income Tax Department.</p></body></html>"""
    return d, html


def in_form() -> tuple[Doc, str]:
    """An address in boxes, part by part, and a PIN written one digit to a box."""
    d = _doc("hs-in-form", "in-form-60", "IN")
    p = d.plant
    name = p("person", "Ananya Chatterjee", 0, "name", "person:1", origin="in-bengali-odia-assamese", role="declarant")
    father = p("person", "Subhash Chandra Chatterjee", 0, "father", "person:2", origin="in-bengali-odia-assamese", role="father")
    parts = [("part:flat", "Flat 3B"), ("part:premises", "Lake View Residency"), ("part:road", "Rash Behari Avenue"), ("part:area", "Ballygunge"),
             ("part:town", "Kolkata"), ("part:state", "West Bengal"), ("part:country", "India")]
    cells = "".join(f"<tr><td>{role.split(':')[1].title()}</td><td>{p('address', value, 0, role, 'address:1', role=role)}</td></tr>" for role, value in parts)
    pin = p("address", "700019", 0, "pin", "address:1", role="part:pin", spaced=True)
    boxes = "".join(f"<td>{digit}</td>" for digit in pin)
    nationality = p("nationality", "Indian", 0, "nationality", "nationality:1")
    status = p("status", "Resident", 0, "status", "status:1", role="residential-status")
    dob = p("date-of-birth", "17/02/1991", 0, "dob", "dob:1")
    aadhaar = p("in-aadhaar", "4721 8830 1946", 0, "aadhaar", "aadhaar:1")
    html = f"""<html><head>{STYLE}</head><body><p>FORM NO. 60, Income-tax Department</p><table><tr><td>Name</td><td>{name}</td></tr>
    <tr><td>Father's name</td><td>{father}</td></tr>{cells}</table><table><tr><td>PIN</td>{boxes}</tr></table>
    <table><tr><td>Nationality</td><td>{nationality}</td></tr><tr><td>Residential status</td><td>{status}</td></tr><tr><td>Date of birth</td><td>{dob}</td></tr>
    <tr><td>Aadhaar</td><td>{aadhaar}</td></tr></table></body></html>"""
    return d, html


def in_bank_statement() -> tuple[Doc, str]:
    d = _doc("hs-in-bank", "in-bank-statement", "IN")
    p = d.plant
    bank = p("organisation", "State Bank of India", 0, "bank", "org:1", org_kind="bank")
    holder = p("person", "Rajesh Kumar Yadav", 0, "holder", "person:1", origin="in-hindi-belt", role="account-holder")
    addr = "House No. 221, Gali No. 4, Shastri Nagar, Kanpur, Uttar Pradesh 208005"
    p("address", addr, 0, "holder-address", "address:1", role="full")
    account = p("in-bank-account", "30418827715", 0, "account", "account:1")
    ifsc = p("in-ifsc", "SBIN0001842", 0, "ifsc", "ifsc:1")
    lines = [("NEFT/N1234/PRIYA SHARM", "person", "PRIYA SHARM", "in-hindi-belt"), ("UPI/4412/MOHD IRFAN QURE", "person", "MOHD IRFAN QURE", "in-hindi-belt"),
             ("IMPS/88/SURESH NAI", "person", "SURESH NAI", "in-kannada-malayalam")]
    rows = ""
    for i, (text, _, cut, origin) in enumerate(lines):
        prefix = text[: -len(cut)]
        rows += f"<tr><td>{p('date', f'0{i+2}-11-2026', 0, f'date{i}', f'date:{i+1}', role='transaction')}</td><td>{prefix}{p('person', cut, 0, f'narration{i}', f'person:{i+2}', origin=origin, role='narration-cut')}</td><td>{p('amount', f'{(i+1)*1250}.00', 0, f'amt{i}', f'amount:{i+1}')}</td></tr>"
    employer = p("organisation", "Ganga Agro Foods Ltd", 0, "credit", "org:2", org_kind="employer-or-client")
    tax = p("organisation", "Central Board of Direct Taxes", 0, "debit", "org:3", org_kind="public-body")
    html = f"""<html><head>{STYLE}</head><body><p>{bank}</p><p>{holder}<br>{addr}</p><p>Account {account} · IFSC {ifsc}</p>
    <table>{rows}<tr><td>Salary from {employer}</td></tr><tr><td>Advance tax to {tax}</td></tr></table></body></html>"""
    return d, html


def us_intake() -> tuple[Doc, str]:
    d = _doc("hs-us-intake", "us-intake-sheet", "US")
    p = d.plant
    rows = [
        ("Taxpayer", p("person", "Linh Thi Nguyen", 0, "taxpayer", "person:1", origin="us-east-asian", role="taxpayer")),
        ("Second taxpayer", p("person", "Marcus J Whitfield", 0, "spouse", "person:2", origin="us-anglo", role="spouse")),
        ("Relationship", p("relationship", "Spouse", 0, "relationship", "rel:1")),
        ("Street", p("address", "4518 Juniper Hollow Rd", 0, "street", "address:1", role="part:street")),
        ("City, state, ZIP", p("address", "Boise, ID 83709", 0, "csz", "address:1", role="part:city-state-zip")),
        ("Filing status", p("status", "Married filing jointly", 0, "filing", "status:1", role="filing-status")),
        ("Dependent", p("person", "Aiden Nguyen-Whitfield", 0, "dependent", "person:3", origin="us-east-asian", role="dependent")),
        ("Employer", p("organisation", "Treasure Valley Credit Union", 0, "employer", "org:1", org_kind="bank")),
        ("Date of birth", p("date-of-birth", "09/22/1984", 0, "dob", "dob:1")),
        ("SSN", p("us-ssn", "547-30-1182", 0, "ssn", "ssn:1")),
    ]
    body = "".join(f"<tr><td>{label}</td><td>{value}</td></tr>" for label, value in rows)
    html = f"<html><head>{STYLE}</head><body><p>Client intake sheet (Department of the Treasury forms to follow)</p><table>{body}</table></body></html>"
    return d, html


def in_ledger() -> tuple[Doc, str]:
    """Three pages with a running footer and a page number, and a name split across a page break
    (page 1 prints its footer first, so the name is the last line before the break)."""
    d = _doc("hs-in-ledger", "in-ledger", "IN")
    p = d.plant
    pages = []
    names = [("Lakshmi Narayanan Iyer", "in-tamil"), ("Gurpreet Singh Sandhu", "in-hindi-belt"), ("Meenakshi Sundaram Pillai", "in-tamil"), ("Arjun Mehta", "in-gujarati-marathi")]
    for page in range(3):
        firm = p("organisation", "Iyer Kulkarni and Associates", page, f"footer{page}", "org:1", org_kind="employer-or-client")
        body = ""
        for i, (name, origin) in enumerate(names):
            amount = p("amount", f"{(page + 1) * 1000 + i * 37}.50", page, f"amt{page}{i}", f"amount:{page}{i}")
            person = p("person", name, page, f"party{page}{i}", f"person:{i}", origin=origin, role="party")
            body += f"<p>Received from {person} the sum of Rs. {amount} towards fees.</p>"
        if page == 0:
            body += f"<p>Payee: {p('person', 'Venkata Subba', 0, 'split-end', 'person:9', origin='in-telugu', role='split:page-end')}</p>"
        if page == 1:
            body = f"<p>{p('person', 'Rao Chintalapudi', 1, 'split-start', 'person:9', origin='in-telugu', role='split:page-start')}, as above.</p>" + body
        footer = f"<p>{firm}</p><p>Page {page + 1} of 3</p>"
        # Page 1 puts its footer first, so the split name is the last text of the page.
        pages.append(f"<div{' class=b' if page else ''}>{footer + body if page == 0 else body + footer}</div>")
    return d, f"<html><head>{STYLE}</head><body>{''.join(pages)}</body></html>"


MAKERS = (in_ledger, us_letter, us_register, in_salary_slip, in_form, in_bank_statement, us_intake)


def main() -> int:
    data = data_dir()
    if data.resolve() == Path("~/redactorator-data/phase-6").expanduser().resolve():
        sys.exit("set REDACTORATOR_DATA to a scratch folder; this never writes into the real data folder")
    made = [maker() for maker in MAKERS]
    render_many([(html, doc.pdf_path, "Letter") for doc, html in made])
    for doc, _ in made:
        doc.save_plants()
    extract_text([doc.doc_id for doc, _ in made])
    failed = 0
    for doc, _ in made:
        problems = locate(doc.doc_id)
        failed += bool(problems)
        print(doc.doc_id, problems or "located")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
