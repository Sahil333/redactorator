"""Form GST REG-06, the registration certificate, with Annexure A (additional places of
business) and Annexure B (the proprietor, partners or directors). Three pages, one each, as the
portal prints it. Labels and order after the format in the CGST Rules; the layout is ours.

A proprietorship's legal name is its owner's name, so there it is planted as the owner, a
person, everywhere it is printed; its trade name, named after the owner, is the organisation.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc, rng_for
from .base import LICENCE, Sheet, copy_number, day, finish, origins

KIND = "gst-registration"
CONSTITUTIONS = {1: "Proprietorship", 2: "Partnership", 3: "Private Limited Company", 4: "Limited Liability Partnership"}
OFFICERS = ("Assistant Commissioner", "Deputy Commissioner", "Superintendent", "State Tax Officer", "Assistant Commissioner of State Tax")
CAPACITY = {"Proprietorship": ("Proprietor",), "Partnership": ("Partner", "Managing Partner"), "Private Limited Company": ("Director", "Managing Director"), "Limited Liability Partnership": ("Designated Partner",)}
SUFFIX = {"Partnership": ("& Co.", "Enterprises", "Associates", "Agencies"), "Private Limited Company": ("Private Limited", "Pvt. Ltd."), "Limited Liability Partnership": ("LLP",)}


def _business(rng, constitution: str):
    """A business whose name fits its constitution."""
    for _ in range(200):
        org = W.in_business(rng)
        if any(org.name.endswith(end) for end in SUFFIX[constitution]):
            return org
    raise RuntimeError(f"no business name for {constitution}")


def _trade_name(rng, legal: str) -> str:
    """Another business's name without its legal ending, upper-cased, as a trade name."""
    while True:
        name = W.in_business(rng).upper
        for end in (" PRIVATE LIMITED", " PVT. LTD.", " PVT LTD", " LIMITED", " LLP", " & CO."):
            name = name.removesuffix(end)
        if name not in legal and legal not in name and len(name.split()) > 1:
            return name


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    constitution = CONSTITUTIONS[copy]
    layout = ("notified", "portal")[copy % 2]
    font = rng.choice(("times", "georgia") if layout == "notified" else ("helvetica", "verdana"))
    variant = f"reg06-{layout}-{font}"
    doc = Doc(doc_id, KIND, "IN", variant=variant, source=f"template in_templates.gst_registration, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)

    cycle = origins(KIND, copy, 3)
    count = 1 if constitution == "Proprietorship" else rng.randint(2, 3)
    members = []
    while len(members) < count:
        member = W.in_person(rng, origin=next(cycle), age=(28, 70))
        if all(member.full != other.full and member.last != other.full for other in members):
            members.append(member)
    officer = W.in_person(rng, origin=next(cycle), age=(30, 58))
    if constitution == "Proprietorship":
        owner = members[0]
        trade = W.in_proprietorship(rng, owner=owner)
        legal_value, trade_value = owner.upper, trade.upper
        pan = W.pan_for(rng, owner)
    else:
        business = _business(rng, constitution)
        legal_value = business.upper
        trade_value = _trade_name(rng, legal_value)
        pan = W.pan_for(rng, business)
    principal = W.in_address(rng, length="long" if copy % 2 else None, origin=members[0].origin)
    extra = [W.in_address(rng, state=principal.state, length=rng.choice((None, "long"))) for _ in range(rng.randint(1, 2))]
    gstin = W.gstin(rng, pan, state=principal.state)
    office = W.public_body(rng, "IN", "gst")
    links = {key: s.link(key) for key in ("legal", "trade", "gstin", "address", "office")}
    member_links = [s.link("person") for _ in members]
    officer_link = s.link("person")

    def legal(slot):
        if constitution == "Proprietorship":
            return s.person(legal_value, slot, member_links[0], members[0].origin, "proprietor")
        return s.org(legal_value, slot, links["legal"], "employer-or-client", "legal-name")

    def trade_name(slot):
        return s.org(trade_value, slot, links["trade"], "employer-or-client", "trade-name")

    def head(slot):
        return f"""<table class="lined hdr"><tr><td class="k">GSTIN</td><td>{s.ident(gstin, slot + ".gstin", links["gstin"])}</td></tr>
<tr><td class="k">Legal Name</td><td>{legal(slot + ".legal-name")}</td></tr><tr><td class="k">Trade Name, if any</td><td>{trade_name(slot + ".trade-name")}</td></tr></table>"""

    liability = datetime.date(rng.randint(2017, 2025), rng.randint(1, 12), rng.randint(1, 28))
    validity = liability + datetime.timedelta(days=rng.randint(1, 25))
    issued = validity + datetime.timedelta(days=rng.randint(2, 20))
    ds = "slash"
    rows = [
        ("Legal Name", legal("cert.legal-name")),
        ("Trade Name, if any", trade_name("cert.trade-name")),
        ("Additional trade names, if any", "Not Applicable"),
        ("Constitution of Business", s.put("status", constitution, "cert.constitution", role="entity")),
        ("Address of Principal Place of Business", s.address_full(principal.one_line, "cert.principal-place", links["address"])),
        ("Date of Liability", s.date(day(liability, ds), "cert.liability", "liability")),
        ("Date of Validity", f"From {s.date(day(validity, ds), 'cert.validity-from', 'period-start')} &nbsp; To Not Applicable"),
        ("Type of Registration", s.put("status", "Regular", "cert.type", role="registration-type")),
        ("Particulars of Approving Authority", f"""<table class="inner"><tr><td class="k2">Signature</td><td>Digitally signed</td></tr>
<tr><td class="k2">Name</td><td>{s.person(officer.full, "cert.officer", officer_link, officer.origin, "approving-officer")}</td></tr>
<tr><td class="k2">Designation</td><td>{s.put("designation", rng.choice(OFFICERS), "cert.officer-designation", role="officer")}</td></tr>
<tr><td class="k2">Jurisdictional Office</td><td>{s.org(office.name, "cert.office", links["office"], "public-body", "jurisdiction")}</td></tr></table>"""),
        ("Date of issue of Certificate", s.date(day(issued, ds), "cert.issued", "issue")),
    ]  # fmt: skip
    table = "".join(f"<tr><td class='no'>{n}.</td><td class='k'>{label}</td><td>{value}</td></tr>" for n, (label, value) in enumerate(rows, 1))
    gov = s.org("Government of India", "cert.government", s.link("org"), "public-body", "issuer")
    page1 = f"""<div class="top"><div class="b">{gov}</div><div class="b big">Form GST REG-06</div><div>[See Rule 10(1)]</div><div class="b big">Registration Certificate</div></div>
<p class="rn">Registration Number: <b>{s.ident(gstin, "cert.gstin", links["gstin"])}</b></p>
<table class="{'ruled' if layout == 'notified' else 'lined'} cert">{table}</table>
<p class="small" style="margin-top:12pt">Note: The registration certificate is required to be prominently displayed at all places of business in the State.</p>
<p class="small">This is a system generated digitally signed Registration Certificate issued based on the approval of application granted on {s.date(day(issued, ds), "cert.note-issued", "issue")} by the jurisdictional authority.</p>"""

    s.page = 1
    places = "".join(f"<tr><td class='no'>{n}</td><td>{s.address_full(place.one_line, f'annex-a.place{n}', s.link('address'))}</td></tr>" for n, place in enumerate(extra, 1))
    page2 = f"""<div class="top"><div class="b big">Annexure A</div></div>{head("annex-a")}
<p>Details of Additional Places of Business</p><p>Total Number of Additional Places of Business in the State: {len(extra)}</p>
<table class="ruled"><tr><th class="no">Sl. No.</th><th>Address</th></tr>{places}</table>"""

    s.page = 2
    people_rows = []
    for n, (member, link) in enumerate(zip(members, member_links), 1):
        name = member.upper if constitution == "Proprietorship" else rng.choice((member.full, member.upper))
        role = "proprietor" if constitution == "Proprietorship" else "partner" if "Partner" in constitution or constitution == "Partnership" else "director"
        capacity = rng.choice(CAPACITY[constitution])
        home = W.in_address(rng, origin=member.origin)
        people_rows.append(f"<tr><td class='no'>{n}</td><td>{s.person(name, f'annex-b.member{n}', link, member.origin, role)}</td>"
                           f"<td>{s.put('designation', capacity, f'annex-b.member{n}.designation', role='capacity')}</td>"
                           f"<td>{s.put('address', home.state, f'annex-b.member{n}.state', role='part:state')}</td></tr>")  # fmt: skip
    page3 = f"""<div class="top"><div class="b big">Annexure B</div></div>{head("annex-b")}
<p>Details of Managing / Authorized Partners / Persons</p>
<table class="ruled"><tr><th class="no">Sl. No.</th><th>Name</th><th>Designation / Status</th><th>Resident of State</th></tr>{"".join(people_rows)}</table>"""
    css = """.top{text-align:center;margin-bottom:8pt} .big{font-size:12pt} .rn{margin:6pt 0 8pt 0} .no{width:12mm} .k{width:62mm} .k2{width:36mm} .cert td{padding:5pt}
.inner td{padding:1pt 2pt;border:none} .hdr{width:75%;margin-bottom:10pt} .hdr .k{width:40mm}"""
    return finish(doc, css, font, [page1, page2, page3])
