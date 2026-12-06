"""Form 1095-A, page 1: recipient, spouse and two children, with dates of birth.

Field map, from the blank's XFA tooltips:
  f1_1 1 Marketplace identifier   f1_2 2 policy number   f1_3 3 policy issuer's name
  f1_4 4 recipient's name   f1_5 5 SSN   f1_6 6 date of birth
  f1_7 7 spouse's name   f1_8 8 SSN   f1_9 9 date of birth
  f1_10 10 policy start date   f1_11 11 policy termination date
  f1_12 12 street address (with apartment)   f1_13 13 city   f1_14 14 state   f1_15 15 country and ZIP
  rows 16-20, 5 fields each from f1_16: A name, B SSN, C date of birth, D coverage start, E coverage end
  rows 21-32 (January to December) and 33 (annual totals), 3 fields each from f1_41:
    A enrollment premium, B second lowest cost silver plan premium, C advance payment of the credit
"""

from __future__ import annotations

import datetime

from .. import world as W
from .irs import IrsForm
from .shared import children as kids, Links, cents, origins, us_date, usd

P = 0


def make(doc_id: str, seed: int):
    form = IrsForm(doc_id, "f1095a", "f1095a.pdf", [0], seed)
    rng, link = form.rng, Links()
    recipient = W.us_person(rng, origin=next(origins("f1095a", form.copy, 1)), age=(26, 62))
    spouse = W.spouse_of(rng, recipient)
    children = kids(rng, recipient, 2, (1, 19))
    home = W.us_address(rng, kind="street")
    marketplace = form.pick(0, "f1_1", lambda: W.public_body(rng, "US", kind="marketplace"), lambda body: [body.name])
    insurer = W.us_business(rng)

    form.put(P, "f1_1", "organisation", marketplace.name, "1 marketplace", link("org"), org_kind="public-body", role="marketplace")
    form.put(P, "f1_2", "reference-number", str(W.ref(rng, "marketplace-policy-number")), "2 policy number", link("ref"), role="marketplace-policy-number")
    form.put(P, "f1_3", "organisation", insurer.name, "3 policy issuer", link("org"), org_kind="employer-or-client", role="insurer")

    start_month = 1 if form.copy % 2 else rng.randint(2, 5)
    start = datetime.date(2026, start_month, 1)
    end = datetime.date(2026, 12, 31)
    family = [(recipient, "recipient"), (spouse, "spouse")] + [(child, "covered-child") for child in children]
    ids = [(link("person"), link("dob"), W.ssn(rng).form("dashed"), link("ssn")) for _ in family]
    for index, (name_box, ssn_box, dob_box) in enumerate((("f1_4", "f1_5", "f1_6"), ("f1_7", "f1_8", "f1_9"))):
        (person, role), (person_id, dob_id, ssn, ssn_id) = family[index], ids[index]
        form.put(P, name_box, "person", person.full, f"{role} name", person_id, origin=person.origin, role=role)
        form.put(P, ssn_box, "us-ssn", ssn, f"{role} ssn", ssn_id)
        form.put(P, dob_box, "date-of-birth", person.dob_us, f"{role} date of birth", dob_id)
    form.put(P, "f1_10", "date", us_date(start), "10 policy start", link("date"), role="policy-start")
    form.put(P, "f1_11", "date", us_date(end), "11 policy termination", link("date"), role="policy-end")
    home_id = link("address")
    form.put(P, "f1_12", "address", home.line1, "12 street", home_id, role="part:street")
    form.put(P, "f1_13", "address", home.city, "13 city", home_id, role="part:city")
    form.put(P, "f1_14", "address", home.state, "14 state", home_id, case=False, role="part:state")
    form.put(P, "f1_15", "address", home.zip, "15 zip", home_id, role="part:zip")

    for row, (person, role) in enumerate(family):
        person_id, dob_id, ssn, ssn_id = ids[row]
        base = 16 + row * 5
        form.put(P, f"f1_{base}", "person", person.full, f"16+{row} name", person_id, origin=person.origin, role=role)
        if not (role == "covered-child" and form.copy % 2 == 0):  # some children are listed without an SSN
            form.put(P, f"f1_{base + 1}", "us-ssn", ssn, f"16+{row} ssn", ssn_id)
        form.put(P, f"f1_{base + 2}", "date-of-birth", person.dob_us, f"16+{row} date of birth", dob_id)
        form.put(P, f"f1_{base + 3}", "date", us_date(start), f"16+{row} coverage start", link("date"), role="coverage-start")
        form.put(P, f"f1_{base + 4}", "date", us_date(end), f"16+{row} coverage end", link("date"), role="coverage-end")

    premium, silver = cents(rng, 680, 1900), cents(rng, 700, 2000)
    advance = int(min(premium, silver) * rng.uniform(0.4, 0.9))
    totals = [0, 0, 0]
    for month in range(start_month, 13):
        base = 41 + (month - 1) * 3
        for column, (value, role) in enumerate(((premium, "monthly-premium"), (silver, "monthly-slcsp-premium"), (advance, "monthly-advance-credit"))):
            form.amount(P, f"f1_{base + column}", usd(value), role)
            totals[column] += value
    for column, role in enumerate(("annual-premium", "annual-slcsp-premium", "annual-advance-credit")):
        form.amount(P, f"f1_{77 + column}", usd(totals[column]), role)
    return form.save()
