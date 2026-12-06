"""A client intake sheet (tax organizer, personal information): client, spouse,
two dependents with dates of birth, employers, the refund bank.

Variants by copy: 01 Helvetica, side-by-side taxpayer and spouse columns, ruled;
02 Times, label and value stacked per person, lined; 03 Verdana, one grid with
"DOB" labels; 04 Georgia, like 01 but unruled with other label wording.
"""

from __future__ import annotations

import datetime

from .. import world as W
from .html import Sheet, copy_number, doc_rng, esc, new_doc, page_html, print_pages
from .shared import children as kids, origins, us_date

CSS = """
table.form td, table.form th { padding: 3.5pt 5pt; }
table.form th { background: #efefef; }
.firm { font-size: 13pt; font-weight: bold; }
"""
VARIANTS = {1: ("helvetica", "ruled", "Date of birth"), 2: ("times", "lined", "Birth date"), 3: ("verdana", "ruled", "DOB"), 4: ("georgia", "", "Date of birth")}


def make(doc_id: str, seed: int):
    copy = copy_number(doc_id)
    rng = doc_rng(seed, doc_id)
    font, rules, dob_label = VARIANTS[copy]
    doc = new_doc(doc_id, "us-intake-sheet", seed, f"font={font};rules={rules or 'none'};layout={copy}")
    s = Sheet(doc)
    tags = origins("us-intake-sheet", copy, 2)
    client = W.us_person(rng, origin=next(tags), age=(27, 70))
    spouse = W.spouse_of(rng, client)
    children = kids(rng, client, 2, (1, 18))
    home = W.us_address(rng)
    firm = W.us_firm(rng)
    firm_at = W.us_address(rng, kind="street")
    employers = [W.us_business(rng), W.us_firm(rng) if copy % 2 else W.us_business(rng)]
    bank = W.bank(rng, "US")
    married = datetime.date(rng.randint(max(client.dob.year, spouse.dob.year) + 20, 2024), rng.randint(1, 12), rng.randint(1, 28))
    received = datetime.date(2027, rng.randint(1, 3), rng.randint(1, 28))

    head = f"""<table><tr><td><div class="firm">{s.v('organisation', firm.name, 'firm', s.link('org'), org_kind='employer-or-client', role='preparer-firm')}</div>
      <div class="small">{s.v('address', firm_at.one_line, 'firm address', s.link('address'), role='full')}</div>
      <div class="small">Tel. {s.v('phone', W.us_phone(rng).form('dashed'), 'firm phone', s.link('phone'))}</div></td>
      <td class="r"><h1>{s.v('date', '2026', 'tax year', 'date:tax-year', role='tax-year')} {'Client Intake Sheet' if copy != 2 else 'Tax Organizer'}</h1>
      <div class="small">Date received: {s.date(us_date(received), 'received')}</div></td></tr></table>"""

    nw = '<span style="white-space:nowrap">'

    def person_values(person, role, employer):
        person_id = s.link("person")
        return {
            "Name": s.v("person", person.full if copy != 3 else person.upper, f"{role} name", person_id, origin=person.origin, role=role),
            "SSN": nw + s.v("us-ssn", W.ssn(rng).form("dashed"), f"{role} ssn", s.link("ssn")) + "</span>",
            dob_label: nw + s.v("date-of-birth", person.dob_us, f"{role} dob", s.link("dob")) + "</span>",
            "Occupation": s.v("designation", W.designation(rng, "US", kind="job"), f"{role} occupation", s.link("designation"), role="occupation"),
            "Employer": s.v("organisation", employer.name, f"{role} employer", s.link("org"), org_kind="employer-or-client", role="employer"),
            "Cell phone" if copy != 3 else "Mobile": nw + s.v("phone", W.us_phone(rng).form("paren"), f"{role} phone", s.link("phone")) + "</span>",
            "Email": s.v("email", W.email(rng, person=person), f"{role} email", s.link("email")),
        }

    you = person_values(client, "client", employers[0])
    partner = person_values(spouse, "spouse", employers[1])
    if copy in (1, 4):
        heads = ("Taxpayer", "Spouse") if copy == 1 else ("You", "Your spouse")
        rows = "".join(f"<tr><td class='lab'>{esc(k)}</td><td>{you[k]}</td><td>{partner[k]}</td></tr>" for k in you)
        people = f"<table class='form {rules}'><tr><th style='width:18%'></th><th>{heads[0]}</th><th>{heads[1]}</th></tr>{rows}</table>"
    elif copy == 2:
        block = lambda title, values: f"<h2>{title}</h2><table class='form {rules}'>" + "".join(f"<tr><td class='lab' style='width:25%'>{esc(k)}</td><td>{v}</td></tr>" for k, v in values.items()) + "</table>"  # noqa: E731
        people = block("Taxpayer", you) + block("Spouse", partner)
    else:
        keys = list(you)
        people = f"<table class='form {rules}'><tr>{''.join(f'<th>{esc(k)}</th>' for k in keys)}</tr>" + "".join(
            f"<tr>{''.join(f'<td>{values[k]}</td>' for k in keys)}</tr>" for values in (you, partner)
        ) + "</table>"
    home_text = "<br>".join(esc(line) for line in home.lines())
    s.v("address", " ".join(home.lines()), "home address", s.link("address"), role="full")
    status = "Married filing jointly" if copy != 4 else "Married filing separately"
    household = f"""<h2>Household</h2><table class='form {rules}'>
      <tr><td class='lab' style='width:25%'>Home address</td><td>{home_text}</td></tr>
      <tr><td class='lab'>Filing status</td><td>{s.v('status', status, 'filing status', s.link('status'), role='filing')}</td></tr>
      <tr><td class='lab'>Date of marriage</td><td>{s.date(us_date(married), 'marriage')}</td></tr></table>"""
    deps = []
    for child in children:
        word = "Son" if child.gender == "m" else "Daughter"
        deps.append(
            f"<tr><td>{s.v('person', child.full, 'dependent name', s.link('person'), origin=child.origin, role='dependent')}</td>"
            f"<td>{s.v('relationship', word, 'dependent relationship', s.link('relationship'), role='dependent')}</td>"
            f"<td>{s.v('date-of-birth', child.dob_us, 'dependent dob', s.link('dob'))}</td>"
            f"<td>{s.v('us-ssn', W.ssn(rng).form('dashed'), 'dependent ssn', s.link('ssn'))}</td></tr>"
        )
    dependents = f"<h2>Dependents</h2><table class='form {rules}'><tr><th>Name</th><th>Relationship</th><th>{esc(dob_label)}</th><th>SSN</th></tr>{''.join(deps)}</table>"
    refund = f"""<h2>{'Direct deposit of refund' if copy != 3 else 'Refund account'}</h2><table class='form {rules}'>
      <tr><td class='lab' style='width:25%'>Bank</td><td>{s.v('organisation', bank.name, 'refund bank', s.link('org'), org_kind='bank', role='bank')}</td></tr>
      <tr><td class='lab'>Routing number</td><td>{s.v('us-routing-number', str(W.routing(rng)), 'routing', s.link('routing'))}</td></tr>
      <tr><td class='lab'>Checking account number</td><td>{s.v('us-bank-account', str(W.us_account(rng)), 'account', s.link('account'))}</td></tr></table>"""
    signed = received - datetime.timedelta(days=rng.randint(1, 12))
    sign = f"<p style='margin-top:14pt'>Client signature: ____________________ &nbsp; Date: {s.date(us_date(signed), 'signature')}</p>"
    return print_pages(doc, [page_html(head + people + household + dependents + refund + sign)], font, CSS)
