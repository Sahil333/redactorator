"""Form W-2, Copy B (page 4 of fw2.pdf), the top form of the two on the page.

Field map, from the blank's XFA tooltips (the bottom form, f2_45 on, stays empty):
  f2_01 a employee's SSN          f2_02 b employer's EIN        f2_03 c employer's name, address, ZIP (3 lines)
  f2_04 d control number          f2_05 e first name, initial   f2_06 e last name    f2_07 e suffix
  f2_08 f employee's address (multi-line)
  f2_09 1 wages   f2_10 2 federal tax   f2_11 3 SS wages   f2_12 4 SS tax   f2_13 5 Medicare wages
  f2_14 6 Medicare tax   f2_15 7 SS tips   f2_16 8 allocated tips   f2_18 10 dependent care   f2_19 11 nonqualified
  f2_20/21 12a code/amount ... f2_26/27 12d   c2_3 13 retirement plan   f2_28 14a other
  f2_31 15 state   f2_32 15 employer's state ID   f2_35 16 state wages   f2_37 17 state tax
  f2_39 18 local wages   f2_41 19 local tax   f2_43 20 locality name
"""

from __future__ import annotations

from .. import world as W
from .irs import IrsForm
from .shared import Links, cents, origins, usd

P = 0


def make(doc_id: str, seed: int):
    form = IrsForm(doc_id, "w2", "fw2.pdf", [3], seed)
    rng, link = form.rng, Links()
    employee = W.us_person(rng, origin=next(origins("w2", form.copy, 1)), age=(21, 66))
    home = W.us_address(rng)
    employer = W.us_business(rng)
    office = W.us_address(rng, kind="street")
    person, org, home_id, office_id = link("person"), link("org"), link("address"), link("address")

    ssn = W.ssn(rng)
    form.put(P, "f2_01", "us-ssn", ssn.form("dashed") if form.copy % 2 else ssn.form("plain"), "a", link("ssn"))
    form.put(P, "f2_02", "us-ein", W.ein(rng).form("dashed"), "b", link("ein"))
    form.lines(P, "f2_03", [
        ("organisation", [employer.name], "c employer", org, {"org_kind": "employer-or-client", "role": "employer"}),
        ("address", office.lines(), "c employer address", office_id, {"role": "full"}),
    ])  # fmt: skip
    if form.copy % 3 != 2:
        form.put(P, "f2_04", "reference-number", str(W.ref(rng, "w2-control-number")), "d control number", link("ref"), role="w2-control-number")
    tags = {"origin": employee.origin, "role": "employee"}
    form.put(P, "f2_05", "person", employee.first_mi, "e first name", person, **tags)
    form.put(P, "f2_06", "person", employee.last, "e last name", person, **tags)
    if employee.suffix:
        form.put(P, "f2_07", "person", employee.suffix, "e suffix", person, **tags)
    form.lines(P, "f2_08", [("address", home.lines(), "f employee address", home_id, {"role": "full"})])

    wages = cents(rng, 24000, 210000)
    ss_wages = min(wages, 18450000)
    form.amount(P, "f2_09", usd(wages), "wages")
    form.amount(P, "f2_10", usd(int(wages * rng.uniform(0.08, 0.2))), "federal-tax-withheld")
    form.amount(P, "f2_11", usd(ss_wages), "social-security-wages")
    form.amount(P, "f2_12", usd(round(ss_wages * 0.062)), "social-security-tax")
    form.amount(P, "f2_13", usd(wages), "medicare-wages")
    form.amount(P, "f2_14", usd(round(wages * 0.0145)), "medicare-tax")
    if form.copy % 2 == 0:
        form.text(P, "f2_20", "D")
        form.amount(P, "f2_21", usd(cents(rng, 1500, 23000)), "box-12-amount")
        form.tick(P, "c2_3")
    if form.copy % 3 == 1:
        form.text(P, "f2_22", "DD")
        form.amount(P, "f2_23", usd(cents(rng, 3000, 16000)), "box-12-amount")
    if office.state not in ("AA", "AE", "AP"):
        form.put(P, "f2_31", "address", office.state, "15 state", office_id, case=False, role="part:state")
        form.put(P, "f2_32", "reference-number", str(W.ref(rng, "state-employer-id", state=office.state)), "15 state id", link("ref"), role="state-employer-id")
        form.amount(P, "f2_35", usd(wages), "state-wages")
        form.amount(P, "f2_37", usd(int(wages * rng.uniform(0.02, 0.06))), "state-tax")
    return form.save()
