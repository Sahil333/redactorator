"""A checking-account statement, two pages: the holder, a summary, and the
transactions, whose descriptions name people and businesses as banks print them.

Variants by copy: 01 Helvetica, ruled, withdrawals before deposits; 02 Georgia,
lined, one signed amount column, joint holders; 03 Arial, unruled, deposits
before withdrawals; 04 Verdana, lined, debits and credits with no balance column.
"""

from __future__ import annotations

import datetime

from .. import world as W
from .html import Sheet, copy_number, doc_rng, esc, new_doc, page_html, print_pages
from .shared import cents, origins, us_date, usd

CSS = """
table.tx { font-size: 7.8pt; margin-top: 4pt; }
table.tx th { font-size: 7.4pt; background: #f0f0f0; }
.summary td { padding: 1.5pt 4pt; }
.bankname { font-size: 15pt; font-weight: bold; }
"""
VARIANTS = {
    1: ("helvetica", "ruled", ["Date", "Description", "Withdrawals", "Deposits", "Balance"]),
    2: ("georgia", "lined", ["Date", "Transaction description", "Amount", "Balance"]),
    3: ("arial", "", ["Posted", "Description", "Deposits / Credits", "Withdrawals / Debits", "Ending balance"]),
    4: ("verdana", "lined", ["Posting date", "Details", "Debits", "Credits"]),
}
ROWS_PER_PAGE = (13, 18)


