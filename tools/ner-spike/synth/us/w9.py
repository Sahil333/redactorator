"""Form W-9, page 1. Copies 01-04: an individual (sole proprietor) with a business
name on line 2; 05-06: an entity.

Field map, from the blank's XFA tooltips:
  f1_01 line 1 name of entity or individual     f1_02 line 2 business or disregarded entity name
  c1_1[0] individual/sole proprietor  [1] C corporation  [2] S corporation  [3] partnership  [5] LLC
  f1_03 LLC tax classification letter            f1_07 line 5 address (number, street, apt)
  f1_08 line 6 city, state, ZIP                  f1_09 requester's name and address (optional, multi-line)
  f1_10 line 7 account numbers (optional)
  f1_11/f1_12/f1_13 SSN in 3, 2 and 4 cells      f1_14/f1_15 EIN in 2 and 7 cells
"""

from __future__ import annotations

from .. import world as W
from .irs import IrsForm
from .shared import Links, origins

P = 0


def make(doc_id: str, seed: int):
    form = IrsForm(doc_id, "w9", "fw9.pdf", [0], seed)
    rng, link = form.rng, Links()
    individual = form.copy <= 4
    payee_address = W.us_address(rng)
    business = W.us_business(rng)
    org_id, address_id = link("org"), link("address")
    if individual:
        owner = W.us_person(rng, origin=next(origins("w9", form.copy, 1)))
        form.put(P, "f1_01", "person", owner.full, "1 name", link("person"), origin=owner.origin, role="payee")
        form.put(P, "f1_02", "organisation", business.dba or business.name, "2 business name", org_id, org_kind="employer-or-client", role="payee-business")
        form.tick(P, "c1_1[0]")
    else:
        form.put(P, "f1_01", "organisation", business.name, "1 name", org_id, org_kind="employer-or-client", role="payee")
        if business.dba and form.copy == 5:
            form.put(P, "f1_02", "organisation", business.dba, "2 business name", org_id, org_kind="employer-or-client", role="payee-dba")
        if form.copy == 5:
            form.tick(P, "c1_1[1]")
        else:
            form.tick(P, "c1_1[5]")
            form.text(P, "f1_03", "P")
    form.put(P, "f1_07", "address", payee_address.line1, "5 address", address_id, role="part:street")
    form.put(P, "f1_08", "address", payee_address.city_state_zip, "6 city state zip", address_id, role="part:city-state-zip")
    if form.copy != 3:
        requester = W.us_firm(rng) if form.copy % 2 else W.us_business(rng)
        where = W.us_address(rng, kind="street")
        form.lines(P, "f1_09", [
            ("organisation", [requester.name], "requester", link("org"), {"org_kind": "employer-or-client", "role": "requester"}),
            ("address", where.lines(), "requester address", link("address"), {"role": "full"}),
        ])  # fmt: skip
    if form.copy in (2, 5):
        form.put(P, "f1_10", "reference-number", str(W.ref(rng, "customer-id")), "7 account numbers", link("ref"), role="vendor-account")
    if individual and form.copy != 4:
        ssn = W.ssn(rng).form("plain")
        form.combs(P, ["f1_11", "f1_12", "f1_13"], "us-ssn", ssn, "ssn", link("ssn"))
    else:
        ein = W.ein(rng).form("plain")
        form.combs(P, ["f1_14", "f1_15"], "us-ein", ein, "ein", link("ein"))
    return form.save()
