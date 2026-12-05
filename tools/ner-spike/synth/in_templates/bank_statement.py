"""An Indian savings-account statement, two pages: the bank, the branch and its address, the
holder and the holder's address, then the transactions. Narrations are in the shapes banks
print (`UPI/<ref>/<name>/<handle>/<bank>`, `NEFT-<ref>-<name>`, `IMPS/<ref>/<name>/<bank>`),
names upper-cased and some cut short. A cut name is planted as printed with role
`narration-cut`; a whole one with role `narration`.

Each narration is one table cell; a line may break only after a slash or a hyphen (`<wbr>`),
so no planted value is split inside a word.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc, rng_for
from .base import LICENCE, Sheet, copy_number, day, esc, finish, inr, origins, paise

KIND = "in-bank-statement"
ROWS = (21, 19)  # transactions on page 1 and page 2


def _cut(name: str, limit: int) -> tuple[str, bool]:
    """The name as a narration field of `limit` characters prints it, and whether it was cut."""
    if len(name) <= limit:
        return name, False
    return name[:limit].rstrip(" ."), True


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    layout = ("classic", "modern", "classic", "modern")[copy - 1]
    font = rng.choice(("helvetica", "arial") if layout == "classic" else ("verdana", "times"))
    ds = rng.choice(("dash", "slash", "mon")) if layout == "classic" else rng.choice(("space", "mon"))
    variant = f"stmt-{layout}-{font}-{ds}"
    doc = Doc(doc_id, KIND, "IN", variant=variant, source=f"template in_templates.bank_statement, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)

    cycle = origins(KIND, copy, 9)
    holder = W.in_person(rng, origin=next(cycle), age=(24, 70))
    nominee = W.in_person(rng, origin=holder.origin, age=(10, 70), subgroup=holder.subgroup)
    payees = []
    while len(payees) < 7:
        p = W.in_person(rng, origin=next(cycle))
        if p.upper not in {q.upper for q in payees} | {holder.upper, nominee.upper} and holder.upper not in p.upper:
            payees.append(p)
    bank = W.bank(rng, "IN")
    employer = W.in_business(rng)
    merchants = []
    while len(merchants) < 3:
        m = rng.choice((W.in_business, W.in_proprietorship))(rng)
        if m.upper not in {x.upper for x in merchants} | {employer.upper}:
            merchants.append(m)
    home = W.in_address(rng, length="long" if copy % 2 else None, origin=holder.origin)
    branch_addr = W.in_address(rng, state=home.state)
    account = W.in_account(rng, bank)
    links = {key: s.link(key) for key in ("holder", "nominee", "bank", "employer", "home", "branch", "account")}
    payee_links = [s.link("person") for _ in payees]
    merchant_links = [s.link("org") for _ in merchants]
    upis = [W.upi(rng, p) for p in payees]
    merchant_upis = [W.upi(rng) for _ in merchants]

    year, month = 2026, rng.randint(4, 9)
    start = datetime.date(year, month, 1)
    end = datetime.date(year, month + 2, 1) - datetime.timedelta(days=1)  # two months
    count = sum(ROWS)
    dates = sorted(start + datetime.timedelta(days=rng.randint(1, (end - start).days - 1)) for _ in range(count))

    # ------------------------------------------------------------------ the transactions
    def bank_code():
        return W.bank(rng, "IN").code

    def narration(kind: str, index: int) -> tuple[str, str]:
        """(html of the narration, the reference planted) for one transaction."""
        ref_kind = {"upi-out": "upi", "upi-in": "upi", "merchant": "upi", "neft-out": "neft", "salary": "neft", "imps": "imps"}[kind]
        ref = W.ref(rng, "transaction-reference", kind=ref_kind, bank_code=bank.code if kind == "neft-out" else bank_code()).value
        ref_html = s.ref(ref, f"txn{index}.ref", "transaction-reference")
        if kind == "salary":
            who = s.org(employer.upper, f"txn{index}.employer", links["employer"], "employer-or-client", "payer")
            return f"NEFT-<wbr>{ref_html}-<wbr>{who}-<wbr>SALARY", ref
        if kind == "merchant":
            n = rng.randrange(len(merchants))
            who = s.org(merchants[n].upper, f"txn{index}.merchant", merchant_links[n], merchants[n].org_kind, "payee")
            return f"UPI/<wbr>{ref_html}/<wbr>{who}/<wbr>{s.ident(merchant_upis[n], f'txn{index}.upi')}/<wbr>{bank_code()}", ref
        n = rng.randrange(len(payees))
        person = payees[n]
        printed, cut = _cut(person.upper, rng.choice((12, 16, 20, 30)))
        who = s.person(printed, f"txn{index}.name", payee_links[n], person.origin, "narration-cut" if cut else "narration")
        if kind in ("upi-out", "upi-in"):
            return f"UPI/<wbr>{ref_html}/<wbr>{who}/<wbr>{s.ident(upis[n], f'txn{index}.upi')}/<wbr>{bank_code()}", ref
        if kind == "imps":
            return f"IMPS/<wbr>{ref_html}/<wbr>{who}/<wbr>{bank_code()}", ref
        return f"NEFT-<wbr>{ref_html}-<wbr>{who}", ref

    kinds = ["salary"] + [rng.choice(("upi-out", "upi-out", "merchant", "merchant", "upi-in", "neft-out", "imps")) for _ in range(count - 2)]
    kinds.insert(ROWS[0] + rng.randint(0, 3), "salary")
    balance = paise(rng, 8_000, 260_000)
    opening = balance
    salary = paise(rng, 35_000, 180_000, 1)
    rows = [[], []]
    totals = {"debit": 0, "credit": 0}
    for index, (kind, on) in enumerate(zip(kinds, dates)):
        s.page = 0 if index < ROWS[0] else 1
        credit = kind in ("salary", "upi-in")
        amount = salary if kind == "salary" else paise(rng, 80, 2_500) if kind == "merchant" else paise(rng, 500, 40_000, rng.choice((1, 100, 500)))
        if not credit and amount > balance:
            amount = balance // 3
        balance += amount if credit else -amount
        totals["credit" if credit else "debit"] += amount
        text, _ = narration(kind, index)
        slot = f"txn{index}"
        when = s.date(day(on, ds), slot + ".date", "transaction")
        value_date = s.date(day(on, ds), slot + ".value-date", "transaction")
        money = s.amount(inr(amount), slot + (".credit" if credit else ".debit"), "transaction")
        rows[s.page].append(f"<tr><td class='nw'>{when}</td><td class='nar'>{text}</td><td class='nw'>{value_date}</td>"
                            f"<td class='num'>{'' if credit else money}</td><td class='num'>{money if credit else ''}</td><td class='num'>{s.amount(inr(balance), slot + '.balance', 'balance')}</td></tr>")  # fmt: skip

    head = "<tr><th>Txn Date</th><th>Narration</th><th>Value Date</th><th class='r'>Withdrawal (Dr)</th><th class='r'>Deposit (Cr)</th><th class='r'>Balance</th></tr>"
    if layout == "modern":
        head = "<tr><th>Date</th><th>Description</th><th>Value Dt</th><th class='r'>Debit</th><th class='r'>Credit</th><th class='r'>Balance</th></tr>"

    # ------------------------------------------------------------------ page 2's own header and the summary
    s.page = 1
    p2_head = (f"<div class='p2'><b>{s.org(bank.name, 'p2.bank', links['bank'], 'bank', 'bank')}</b> &nbsp; Statement of Account &nbsp; "
               f"A/c No. {s.ident(account, 'p2.account', links['account'])} &nbsp; {s.person(holder.upper, 'p2.holder', links['holder'], holder.origin, 'account-holder')}</div>")  # fmt: skip
    summary = f"""<table class="ruled sumry"><tr><th>Opening Balance</th><th>Total Debits</th><th>Total Credits</th><th>Closing Balance</th></tr>