def make(doc_id: str, seed: int):
    copy = copy_number(doc_id)
    rng = doc_rng(seed, doc_id)
    font, rules, columns = VARIANTS[copy]
    doc = new_doc(doc_id, "us-bank-statement", seed, f"font={font};rules={rules or 'none'};columns={len(columns)}")
    s = Sheet(doc)
    tags = origins("us-bank-statement", copy, 5)
    bank = W.bank(rng, "US")
    bank_at = W.us_address(rng, kind=rng.choice(("street", "po-box")))
    holder = W.us_person(rng, origin=next(tags), age=(24, 78))
    joint = W.spouse_of(rng, holder) if copy == 2 else None
    home = W.us_address(rng)
    month = rng.randint(1, 11)
    start = datetime.date(2026, month, rng.choice((1, 4, 11)))
    end = (start.replace(month=month + 1) - datetime.timedelta(days=1))

    # The counterparties: people and businesses named in descriptions.
    employer = W.us_business(rng)
    payees = [W.us_person(rng, origin=next(tags)) for _ in range(4)]
    businesses = [W.us_business(rng) for _ in range(3)]
    landlord = W.us_firm(rng) if copy % 2 else W.us_business(rng)
    tax_body = W.public_body(rng, "US", kind="tax")
    links = {}

    def org(o, role, kind="employer-or-client", text=None):
        key = ("org", o.name)
        links.setdefault(key, s.link("org"))
        return s.v("organisation", text or o.name, role, links[key], org_kind=kind, role=role)

    def who(p, role, text):
        key = ("person", p.full)
        links.setdefault(key, s.link("person"))
        return s.v("person", text, role, links[key], origin=p.origin, role=role)

    # Transactions: (day, description builder, signed cents)
    events = []
    for pay_day in sorted(rng.sample(range(0, (end - start).days), 2)):
        events.append((pay_day, lambda: f"Direct Deposit {org(employer, 'employer', text=employer.name.upper())} PAYROLL", cents(rng, 1400, 4800)))
    events.append((rng.randint(0, 6), lambda: f"Online Payment to {org(landlord, 'payee')} Rent", -cents(rng, 1100, 3200)))
    for business in businesses:
        events.append((rng.randint(0, 27), lambda b=business: f"ACH Debit {org(b, 'payee', text=b.name.upper())} {s.v('reference-number', str(W.ref(rng, 'transaction-reference')), 'ach reference', s.link('ref'), role='transaction-reference')}", -cents(rng, 25, 900)))
    for index, payee in enumerate(payees):
        if index == 0:
            text = lambda p=payee: f"Zelle payment to {who(p, 'payee', p.full)} Conf# {s.v('reference-number', str(W.ref(rng, 'transaction-reference')), 'zelle reference', s.link('ref'), role='transaction-reference')}"  # noqa: E731
            events.append((rng.randint(0, 27), text, -cents(rng, 20, 600)))
        elif index == 1:
            text = lambda p=payee: f"Zelle from {who(p, 'payer', p.upper)}"  # noqa: E731
            events.append((rng.randint(0, 27), text, cents(rng, 20, 900)))
        elif index == 2:
            cut = payee.upper[:14].rstrip()
            text = lambda p=payee, c=cut: f"ZELLE TO {who(p, 'narration-cut' if c != p.upper else 'payee', c)}"  # noqa: E731
            events.append((rng.randint(0, 27), text, -cents(rng, 15, 400)))
        else:
            text = lambda p=payee: f"Mobile Deposit Check from {who(p, 'payer', p.full)}"  # noqa: E731
            events.append((rng.randint(0, 27), text, cents(rng, 50, 2500)))
            events.append((rng.randint(0, 27), lambda p=payee: f"Check {s.v('reference-number', str(W.ref(rng, 'cheque-number')), 'check number', s.link('ref'), role='check-number')} paid to {who(p, 'payee', p.full)}", -cents(rng, 40, 1200)))
    events.append((rng.randint(10, 27), lambda: f"{org(tax_body, 'payee', 'public-body', text=tax_body.name)} Tax Payment", -cents(rng, 200, 3000)))
    merchants = [W.us_business(rng) for _ in range(4)]
    while len(events) < sum(ROWS_PER_PAGE) - 2:
        business = rng.choice(merchants + businesses[:1])
        events.append((rng.randint(0, 27), lambda b=business: f"Card Purchase {org(b, 'merchant', text=b.name.upper())}", -cents(rng, 6, 260)))
    events.sort(key=lambda event: event[0])

    opening = cents(rng, 800, 24000)
    total_in = sum(amount for _, _, amount in events if amount > 0)
    total_out = -sum(amount for _, _, amount in events if amount < 0)
    closing = opening + total_in - total_out
    account = str(W.us_account(rng))

    # Page 1
    holders = who(holder, "account-holder", holder.upper if copy % 2 else holder.full)
    if joint:
        holders += "<br>" + who(joint, "account-holder", joint.upper if copy % 2 else joint.full)
    header = f"""<table><tr><td style="width:58%"><div class="bankname">{org(bank, 'bank', 'bank')}</div>
      <div class="small">{s.v('address', bank_at.one_line, 'bank address', s.link('address'), role='full')}</div>
      <div class="small">Customer service: {s.v('phone', W.us_phone(rng).form('paren'), 'bank phone', s.link('phone'))}</div></td>
      <td class="r"><div class="b">{'Account statement' if copy != 3 else 'Checking statement'}</div>
      <div>{s.date(us_date(start), 'period-start')} through {s.date(us_date(end), 'period-end')}</div>
      <div>Account number: {s.v('us-bank-account', account, 'account number', s.link('account'))}</div>
      <div>Routing number: {s.v('us-routing-number', str(W.routing(rng)), 'routing number', s.link('routing'))}</div></td></tr></table>
      <div style="margin-top:22pt">{holders}</div>"""
    home_text = "<br>".join(esc(line) for line in home.lines())
    s.v("address", " ".join(home.lines()), "holder address", s.link("address"), role="full")
    header += f'<div style="margin-bottom:14pt">{home_text}</div>'
    summary = f"""<h2>{'Summary of your account' if copy != 4 else 'Account summary'}</h2><table class="summary" style="width:60%">
      <tr><td>Beginning balance on {s.date(us_date(start), 'period-start')}</td><td class="num">{s.amount(usd(opening), 'opening-balance')}</td></tr>
      <tr><td>Deposits and other credits</td><td class="num">{s.amount(usd(total_in), 'total-credits')}</td></tr>
      <tr><td>Withdrawals and other debits</td><td class="num">{s.amount(usd(total_out), 'total-debits')}</td></tr>
      <tr><td class="b">Ending balance on {s.date(us_date(end), 'period-end')}</td><td class="num b">{s.amount(usd(closing), 'closing-balance')}</td></tr></table>"""

    def table(rows):
        return f'<table class="tx {rules}"><tr>{"".join(f"<th>{c}</th>" for c in columns)}</tr>{"".join(rows)}</table>'

    balance = opening
    pages_rows: list[list[str]] = [[], []]
    for index, (day, describe, amount) in enumerate(events):
        page = 0 if index < ROWS_PER_PAGE[0] else 1
        s.page = page
        balance += amount
        when = s.date((start + datetime.timedelta(days=day)).strftime("%m/%d"), "transaction")
        text = describe()
        value = usd(abs(amount))
        out = (f'<td class="num">{s.amount(value, "withdrawal")}</td>' if amount < 0 else "<td></td>") if copy != 2 else ""
        inn = (f'<td class="num">{s.amount(value, "deposit")}</td>' if amount > 0 else "<td></td>") if copy != 2 else ""
        running = f'<td class="num">{s.amount(usd(balance), "running-balance")}</td>' if copy != 4 else ""
        if copy == 1:
            cells = out + inn + running
        elif copy == 2:
            cells = f'<td class="num">{s.amount(("-" if amount < 0 else "") + value, "transaction-amount")}</td>' + running
        elif copy == 3:
            cells = inn + out + running
        else:
            cells = out + inn
        pages_rows[page].append(f"<tr><td>{when}</td><td>{text}</td>{cells}</tr>")
    s.page = 0
    page_one = page_html(header + summary + "<h2>Transaction details</h2>" + table(pages_rows[0]))
    s.page = 1
    tail = f"""<div class="small r">{who(holder, 'account-holder', holder.upper if copy % 2 else holder.full)} &middot; Account ending {s.v('us-bank-account', account[-4:], 'account ending', s.link('account'), role='last-four')}</div>
      <h2>Transaction details (continued)</h2>"""
    closing_line = f'<p class="b" style="margin-top:8pt">Ending balance {s.amount(usd(closing), "closing-balance")}</p>'
    page_two = page_html(tail + table(pages_rows[1]) + closing_line)
    return print_pages(doc, [page_one, page_two], font, CSS)
