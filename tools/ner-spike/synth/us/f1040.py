"""Form 1040, pages 1 and 2: a joint return with two or three dependents and a paid preparer.

Field map, from the blank's XFA tooltips. Page 1:
  f1_14 your first name and initial   f1_15 last name   f1_16 your SSN (9 cells)
  f1_17 spouse's first name, initial  f1_18 last name   f1_19 spouse's SSN (9 cells)
  f1_20 home address   f1_21 apt   f1_22 city   f1_23 state   f1_24 ZIP
  c1_8[1] (first) married filing jointly
  dependents 1-4: f1_31..34 first name, f1_35..38 last name, f1_39..42 SSN (9 cells),
    f1_43..46 relationship, c1_30..33[0] child tax credit
  f1_47 1a wages   f1_57 1z   f1_59 2b taxable interest   f1_60 3a qualified dividends   f1_61 3b ordinary
  f1_73 9 total income   f1_74 10 adjustments   f1_75 11a adjusted gross income
Page 2:
  f2_01 11b   f2_02 12e deduction   f2_06 14   f2_07 15 taxable income   f2_09 16 tax   f2_11 18
  f2_12 19 child tax credit   f2_14 21   f2_15 22   f2_17 24a   f2_19 24c   f2_20 25a W-2 withholding
  f2_23 25d   f2_34 33 total payments   f2_35 34 overpaid   f2_36 35a refund   f2_37 routing (9 cells)
  c2_15[0] checking   f2_38 account (17 cells)   f2_40 37 amount owed
  f2_42 designee's name   f2_43 designee's phone   f2_44 designee PIN (5 cells)
  f2_45 your occupation   f2_47 spouse's occupation   f2_49 phone   f2_50 email
  f2_51 preparer's name   f2_52 PTIN   f2_53 firm's name   f2_54 firm's phone   f2_55 firm's address   f2_56 firm's EIN
"""

from __future__ import annotations

from .. import world as W
from .irs import IrsForm
from .shared import children as kids, Links, origins


def dollars(value: int) -> str:
    return f"{value:,}"


