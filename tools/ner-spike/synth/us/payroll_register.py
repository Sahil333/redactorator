"""A payroll register for one pay period: twelve employees listed "LAST, FIRST M".

Variants by copy: 01 ruled, Helvetica, ID first, full SSNs; 02 lined, Georgia, name
first with a 401(k) column; 03 unruled, Courier, taxes in one column and the
pay method (direct deposit account ending, or a check number).
"""

from __future__ import annotations

import datetime

from .. import world as W
from .html import Sheet, copy_number, doc_rng, new_doc, page_html, print_pages
from .shared import cents, origins, us_date, usd

CSS = """
table.reg { font-size: 7.4pt; margin-top: 8pt; }
table.reg th { font-size: 7pt; background: #eee; }
.head td { padding: 0 4pt 0 0; }
"""


def make(doc_id: str, seed: int):
    copy = copy_number(doc_id)
    rng = doc_rng(seed, doc_id)
    variant = {1: ("helvetica", "ruled"), 2: ("georgia", "lined"), 3: ("courier", "")}[copy]
    doc = new_doc(doc_id, "us-payroll-register", seed, f"font={variant[0]};rules={variant[1] or 'none'}")
    s = Sheet(doc)
    company = W.us_business(rng)
    where = W.us_address(rng, kind="street")
    tags = origins("us-payroll-register", copy, 12)
    end = datetime.date(2026, rng.randint(1, 11), rng.choice((14, 15, 28)))
    start = end - datetime.timedelta(days=13)
    paid = end + datetime.timedelta(days=rng.choice((3, 5, 6)))

    org_id = s.link("org")
    head = f"""<table class="head"><tr><td style="width:60%"><h1>{s.v("organisation", company.name, "company", org_id, org_kind="employer-or-client", role="employer")}</h1>
      <div>{s.v("address", where.one_line, "company address", s.link("address"), role="full")}</div>
      <div class="lab">EIN {s.v("us-ein", W.ein(rng).form("dashed"), "company ein", s.link("ein"))}</div></td>
      <td class="r"><h2>{"Payroll Register" if copy != 2 else "Payroll Summary by Employee"}</h2>
      <div>{"Pay period" if copy != 3 else "Period"}: {s.date(us_date(start), "period-start")} to {s.date(us_date(end), "period-end")}</div>
      <div>{"Check date" if copy != 2 else "Pay date"}: {s.date(us_date(paid), "pay-date")}</div></td></tr></table>"""

    if copy == 1:
        columns = ["Emp #", "Employee", "Title", "SSN", "Rate", "Gross", "Federal", "Soc Sec", "Medicare", "State", "Net Pay"]
    elif copy == 2:
        columns = ["Employee", "Emp ID", "Position", "Gross Pay", "Fed W/H", "FICA SS", "FICA Med", "State W/H", "401(k)", "Net Pay"]
    else:
        columns = ["Employee", "No.", "Job", "Gross", "Taxes", "Deduct.", "Net", "Paid by"]
    rows, totals = [], {}
    for _ in range(12):
        person = W.us_person(rng, origin=next(tags), age=(19, 66))
        name = s.v("person", person.last_first(upper=copy != 2), "register row", s.link("person"), origin=person.origin, role="employee")
        number = s.v("reference-number", str(W.ref(rng, "employee-number")), "employee number", s.link("ref"), role="employee-number")
        title = s.v("designation", W.designation(rng, "US", kind="job"), "title", s.link("designation"), role="job-title")
        hourly = rng.random() < 0.5
        rate = cents(rng, 16, 58) if hourly else cents(rng, 38000, 165000) // 26
        gross = rate * rng.choice((72, 76, 80, 80, 80, 84)) if hourly else rate
        federal = int(gross * rng.uniform(0.07, 0.18))
        social, medicare = round(gross * 0.062), round(gross * 0.0145)
        state = int(gross * rng.uniform(0.02, 0.05))
        retirement = int(gross * rng.choice((0, 0.03, 0.05, 0.06)))
        net = gross - federal - social - medicare - state - retirement
        values = {"Rate": rate, "Gross": gross, "Federal": federal, "Soc Sec": social, "Medicare": medicare, "State": state, "Net": net, "401(k)": retirement, "Taxes": federal + social + medicare + state}
        for key, value in values.items():
            totals[key] = totals.get(key, 0) + value
        amount = lambda key, role: f'<td class="num">{s.amount(usd(values[key]), role)}</td>'  # noqa: E731
        if copy == 1:
            ssn = s.v("us-ssn", W.ssn(rng).form("dashed"), "ssn", s.link("ssn"))
            cells = f"<td>{number}</td><td>{name}</td><td>{title}</td><td style='white-space:nowrap'>{ssn}</td>" + "".join(
                amount(key, role) for key, role in (("Rate", "pay-rate"), ("Gross", "gross-pay"), ("Federal", "federal-withholding"), ("Soc Sec", "social-security-tax"), ("Medicare", "medicare-tax"), ("State", "state-withholding"), ("Net", "net-pay"))
            )
        elif copy == 2:
            cells = f"<td>{name}</td><td>{number}</td><td>{title}</td>" + "".join(
                amount(key, role) for key, role in (("Gross", "gross-pay"), ("Federal", "federal-withholding"), ("Soc Sec", "social-security-tax"), ("Medicare", "medicare-tax"), ("State", "state-withholding"), ("401(k)", "401k-deferral"), ("Net", "net-pay"))
            )
        else:
            if rng.random() < 0.75:
                method = "DD *" + s.v("us-bank-account", str(W.us_account(rng))[-4:], "direct deposit account ending", s.link("account"), role="last-four")
            else:
                method = "Chk " + s.v("reference-number", str(W.ref(rng, "cheque-number")), "check number", s.link("ref"), role="check-number")
            cells = f"<td>{name}</td><td>{number}</td><td>{title}</td>" + "".join(
                amount(key, role) for key, role in (("Gross", "gross-pay"), ("Taxes", "total-taxes"), ("401(k)", "deductions"), ("Net", "net-pay"))
            ) + f"<td>{method}</td>"
        rows.append(f"<tr>{cells}</tr>")
    total = lambda key, role: f'<td class="num b">{s.amount(usd(totals[key]), role)}</td>'  # noqa: E731
    if copy == 1:
        foot = '<td colspan="5" class="b">Company totals</td>' + "".join(total(k, r) for k, r in (("Gross", "total-gross"), ("Federal", "total-federal"), ("Soc Sec", "total-social-security"), ("Medicare", "total-medicare"), ("State", "total-state"), ("Net", "total-net")))
    elif copy == 2:
        foot = '<td colspan="3" class="b">Totals</td>' + "".join(total(k, r) for k, r in (("Gross", "total-gross"), ("Federal", "total-federal"), ("Soc Sec", "total-social-security"), ("Medicare", "total-medicare"), ("State", "total-state"), ("401(k)", "total-401k"), ("Net", "total-net")))
    else:
        foot = '<td colspan="3" class="b">TOTAL</td>' + "".join(total(k, r) for k, r in (("Gross", "total-gross"), ("Taxes", "total-taxes"), ("401(k)", "total-deductions"), ("Net", "total-net"))) + "<td></td>"
    table = f'<table class="reg {variant[1]}"><tr>{"".join(f"<th>{c}</th>" for c in columns)}</tr>{"".join(rows)}<tr>{foot}</tr></table>'
    approver = W.us_person(rng, origin=next(tags))
    sign = f"""<p style="margin-top:14pt">{"Approved by" if copy != 3 else "Reviewed"}: {s.v("person", approver.full, "approver", s.link("person"), origin=approver.origin, role="approver")},
      {s.v("designation", W.designation(rng, "US", kind="job"), "approver title", s.link("designation"), role="job-title")}</p>"""
    return print_pages(doc, [page_html(head + table + sign)], variant[0], CSS)
