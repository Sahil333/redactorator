"""A US tax preparer's identity verification sheet, or an I-9-style list of the documents an
employer examined. One page each, Letter.

- `preparer`: the firm, then the taxpayer and the spouse, each with name, SSN, date of birth,
  the home address, driver's license or state ID (number beside a label, issuing state, issue
  and expiry dates) and, on some copies, a passport as the second document; then a table of the
  documents seen, where the numbers stand under a column header only.
- `i9`: the employer, then a table of employees with the List A document (a US passport) or the
  List B and C documents (a driver's license and the Social Security card) examined.
"""

from __future__ import annotations

import datetime
import random

from .. import world as W
from ..common import Doc, rng_for
from .common import LICENCE, Sheet, copy_number, esc, finish, nw

KIND = "us-identity-sheet"


def _us(d: datetime.date) -> str:
    return d.strftime("%m/%d/%Y")


def _dl_dates(rng, person) -> tuple[datetime.date, datetime.date]:
    issued = datetime.date(rng.randint(2019, 2025), rng.randint(1, 12), rng.randint(1, 28))
    expires = datetime.date(issued.year + rng.choice((4, 5, 8)), person.dob.month, min(person.dob.day, 28))
    return issued, expires


def _passport_dates(rng) -> tuple[datetime.date, datetime.date]:
    issued = datetime.date(rng.randint(2017, 2025), rng.randint(1, 12), rng.randint(1, 28))
    return issued, issued.replace(year=issued.year + 10) - datetime.timedelta(days=1)


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    layout = ("preparer", "i9")[copy % 2] if copy < 3 else rng.choice(("preparer", "i9"))  # copies 01 and 02 show both
    font = rng.choice(("helvetica", "arial", "georgia"))
    variant = f"us-id-{layout}-{font}"
    doc = Doc(doc_id, KIND, "US", variant=variant, source=f"template identity.us_identity_sheet, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)
    cycle = W.origin_cycle(random.Random(0), W.US_ORIGINS, start=(copy - 1) * 6)
    body = _preparer(s, rng, cycle) if layout == "preparer" else _i9(s, rng, cycle)
    css = """h1{font-size:14pt} .firm{border-bottom:1pt solid #333;padding-bottom:4pt;margin-bottom:8pt} .k{width:40mm;color:#333} .blk{margin-bottom:10pt}
.blk h2{margin:4pt 0} .tbl td,.tbl th{font-size:8pt} .two td{width:50%;vertical-align:top}"""
    return finish(doc, css, font, [body], "Letter")


def _preparer(s: Sheet, rng, cycle) -> str:
    firm = W.us_firm(rng)
    state = rng.choice(W.US_DL_STATES)
    home = W.us_address(rng, state=state)
    office = W.us_address(rng)
    taxpayer = W.us_person(rng, origin=next(cycle), age=(28, 75))
    spouse = W.spouse_of(rng, taxpayer)
    preparer = W.us_person(rng, origin=next(cycle), age=(30, 65))
    spouse_passport = rng.random() < 0.6  # the taxpayer always shows a passport as the second document; the spouse on some copies
    links = {key: s.link(key) for key in ("firm", "office", "home", "preparer", "taxpayer", "spouse")}
    checked = datetime.date(2026, rng.randint(1, 4), rng.randint(1, 28))
    head = f"""<div class="firm"><h1>{s.org(firm.name, "firm", links["firm"], "employer-or-client", "preparer-firm")}</h1>
<div>{s.address_full(office.one_line, "firm.address", links["office"])}</div></div>
<h2>Taxpayer Identity Verification &mdash; e-file Authorization, Tax Year {s.date("2025", "tax-year", "tax-year")}</h2>
<p class="small">Kept with the client's file. The preparer compared each document below with the person in front of them.</p>"""

    efile = []  # the state e-file ID lines: (who, person html, number html, state html)
    rows = []  # the documents-seen table: (person html, document, number html, state html, expires html)
    blocks = []
    for who, person, role in (("Taxpayer", taxpayer, "taxpayer"), ("Spouse", spouse, "spouse")):
        slot, link = role, links[role]
        issued, expires = _dl_dates(rng, person)
        kind = "Driver's License"  # a state ID card's number is not a driver's licence number, so none is printed
        dl = W.us_drivers_license(rng, state)
        dl_link = s.link("dl")
        number = s.ident(dl, f"{slot}.dl", dl_link)
        lines = [
            ("Name", s.person(person.full, f"{slot}.name", link, person.origin, role)),
            ("SSN", s.ident(W.ssn(rng), f"{slot}.ssn")),
            ("Date of Birth", s.put("date-of-birth", person.dob_us, f"{slot}.dob", s.link("dob"))),
            ("Address", s.address_full(home.one_line, f"{slot}.address", links["home"])),
            ("Phone", s.ident(W.us_phone(rng), f"{slot}.phone")),
            ("Email", s.ident(W.email(rng, person=person), f"{slot}.email")),
            ("Primary ID", f"{kind} #: <span class='nw'>{number}</span>, issued by {s.put('address', state, f'{slot}.dl-state', role='part:state')} on "
                           f"{s.date(_us(issued), f'{slot}.dl-issued', 'issue')}, expires {s.date(_us(expires), f'{slot}.dl-expires', 'expiry')}"),
        ]  # fmt: skip
        rows.append((s.person(person.full, f"{slot}.table-name", link, person.origin, role), kind, s.ident(dl, f"{slot}.table-dl", dl_link), s.put("address", state, f"{slot}.table-state", role="part:state"), s.date(_us(expires), f"{slot}.table-dl-expires", "expiry")))
        efile.append(f"{who} driver's license number {nw(s.ident(dl, f'{slot}.efile-dl', dl_link))}, state {s.put('address', state, f'{slot}.efile-state', role='part:state')}")
        if role == "taxpayer" or spouse_passport:
            p_issued, p_expires = _passport_dates(rng)
            passport = W.us_passport(rng)
            p_link = s.link("passport")
            lines.append(("Second ID", f"U.S. Passport No. {s.ident(passport, f'{slot}.passport', p_link)}, issued {s.date(_us(p_issued), f'{slot}.passport-issued', 'issue')}, expires {s.date(_us(p_expires), f'{slot}.passport-expires', 'expiry')}"))
            rows.append((s.person(person.full, f"{slot}.table-name", link, person.origin, role), "U.S. Passport", s.ident(passport, f"{slot}.table-passport", p_link), s.put("nationality", "United States", f"{slot}.table-country", role="issuing-country"), s.date(_us(p_expires), f"{slot}.table-passport-expires", "expiry")))
        blocks.append(f"<div class='blk'><h2>{who}</h2><table class='lined'>" + "".join(f"<tr><td class='k'>{esc(a)}</td><td>{b}</td></tr>" for a, b in lines) + "</table></div>")
    table = "".join(f"<tr><td>{a}</td><td>{esc(b)}</td><td>{c}</td><td>{d}</td><td>{e}</td></tr>" for a, b, c, d, e in rows)
    seen = f"""<h2>State e-file identification</h2><p>Entered on the return's ID screen for the state e-file: {"; ".join(efile)}.</p>
<h2>Documents examined</h2><table class="ruled tbl"><tr><th>Person</th><th>Document</th><th>Number</th><th>State / Country</th><th>Expires</th></tr>{table}</table>
<p style="margin-top:12pt">Verified by {s.person(preparer.full, "preparer.name", links["preparer"], preparer.origin, "preparer")}, PTIN <span class='nw'>{s.ident(W.ptin(rng), "preparer.ptin")}</span>,
on <span class='nw'>{s.date(_us(checked), "checked", "signature")}</span>.</p>"""
    return head + "".join(blocks) + seen


def _i9(s: Sheet, rng, cycle) -> str:
    employer = W.us_business(rng)
    office = W.us_address(rng, state=rng.choice(W.US_DL_STATES))
    rep = W.us_person(rng, origin=next(cycle), age=(30, 62))
    links = {key: s.link(key) for key in ("employer", "office", "rep")}
    signed = datetime.date(2026, rng.randint(1, 10), rng.randint(1, 28))
    rows = []
    for index in range(12):
        person = W.us_person(rng, origin=next(cycle), age=(19, 60))
        slot, link = f"employee{index + 1}", s.link("person")
        hired = signed - datetime.timedelta(days=rng.randint(1, 3))
        name = s.person(person.last_first(upper=False), slot + ".name", link, person.origin, "employee")
        start = s.date(_us(hired), slot + ".hired", "joining")
        if index % 3 != 2:  # two in three show a passport (List A)
            _, expires = _passport_dates(rng)
            list_a = f"U.S. Passport<br><span class='nw'>{s.ident(W.us_passport(rng), slot + '.passport')}</span><br><span class='nw'>{s.date(_us(expires), slot + '.passport-expires', 'expiry')}</span>"
            rows.append(f"<tr><td>{name}</td><td class='nw'>{start}</td><td>{list_a}</td><td>&nbsp;</td><td>&nbsp;</td></tr>")
        else:
            state = rng.choice(W.US_DL_STATES)
            _, expires = _dl_dates(rng, person)
            list_b = f"Driver's License<br><span class='nw'>{s.ident(W.us_drivers_license(rng, state), slot + '.dl')}</span><br>{s.put('address', state, slot + '.dl-state', role='part:state')}, <span class='nw'>{s.date(_us(expires), slot + '.dl-expires', 'expiry')}</span>"
            list_c = f"Social Security Card<br><span class='nw'>{s.ident(W.ssn(rng), slot + '.ssn')}</span>"
            rows.append(f"<tr><td>{name}</td><td class='nw'>{start}</td><td>&nbsp;</td><td>{list_b}</td><td>{list_c}</td></tr>")
    return f"""<div class="firm"><h1>{s.org(employer.name, "employer", links["employer"], "employer-or-client", "employer")}</h1>
<div>{s.address_full(office.one_line, "employer.address", links["office"])}</div></div>
<h2>Employment Eligibility Verification &mdash; Documents Examined (Form I-9, Section 2)</h2>
<p class="small">An internal log of the documents the employer's representative examined for new hires. List A establishes identity and employment
authorization; List B establishes identity and List C employment authorization.</p>
<table class="ruled tbl"><tr><th>Employee (last, first)</th><th>First day of employment</th><th>List A: title, number, expiration</th>
<th>List B: title, number, issuing authority, expiration</th><th>List C: title, number</th></tr>{"".join(rows)}</table>
<p style="margin-top:14pt">Examined by {s.person(rep.full, "rep.name", links["rep"], rep.origin, "signatory")},
{s.put("designation", W.designation(rng, "US"), "rep.title", role="job")}, on <span class='nw'>{s.date(_us(signed), "rep.date", "signature")}</span>.</p>"""