<tr><td class="num">{s.amount(inr(opening), "summary.opening", "balance")}</td><td class="num">{s.amount(inr(totals["debit"]), "summary.debits", "debit-total")}</td>
<td class="num">{s.amount(inr(totals["credit"]), "summary.credits", "credit-total")}</td><td class="num">{s.amount(inr(balance), "summary.closing", "balance")}</td></tr></table>"""
    page2 = f"""{p2_head}<table class="lined tx">{head}{"".join(rows[1])}</table>{summary}
<p class="small muted" style="margin-top:10pt">This is a computer generated statement and does not require a signature. Please examine the entries and report any discrepancy to the branch within 15 days.</p>
<p class="small muted">*** End of Statement ***</p>"""

    # ------------------------------------------------------------------ page 1's header
    s.page = 0
    holder_lines = s.address_lines(home.lines(), "holder.address", links["home"])
    branch_name = s.put("address", f"{branch_addr.town} {rng.choice(('Main', 'City', 'Camp', 'Market'))}", "branch.name", links["branch"], role="part:branch")
    branch_lines = s.address_lines(branch_addr.lines(2), "branch.address", links["branch"])
    details = [
        ("Customer ID", s.ref(W.ref(rng, "customer-id").value, "customer-id", "customer-id")),
        ("Account No.", s.ident(account, "account", links["account"])),
        ("Account Type", s.put("status", rng.choice(("Savings Account", "Savings - Regular", "SB General")), "account-type", role="account-type")),
        ("IFSC", s.ident(W.ifsc(rng, bank), "ifsc")),
        ("MICR", s.ref("".join(str(rng.randint(0, 9)) for _ in range(9)), "micr", "micr-code")),
        ("Nominee", s.person(nominee.upper, "nominee", links["nominee"], nominee.origin, "nominee")),
        ("Registered Mobile", s.ident(W.in_phone(rng), "mobile", form="plain")),
        ("Registered Email", s.ident(W.email(rng, person=holder, country="IN"), "email")),
        ("Statement Period", f"{s.date(day(start, ds), 'period.start', 'period-start')} to {s.date(day(end, ds), 'period.end', 'period-end')}"),
    ]
    details_html = "".join(f"<tr><td class='k'>{esc(a)}</td><td>{b}</td></tr>" for a, b in details)
    page1 = f"""<table class="top"><tr><td><div class="bank">{s.org(bank.name, "bank", links["bank"], "bank", "bank")}</div>
