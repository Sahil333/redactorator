"""Form 1099-NEC, Copy B for the recipient (page 4 of f1099nec.pdf).

Field map, from the blank's XFA tooltips (Copy B's names):
  f2_1 calendar year   f2_2 payer's name   f2_3 payer street   f2_4 room or suite   f2_5 city
  f2_6 payer's telephone   f2_7 state   f2_8 country   f2_9 ZIP   f2_10 payer's TIN   f2_11 recipient's TIN
  f2_12 recipient's name   f2_13 street   f2_14 apt   f2_15 city   f2_16 state   f2_17 country   f2_18 ZIP
  f2_19 account number   f2_20 1a nonemployee compensation   f2_26 4 federal tax withheld
  f2_27 5 state tax withheld   f2_29 6 state/payer's state no.   f2_31 7 state income
"""

from __future__ import annotations

from .. import world as W
from .irs import IrsForm
from .shared import Links, cents, origins, usd

P = 0


def make(doc_id: str, seed: int):
    form = IrsForm(doc_id, "f1099nec", "f1099nec.pdf", [3], seed)
    rng, link = form.rng, Links()
    payer = W.us_firm(rng) if form.copy % 2 else W.us_business(rng)
    payer_at = W.us_address(rng, kind="street")
    recipient = W.us_person(rng, origin=next(origins("f1099nec", form.copy, 1)))
    home = W.us_address(rng)

    form.put(P, "f2_1", "date", "2026", "calendar year", link("date"), role="tax-year")
    form.lines(P, "f2_2", [("organisation", [payer.name], "payer", link("org"), {"org_kind": "employer-or-client", "role": "payer"})])
    payer_id = link("address")
    form.put(P, "f2_3", "address", payer_at.street, "payer street", payer_id, role="part:street")
    if payer_at.unit:
        form.put(P, "f2_4", "address", payer_at.unit, "payer room", payer_id, role="part:unit")
    form.put(P, "f2_5", "address", payer_at.city, "payer city", payer_id, role="part:city")
    form.put(P, "f2_6", "phone", W.us_phone(rng).form("paren"), "payer phone", link("phone"), case=False)
    form.put(P, "f2_7", "address", payer_at.state, "payer state", payer_id, case=False, role="part:state")
    form.put(P, "f2_9", "address", payer_at.zip, "payer zip", payer_id, role="part:zip")
    form.put(P, "f2_10", "us-ein", W.ein(rng).form("dashed"), "payer tin", link("ein"))
    form.put(P, "f2_11", "us-ssn", W.ssn(rng).form("dashed"), "recipient tin", link("ssn"))
    name = recipient.full if form.copy != 4 else recipient.last_first(upper=False)
    form.lines(P, "f2_12", [("person", [name], "recipient", link("person"), {"origin": recipient.origin, "role": "recipient"})])
    home_id = link("address")
    form.put(P, "f2_13", "address", home.street, "recipient street", home_id, role="part:street")
    if home.unit:
        form.put(P, "f2_14", "address", home.unit.replace("Apt ", ""), "recipient apt", home_id, role="part:unit")
    form.put(P, "f2_15", "address", home.city, "recipient city", home_id, role="part:city")
    form.put(P, "f2_16", "address", home.state, "recipient state", home_id, case=False, role="part:state")
    form.put(P, "f2_18", "address", home.zip, "recipient zip", home_id, role="part:zip")
    if form.copy % 2 == 0:
        form.put(P, "f2_19", "reference-number", str(W.ref(rng, "customer-id")), "account number", link("ref"), role="payer-account-number")
    paid = cents(rng, 2400, 96000)
    form.amount(P, "f2_20", usd(paid), "nonemployee-compensation")
    if form.copy in (1, 3):
        form.amount(P, "f2_26", usd(int(paid * 0.24)), "federal-tax-withheld")
    if payer_at.state not in ("AA", "AE", "AP") and form.copy != 2:
        form.amount(P, "f2_27", usd(int(paid * rng.uniform(0.02, 0.05))), "state-tax-withheld")
        form.put(P, "f2_29", "reference-number", str(W.ref(rng, "state-employer-id", state=payer_at.state)), "payer's state no", link("ref"), role="state-payer-id")
        form.amount(P, "f2_31", usd(paid), "state-income")
    return form.save()
