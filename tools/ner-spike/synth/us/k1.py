"""Schedule K-1 (Form 1065), page 1: an individual partner's share.

Field map, from the blank's XFA tooltips:
  f1_6 A partnership's EIN   f1_7 B partnership's name, address, city, state, ZIP (multi-line)
  f1_9 E partner's SSN or TIN   f1_10 F partner's name, address, city, state, ZIP (multi-line)
  c1_4[0]/[1] G general or limited partner   c1_5[0] H1 domestic partner
  c1_6 H2 disregarded entity; f1_11 its TIN, f1_12 its name   f1_13 I1 type of entity
  J profit, loss, capital shares: f1_14/15, f1_16/17, f1_18/19 (beginning, ending)
  K1 liabilities: f1_20/21 nonrecourse, f1_22/23 qualified nonrecourse, f1_24/25 recourse
  L capital account: f1_26 beginning, f1_27 contributed, f1_28 current-year income, f1_30 withdrawals, f1_31 ending
  Part III: f1_34 1 ordinary income, f1_40 5 interest, f1_41 6a ordinary dividends, f1_42 6b qualified,
    Line14/f1_60 14 code/amount, Line19/f1_89 19 code/amount, Line20/f1_92 20 code/amount
"""

from __future__ import annotations

from .. import world as W
from .irs import IrsForm
from .shared import Links, cents, origins, usd

P = 0


def make(doc_id: str, seed: int):
    form = IrsForm(doc_id, "k1-1065", "f1065sk1.pdf", [0], seed)
    rng, link = form.rng, Links()
    partnership = W.us_business(rng) if form.copy % 2 else W.us_firm(rng)
    office = form.pick(P, "f1_7", lambda: W.us_address(rng, kind="street"), lambda a: [a.one_line])
    partner = W.us_person(rng, origin=next(origins("k1-1065", form.copy, 1)), age=(30, 75))
    home = form.pick(P, "f1_10", lambda: W.us_address(rng), lambda a: [a.one_line])

    form.put(P, "f1_6", "us-ein", W.ein(rng).form("dashed"), "A partnership ein", link("ein"))
    form.lines(P, "f1_7", [
        ("organisation", [partnership.name], "B partnership", link("org"), {"org_kind": "employer-or-client", "role": "partnership"}),
        ("address", [office.one_line], "B partnership address", link("address"), {"role": "full"}),
    ])  # fmt: skip
    form.put(P, "f1_9", "us-ssn", W.ssn(rng).form("dashed"), "E partner ssn", link("ssn"))
    name = partner.full if form.copy != 2 else partner.last_first(upper=False)
    form.lines(P, "f1_10", [
        ("person", [name], "F partner", link("person"), {"origin": partner.origin, "role": "partner"}),
        ("address", [home.one_line], "F partner address", link("address"), {"role": "full"}),
    ])  # fmt: skip
    general = form.copy == 1
    form.tick(P, "c1_4[0]" if general else "c1_4[1]")
    form.tick(P, "c1_5[0]")
    if form.copy == 3:
        own = form.pick(P, "f1_12", lambda: W.us_business(rng), lambda org: [org.name])
        form.tick(P, "c1_6[0]")
        form.put(P, "f1_11", "us-ein", W.ein(rng).form("dashed"), "H2 tin", link("ein"))
        form.put(P, "f1_12", "organisation", own.name, "H2 name", link("org"), org_kind="employer-or-client", role="disregarded-entity")
    form.put(P, "f1_13", "status", "Individual", "I1 entity type", link("status"), role="entity")

    share = rng.choice((5, 10, 12.5, 20, 25, 33.333333, 40, 50))
    for box in ("f1_14", "f1_15", "f1_16", "f1_17", "f1_18", "f1_19"):
        # A share in per cent: no side kind fits; recorded as a status with its own role.
        form.put(P, box, "status", f"{share:.6f}", "J share", link("share"), case=False, role="share-percent")

    if form.copy % 2 == 0:
        debt = cents(rng, 5000, 90000)
        form.amount(P, "f1_20", usd(debt), "nonrecourse-beginning")
        form.amount(P, "f1_21", usd(int(debt * rng.uniform(0.6, 1.0))), "nonrecourse-ending")
    recourse = cents(rng, 2000, 40000)
    form.amount(P, "f1_24", usd(recourse), "recourse-beginning")
    form.amount(P, "f1_25", usd(int(recourse * rng.uniform(0.5, 1.1))), "recourse-ending")

    beginning = cents(rng, 20000, 400000)
    contributed = cents(rng, 1000, 30000) if form.copy % 3 == 1 else 0
    income = cents(rng, -15000, 120000)
    interest, dividends = cents(rng, 20, 2500), cents(rng, 50, 6000)
    withdrawals = cents(rng, 2000, 60000)
    ending = beginning + contributed + income + interest + dividends - withdrawals
    signed = lambda value: usd(value) if value >= 0 else f"({usd(-value)})"  # noqa: E731
    form.amount(P, "f1_26", usd(beginning), "capital-beginning")
    if contributed:
        form.amount(P, "f1_27", usd(contributed), "capital-contributed")
    form.amount(P, "f1_28", signed(income + interest + dividends), "current-year-income")
    form.amount(P, "f1_30", usd(withdrawals), "withdrawals")
    form.amount(P, "f1_31", signed(ending), "capital-ending")

    form.amount(P, "f1_34", signed(income), "ordinary-business-income")
    form.amount(P, "f1_40", usd(interest), "interest-income")
    form.amount(P, "f1_41", usd(dividends), "ordinary-dividends")
    form.amount(P, "f1_42", usd(int(dividends * 0.8)), "qualified-dividends")
    if general and income > 0:
        form.text(P, "Line14", "A")
        form.amount(P, "f1_60", usd(income), "self-employment-earnings")
    form.text(P, "Line19", "A")
    form.amount(P, "f1_89", usd(withdrawals), "distributions")
    form.text(P, "Line20", "Z")
    form.amount(P, "f1_92", usd(max(income, 0)), "section-199a-income")
    return form.save()
