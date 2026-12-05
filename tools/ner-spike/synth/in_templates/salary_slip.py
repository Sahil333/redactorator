"""A monthly salary slip: the employer and its address, the employee's particulars (code,
designation, PAN, UAN, PF number, bank and account; on copies 01 and 03 the date of birth beside
the date of joining), earnings and deductions, and the net pay in figures and words. One page.
No official blank exists; the layout is the common payroll-software one.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc, rng_for
from .base import LICENCE, MONTHS_LONG, Sheet, copy_number, day, esc, finish, inr, origins, paise, words

KIND = "salary-slip"


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    layout = ("boxed", "lined", "boxed", "lined")[copy - 1]
    font = rng.choice(("arial", "helvetica") if layout == "boxed" else ("georgia", "verdana"))
    ds = rng.choice(("dash", "mon", "slash"))
    with_dob = copy in (1, 3)
    variant = f"slip-{layout}-{font}-{ds}{'-dob' if with_dob else ''}"
    doc = Doc(doc_id, KIND, "IN", variant=variant, source=f"template in_templates.salary_slip, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)

    employee = W.in_person(rng, origin=next(origins(KIND, copy, 1)), age=(23, 58))
    employer = W.in_business(rng)
    office = W.in_address(rng, length="long" if copy % 2 == 0 else None)
    bank = W.bank(rng, "IN")
    links = {key: s.link(key) for key in ("person", "employer", "address", "bank")}
    month = datetime.date(2026, rng.randint(4, 10), 1)
    joined = datetime.date(rng.randint(2012, 2025), rng.randint(1, 12), rng.randint(1, 28))
    paid_on = datetime.date(month.year, month.month + 1, 1) if month.month < 12 else datetime.date(month.year + 1, 1, 1)

    basic = paise(rng, 18_000, 120_000, 50)
    hra = basic * rng.choice((40, 50)) // 100
    special = paise(rng, 4_000, 60_000, 10)
    earnings = [("Basic", basic), ("House Rent Allowance", hra), ("Conveyance Allowance", 1_600_00), ("Medical Allowance", 1_250_00), ("Special Allowance", special)]
    pf = min(basic, 15_000_00) * 12 // 100
    tds = (sum(v for _, v in earnings) * rng.randint(3, 12) // 100) // 100 * 100
    deductions = [("Provident Fund", pf), ("Professional Tax", 200_00), ("Income Tax (TDS)", tds)]
    gross, total_ded = sum(v for _, v in earnings), sum(v for _, v in deductions)
    net = gross - total_ded

    period = s.date(f"{MONTHS_LONG[month.month - 1]} {month.year}", "pay-period", "period")
    head_name = s.org(employer.upper if layout == "boxed" else employer.name, "employer.header", links["employer"], "employer-or-client", "employer")
    head_addr = s.address_lines(office.lines(rng.choice((2, 3))), "employer.address", links["address"])

    info = [
        ("Employee Name", s.person(employee.upper if layout == "boxed" else employee.full, "employee.name", links["person"], employee.origin, "employee")),
        ("Employee Code", s.ref(W.ref(rng, "employee-number").value, "employee.code", "employee-number")),
        ("Designation", s.put("designation", W.designation(rng, "IN", "job"), "employee.designation", role="job")),
        ("Date of Joining", s.date(day(joined, ds), "employee.joining", "joining")),
    ]
    if with_dob:
        info.append(("Date of Birth", s.put("date-of-birth", day(employee.dob, ds), "employee.dob", s.link("dob"))))
    if layout == "lined":
        info.append(("Gender", s.put("gender", W.gender_word(employee), "employee.gender")))
    info += [
        ("PAN", s.ident(W.pan_for(rng, employee), "employee.pan")),
        ("UAN", s.ident(W.uan(rng), "employee.uan")),
        ("PF No.", s.ref(W.ref(rng, "pf-member-id").form(rng.choice(("plain", "slashed"))), "employee.pf", "pf-member-id")),
        ("Bank Name", s.org(bank.name, "employee.bank", links["bank"], "bank", "bank")),
        ("Bank A/c No.", s.ident(W.in_account(rng, bank), "employee.account")),
        ("Pay Date", s.date(day(paid_on, ds), "pay-date", "payment")),
    ]
    if layout == "boxed":
        if len(info) % 2:
            info.append(("", ""))
        rows = "".join(f"<tr><td class='k'>{esc(a)}</td><td>{b}</td><td class='k'>{esc(c)}</td><td>{d}</td></tr>" for (a, b), (c, d) in zip(info[0::2], info[1::2]))
    else:
        rows = "".join(f"<tr><td class='k'>{esc(a)}</td><td>{b}</td></tr>" for a, b in info)
    info_table = f"<table class='{'ruled' if layout == 'boxed' else 'lined'} info'>{rows}</table>"

    lines = []
    for index in range(max(len(earnings), len(deductions))):
        e = earnings[index] if index < len(earnings) else None
        d = deductions[index] if index < len(deductions) else None
        left = f"<td>{e[0]}</td><td class='num'>{s.amount(inr(e[1]), 'earning.' + e[0], 'earning')}</td>" if e else "<td></td><td></td>"
        right = f"<td>{esc(d[0])}</td><td class='num'>{s.amount(inr(d[1]), 'deduction.' + d[0], 'deduction')}</td>" if d else "<td></td><td></td>"
        lines.append(f"<tr>{left}{right}</tr>")
    pay = f"""<table class="ruled pay"><tr><th>Earnings</th><th class="r">Amount (Rs.)</th><th>Deductions</th><th class="r">Amount (Rs.)</th></tr>{"".join(lines)}
<tr class="b"><td>Gross Earnings</td><td class="num">{s.amount(inr(gross), "gross", "gross")}</td><td>Total Deductions</td><td class="num">{s.amount(inr(total_ded), "total-deductions", "deduction-total")}</td></tr></table>
<table class="ruled" style="margin-top:6pt"><tr><td class="k b">Net Pay</td><td class="b">Rs. {s.amount(inr(net), "net", "net-pay")}</td></tr>
<tr><td class="k">Net Pay in words</td><td>Rupees {s.amount(words(net // 100), "net-words", "net-pay-words")} Only</td></tr></table>"""

    sign = f"For {s.org(employer.upper if layout == 'boxed' else employer.name, 'employer.footer', links['employer'], 'employer-or-client', 'employer')}"
    body = f"""<div class="top"><div class="co">{head_name}</div><div class="addr">{head_addr}</div>
<div class="title">Payslip for the month of {period}</div></div>
{info_table}<div style="height:10pt"></div>{pay}
<table style="margin-top:28pt"><tr><td class="small muted">This is a computer-generated payslip and does not need a signature.</td><td class="r">{sign}<br><br>Authorised Signatory</td></tr></table>"""
    css = """.top{text-align:center;margin-bottom:10pt} .co{font-size:14pt;font-weight:bold} .addr{margin:2pt 0 6pt 0} .title{font-weight:bold;font-size:10.5pt;border-top:0.8pt solid #333;border-bottom:0.8pt solid #333;padding:3pt}
.info .k{width:30mm;color:#333} .pay td{width:25%} .k{width:42mm}"""
    return finish(doc, css, font, [body])