<div><span class="lab">Branch:</span> {branch_name}</div><div class="small">{branch_lines}</div></td>
<td class="r"><div class="b">Statement of Account</div></td></tr></table>
<table class="hdr"><tr><td class="holder"><div class="b">{s.person(holder.upper, "holder.name", links["holder"], holder.origin, "account-holder")}</div><div>{holder_lines}</div></td>
<td><table class="det">{details_html}</table></td></tr></table>
<table class="lined tx">{head}{"".join(rows[0])}</table>"""
    css = """.bank{font-size:15pt;font-weight:bold;margin-bottom:2pt} .top{margin-bottom:6pt;border-bottom:1pt solid #333} .hdr{margin-bottom:8pt} .holder{width:48%;padding-right:10pt}
.det td{padding:1pt 3pt;font-size:8pt} .det .k{width:30mm;color:#333} .tx{table-layout:fixed} .tx td,.tx th{font-size:7.8pt;padding:2pt 3pt}
.tx th:nth-child(1){width:17mm} .tx th:nth-child(2){width:auto} .tx th:nth-child(3){width:17mm} .tx th:nth-child(4),.tx th:nth-child(5),.tx th:nth-child(6){width:22mm}
.nar{overflow-wrap:normal;word-break:normal} .p2{border-bottom:1pt solid #333;padding-bottom:3pt;margin-bottom:6pt} .sumry{margin-top:10pt}"""
    if ds == "mon" or ds == "space":
        css += " .tx th:nth-child(1),.tx th:nth-child(3){width:19mm}"
    return finish(doc, css, font, [page1, page2])
