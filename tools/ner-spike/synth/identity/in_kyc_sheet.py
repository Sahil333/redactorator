"""A KYC sheet as a chartered accountant's office or a bank keeps it: for each of two to four
people (a proprietor and partners, or a family) the name, father's name, date of birth, gender,
nationality, address, PAN, Aadhaar, mobile and email, then the passport (number beside its label,
place, issue and expiry dates) and the driving licence (the same) as proof of identity and
address; at the end a table of the documents verified, where the numbers stand under a column
header only. Two pages when there are more than two people, A4.

Layouts: `firm` (the CA's KYC for a client firm: its name, constitution and PAN, partners'
capacities) and `family` (a family's KYC kept by a bank branch: relationships to the first holder).
"""

from __future__ import annotations

import dataclasses
import datetime
import random

from .. import world as W
from ..common import Doc, rng_for
from .common import LICENCE, Sheet, copy_number, day, esc, finish

KIND = "in-kyc-sheet"
PASSPORT_OFFICES = ("Mumbai", "Pune", "Bengaluru", "Chennai", "Hyderabad", "Kolkata", "Delhi", "Ahmedabad", "Lucknow", "Kochi", "Thane", "Bhubaneswar", "Guwahati", "Jaipur")


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    layout = ("family", "firm")[copy % 2] if copy < 3 else rng.choice(("firm", "family"))  # copies 01 and 02 show both
    font = rng.choice(("times", "georgia") if layout == "firm" else ("helvetica", "verdana"))
    ds = rng.choice(("slash", "dash", "mon"))
    count = rng.randint(2, 4)
    variant = f"kyc-{layout}-{font}-{ds}-{count}"
    doc = Doc(doc_id, KIND, "IN", variant=variant, source=f"template identity.in_kyc_sheet, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)
    cycle = W.origin_cycle(random.Random(0), W.IN_ORIGINS, start=(copy - 1) * 5)

    keeper = W.in_ca_firm(rng) if layout == "firm" else W.bank(rng, "IN")
    keeper_addr = W.in_address(rng)
    first = W.in_person(rng, origin=next(cycle), age=(35, 70))
    if layout == "firm":
        people = [first] + [W.in_person(rng, origin=next(cycle), age=(25, 70)) for _ in range(count - 1)]
        roles = ["partner"] * count if count > 1 else ["proprietor"]
    else:
        spouse = W.spouse_of(rng, first)
        # Brothers and sisters of the first holder share the surname and the father.
        siblings = [W.in_person(rng, origin=first.origin, subgroup=first.subgroup, age=(max(20, first.age - 12), first.age + 10), last=first.last) for _ in range(count - 2)]
        siblings = [dataclasses.replace(b, father=first.father) for b in siblings]
        people = [first, spouse] + siblings
        roles = ["first-holder", "spouse"] + ["sibling"] * (count - 2)
    family_home = W.in_address(rng, length="long", origin=first.origin)
    links = {key: s.link(key) for key in ("keeper", "keeper-address", "client", "home")}
    prepared = datetime.date(2026, rng.randint(4, 11), rng.randint(1, 28))

    if layout == "firm":
        client = W.in_proprietorship(rng, owner=first) if count == 1 else W.in_business(rng)
        while count > 1 and client.kind == "company":
            client = W.in_business(rng)  # partners: a firm or an LLP, not a company
        top = f"""<h1>{s.org(keeper.name, "keeper", links["keeper"], "employer-or-client", "ca-firm")}</h1><div class="small">Chartered Accountants</div>
<div>{s.address_full(keeper_addr.one_line, "keeper.address", links["keeper-address"])}</div>
<h2>Know Your Client (KYC) Record</h2>
<table class="lined"><tr><td class="k">Client</td><td>{s.org(client.name, "client", links["client"], "employer-or-client", "client")}</td></tr>
<tr><td class="k">Constitution</td><td>{s.put("status", {"proprietorship": "Proprietorship", "llp": "Limited Liability Partnership"}.get(client.kind, "Partnership Firm"), "client.constitution", role="entity")}</td></tr>
<tr><td class="k">PAN of the client</td><td>{s.ident(W.pan_for(rng, client), "client.pan")}</td></tr>
<tr><td class="k">Date of record</td><td><span class='nw'>{s.date(day(prepared, ds), "prepared", "signature")}</span></td></tr></table>"""
    else:
        top = f"""<h1>{s.org(keeper.name, "keeper", links["keeper"], "bank", "bank")}</h1>
<div>Branch: {s.address_full(keeper_addr.one_line, "keeper.address", links["keeper-address"])}</div>
<h2>KYC Form &mdash; Joint Account Holders and Family Members</h2>
<table class="lined"><tr><td class="k">Customer ID of first holder</td><td>{s.ref(W.ref(rng, "customer-id").value, "customer-id", "customer-id")}</td></tr>
<tr><td class="k">Date of record</td><td><span class='nw'>{s.date(day(prepared, ds), "prepared", "signature")}</span></td></tr></table>"""

    blocks, table, fathers = [], [], {}
    for index, (person, role) in enumerate(zip(people, roles), 1):
        s.page = (index - 1) // 2  # two people to a page
        slot, link = f"person{index}", s.link("person")
        father_link = fathers.setdefault(person.father, s.link("person"))
        home = family_home if layout == "family" else W.in_address(rng, origin=person.origin)
        home_link = links["home"] if layout == "family" else s.link("address")
        state = home.state
        p_issued = datetime.date(rng.randint(2016, 2025), rng.randint(1, 12), rng.randint(1, 28))
        p_expires = p_issued.replace(year=p_issued.year + 10) - datetime.timedelta(days=1)
        d_issued = datetime.date(max(person.dob.year + 18, rng.randint(2005, 2024)), rng.randint(1, 12), rng.randint(1, 28))
        d_expires = d_issued.replace(year=d_issued.year + 20) - datetime.timedelta(days=1)
        passport = W.in_passport(rng)
        licence = W.in_driving_licence(rng, state=state, year=d_issued.year)
        p_link, d_link = s.link("passport"), s.link("dl")
        office = rng.choice(PASSPORT_OFFICES)
        rto = home.town
        dl_form = rng.choice(("spaced", "grouped", "plain", "dashed"))
        p_form = rng.choice(tuple(passport.forms))
        name = s.person(person.full, slot + ".name", link, person.origin, role)
        lines = [
            ("Name", name),
            ("Father's Name", s.person(person.father, slot + ".father", father_link, person.origin, "father")),
            ("Date of Birth", s.put("date-of-birth", day(person.dob, ds), slot + ".dob", s.link("dob"))),
            ("Gender", s.put("gender", W.gender_word(person), slot + ".gender")),
            ("Nationality", s.put("nationality", "Indian", slot + ".nationality")),
        ]
        if layout == "firm":
            lines.append(("Capacity", s.put("designation", "Partner" if role == "partner" else "Proprietor", slot + ".capacity", role="capacity")))
        elif index > 1:
            lines.append(("Relationship with first holder", s.put("relationship", {"spouse": "Spouse", "sibling": "Brother" if person.gender == "m" else "Sister"}[role], slot + ".relationship")))
        lines += [
            ("Address", s.address_full(home.one_line, slot + ".address", home_link)),
            ("PAN", s.ident(W.pan_for(rng, person), slot + ".pan")),
            ("Aadhaar", s.ident(W.aadhaar(rng), slot + ".aadhaar")),
            ("Mobile", s.ident(W.in_phone(rng), slot + ".mobile", form="plain")),
            ("Email", s.ident(W.email(rng, person=person, country="IN"), slot + ".email")),
            ("Proof of identity", f"Passport No. <span class='nw'>{s.put('in-passport', passport.form(p_form), slot + '.passport', p_link)}</span>, place of issue "
                                  f"{s.put('address', office, slot + '.passport-place', role='part:place')}, issued <span class='nw'>{s.date(day(p_issued, ds), slot + '.passport-issued', 'issue')}</span>, "
                                  f"valid till <span class='nw'>{s.date(day(p_expires, ds), slot + '.passport-expires', 'expiry')}</span>"),
            ("Proof of address", f"Driving Licence No. <span class='nw'>{s.put('in-driving-licence', licence.form(dl_form), slot + '.dl', d_link)}</span>, issued by RTO "
                                 f"{s.put('address', rto, slot + '.dl-place', role='part:place')} on <span class='nw'>{s.date(day(d_issued, ds), slot + '.dl-issued', 'issue')}</span>, "
                                 f"valid till <span class='nw'>{s.date(day(d_expires, ds), slot + '.dl-expires', 'expiry')}</span>"),
        ]  # fmt: skip
        blocks.append((index, f"<div class='blk'><h3>Person {index}</h3><table class='lined'>" + "".join(f"<tr><td class='k'>{esc(a)}</td><td>{b}</td></tr>" for a, b in lines) + "</table></div>"))
        table.append((index, [person, link, role, ("Passport", passport.form(p_form), p_link, office, p_expires), ("Driving Licence", licence.form(dl_form), d_link, rto, d_expires)]))

    # Two people to a page, the table on the last page.
    pages: list[str] = []
    for start in range(0, len(blocks), 2):
        pages.append((top if start == 0 else "") + "".join(html for _, html in blocks[start : start + 2]))
    s.page = len(pages) - 1
    rows = []
    for index, (person, link, role, *docs) in table:
        for title, number, doc_link, place, expires in docs:
            slot = f"table{index}.{title.split()[0].lower()}"
            planted = s.put("in-passport" if title == "Passport" else "in-driving-licence", number, slot, doc_link)
            rows.append(f"<tr><td>{s.person(person.full, slot + '.name', link, person.origin, role)}</td><td>{title}</td><td class='nw'>{planted}</td>"
                        f"<td>{s.put('address', place, slot + '.place', role='part:place')}</td><td class='nw'><span class='nw'>{s.date(day(expires, ds), slot + '.expires', 'expiry')}</span></td></tr>")  # fmt: skip
    pages[-1] += f"""<h2>Documents verified with the originals</h2><table class="ruled tbl"><tr><th>Name</th><th>Document</th><th>Number</th><th>Place of issue</th><th>Valid till</th></tr>{"".join(rows)}</table>
<p class="small" style="margin-top:10pt">Self-attested copies kept on file. Originals seen and returned.</p>"""
    css = "h1{font-size:13.5pt} .k{width:48mm;color:#333} .blk{margin-bottom:8pt} .blk h3{margin:6pt 0 2pt 0} .tbl td,.tbl th{font-size:8pt}"
    return finish(doc, css, font, pages, "A4")