def make(doc_id: str, seed: int):
    form = IrsForm(doc_id, "f1040", "f1040.pdf", [0, 1], seed)
    rng, link = form.rng, Links()
    tags = origins("f1040", form.copy, 3)
    taxpayer = W.us_person(rng, origin=next(tags), age=(28, 60))
    spouse = W.spouse_of(rng, taxpayer)
    children = kids(rng, taxpayer, 3 if form.copy == 6 else 2, (2, 17))
    home = W.us_address(rng)

    # Page 1: who
    people = [(taxpayer, "taxpayer", "f1_14", "f1_15", "f1_16"), (spouse, "spouse", "f1_17", "f1_18", "f1_19")]
    for person, role, first_box, last_box, ssn_box in people:
        person_id = link("person")
        form.put(0, first_box, "person", person.first_mi, f"{role} first name", person_id, origin=person.origin, role=role)
        form.put(0, last_box, "person", person.last_suffix, f"{role} last name", person_id, origin=person.origin, role=role)
        form.comb(0, ssn_box, "us-ssn", W.ssn(rng).form("plain"), f"{role} ssn", link("ssn"))
    home_id = link("address")
    form.put(0, "f1_20", "address", home.street, "home address", home_id, role="part:street")
    if home.unit:
        form.put(0, "f1_21", "address", home.unit.replace("Apt ", "").replace("Unit ", ""), "apt", home_id, role="part:unit")
    form.put(0, "f1_22", "address", home.city, "city", home_id, role="part:city")
    form.put(0, "f1_23", "address", home.state, "state", home_id, case=False, role="part:state")
    form.put(0, "f1_24", "address", home.zip, "zip", home_id, role="part:zip")
    form.tick(0, "c1_8[1]")
    for column, child in enumerate(children):
        child_id = link("person")
        form.put(0, f"f1_{31 + column}", "person", child.first, f"dependent {column + 1} first name", child_id, origin=child.origin, role="dependent")
        form.put(0, f"f1_{35 + column}", "person", child.last_suffix, f"dependent {column + 1} last name", child_id, origin=child.origin, role="dependent")
        form.comb(0, f"f1_{39 + column}", "us-ssn", W.ssn(rng).form("plain"), f"dependent {column + 1} ssn", link("ssn"))
        word = "Son" if child.gender == "m" else "Daughter"
        form.put(0, f"f1_{43 + column}", "relationship", word, f"dependent {column + 1} relationship", link("relationship"), role="dependent")
        if child.age < 17:
            form.tick(0, f"c1_{30 + column}[0]")

    # Page 1: income
    wages = rng.randint(48000, 240000)
    interest = rng.randint(40, 4200) if form.copy % 2 else 0
    dividends = rng.randint(120, 9000) if form.copy % 3 != 1 else 0
    adjustments = rng.randint(300, 7000) if form.copy % 2 == 0 else 0
    total = wages + interest + dividends
    agi = total - adjustments
    money = lambda page, box, value, role: form.amount(page, box, dollars(value), role)  # noqa: E731
    money(0, "f1_47", wages, "line-1a-wages")
    money(0, "f1_57", wages, "line-1z")
    if interest:
        money(0, "f1_59", interest, "line-2b-taxable-interest")
    if dividends:
        money(0, "f1_60", int(dividends * 0.7), "line-3a-qualified-dividends")
        money(0, "f1_61", dividends, "line-3b-ordinary-dividends")
    money(0, "f1_73", total, "line-9-total-income")
    if adjustments:
        money(0, "f1_74", adjustments, "line-10-adjustments")
    money(0, "f1_75", agi, "line-11a-agi")

    # Page 2: tax and payments
    deduction = 32200
    taxable = max(0, agi - deduction)
    tax = int(taxable * rng.uniform(0.1, 0.17))
    credit = min(tax, 2200 * sum(child.age < 17 for child in children))
    after = tax - credit
    withheld = int(tax * rng.uniform(0.7, 1.3)) + rng.randint(0, 900)
    money(1, "f2_01", agi, "line-11b-agi")
    money(1, "f2_02", deduction, "line-12e-deduction")
    money(1, "f2_06", deduction, "line-14")
    money(1, "f2_07", taxable, "line-15-taxable-income")
    money(1, "f2_09", tax, "line-16-tax")
    money(1, "f2_11", tax, "line-18")
    if credit:
        money(1, "f2_12", credit, "line-19-child-tax-credit")
        money(1, "f2_14", credit, "line-21")
    money(1, "f2_15", after, "line-22")
    money(1, "f2_17", after, "line-24a-total-tax")
    money(1, "f2_19", after, "line-24c")
    money(1, "f2_20", withheld, "line-25a-withholding")
    money(1, "f2_23", withheld, "line-25d")
    money(1, "f2_34", withheld, "line-33-total-payments")
    if withheld > after:
        money(1, "f2_35", withheld - after, "line-34-overpaid")
        money(1, "f2_36", withheld - after, "line-35a-refund")
        form.comb(1, "f2_37", "us-routing-number", str(W.routing(rng)), "35b routing", link("routing"))
        form.tick(1, "c2_15[0]")
        form.comb(1, "f2_38", "us-bank-account", str(W.us_account(rng)), "35d account", link("account"))
    elif after > withheld:
        money(1, "f2_40", after - withheld, "line-37-amount-owed")

    # Page 2: designee, signatures, preparer
    if form.copy in (2, 5):
        designee = W.us_person(rng, origin=next(tags))
        form.lines(1, "f2_42", [("person", [designee.full], "designee", link("person"), {"origin": designee.origin, "role": "designee"})])
        form.put(1, "f2_43", "phone", W.us_phone(rng).form("paren"), "designee phone", link("phone"), case=False)
        form.comb(1, "f2_44", "reference-number", f"{rng.randint(10000, 99999)}", "designee pin", link("ref"), role="designee-pin")
    form.put(1, "f2_45", "designation", W.designation(rng, "US", kind="occupation"), "your occupation", link("designation"), role="occupation")
    form.put(1, "f2_47", "designation", W.designation(rng, "US", kind="occupation"), "spouse occupation", link("designation"), role="occupation")
    form.put(1, "f2_49", "phone", W.us_phone(rng).form("dashed" if form.copy % 2 else "paren"), "phone", link("phone"), case=False)
    form.put(1, "f2_50", "email", W.email(rng, person=taxpayer), "email", link("email"), case=False)
    preparer = W.us_person(rng, origin=next(tags), age=(30, 68))
    firm = W.us_firm(rng)
    office = W.us_address(rng, kind="street")
    form.put(1, "f2_51", "person", [preparer.full, f"{preparer.first_mi} {preparer.last_suffix}", preparer.initials_form], "preparer", link("person"), origin=preparer.origin, role="preparer")
    form.put(1, "f2_52", "us-ptin", str(W.ptin(rng)), "ptin", link("ptin"))
    form.put(1, "f2_53", "organisation", firm.name, "firm name", link("org"), org_kind="employer-or-client", role="preparer-firm")
    form.put(1, "f2_54", "phone", W.us_phone(rng).form("paren"), "firm phone", link("phone"), case=False)
    form.put(1, "f2_55", "address", office.one_line, "firm address", link("address"), role="full")
    form.put(1, "f2_56", "us-ein", W.ein(rng).form("dashed"), "firm ein", link("ein"))
    return form.save()
