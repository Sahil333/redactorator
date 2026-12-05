"""Monthly rent receipts, several to a page, as a tenant gives them to an employer for a
house-rent claim: the tenant, the landlord, the rented property's address, the landlord's PAN,
the rent in figures and words, the month, the date and how it was paid. No official blank.

Layouts: four receipts on one page, or three a page on two pages (six months).
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc, rng_for
from .base import LICENCE, MONTHS_LONG, Sheet, copy_number, day, finish, inr, origins, words

KIND = "rent-receipts"
WORDING = {
    "formal": ("Received with thanks from", "a sum of Rs.", "towards the rent of the residential property situated at", "for the month of"),
    "short": ("Received from", "the sum of Rs.", "being rent for the house at", "for"),
}


def make(doc_id: str, seed: int) -> Doc:
    rng = rng_for(seed, doc_id)
    copy = copy_number(doc_id)
    layout = ("four", "six", "four")[copy - 1]
    wording = ("formal", "short", "short")[copy - 1]
    font = rng.choice(("georgia", "times") if wording == "formal" else ("helvetica", "verdana", "courier"))
    ds = rng.choice(("dash", "slash", "long"))
    variant = f"rent-{layout}-{wording}-{font}-{ds}"
    doc = Doc(doc_id, KIND, "IN", variant=variant, source=f"template in_templates.rent_receipts, variant {variant}, generator seed {seed}", licence=LICENCE, seed=seed)
    s = Sheet(doc, rng)

    cycle = origins(KIND, copy, 2)
    tenant = W.in_person(rng, origin=next(cycle), age=(24, 50))
    landlord = W.in_person(rng, origin=next(cycle), age=(40, 80))
    home = W.in_address(rng, length="long" if copy != 2 else None, origin=landlord.origin)
    pan = W.pan_for(rng, landlord)
    rent = rng.randrange(8_000, 60_000, 500) * 100
    mode = rng.choice(("cash", "cheque", "upi"))
    links = {key: s.link(key) for key in ("tenant", "landlord", "address", "pan")}
    tenant_name = tenant.full if wording == "formal" else tenant.upper
    landlord_name = landlord.full
    received, sum_of, towards, month_word = WORDING[wording]

    first = datetime.date(2026, rng.randint(4, 6), 1)
    count, per_page = (4, 4) if layout == "four" else (6, 3)
    pages: list[list[str]] = [[] for _ in range(count // per_page)]
    for index in range(count):
        s.page = index // per_page
        month = datetime.date(first.year + (first.month + index - 1) // 12, (first.month + index - 1) % 12 + 1, 1)
        issued = month + datetime.timedelta(days=rng.randint(1, 7))
        slot = f"receipt{index + 1}"
        if mode == "cash":
            paid = "in cash"
        elif mode == "cheque":
            paid = f"by cheque no. {s.ref(W.ref(rng, 'cheque-number').value, slot + '.cheque', 'cheque-number')}"
        else:
            paid = f"by UPI, reference {s.ref(W.ref(rng, 'transaction-reference', kind='upi').value, slot + '.upi-ref', 'transaction-reference')}"
        number = s.ref(f"{rng.choice(('RR', 'R'))}/{month.year % 100}-{(month.year + 1) % 100}/{index + 1:02d}{rng.randint(10, 99)}", slot + ".number", "receipt-number")
        pages[s.page].append(f"""<div class="rc"><div class="rh"><span class="b">RENT RECEIPT</span><span>No. {number}</span>
<span>Date: {s.date(day(issued, ds), slot + '.date', 'issue')}</span></div>
<p>{received} <b>{s.person(tenant_name, slot + '.tenant', links['tenant'], tenant.origin, 'tenant')}</b> {sum_of} <b>{s.amount(inr(rent), slot + '.rent', 'rent')}</b>
(Rupees {s.amount(words(rent // 100), slot + '.rent-words', 'rent-words')} only) {paid}
{towards} {s.address_full(home.one_line, slot + '.property', links['address'])}
{month_word} {s.date(f"{MONTHS_LONG[month.month - 1]} {month.year}", slot + '.month', 'period')}.</p>
<table class="sg"><tr><td>PAN of Landlord: <b>{s.ident(pan, slot + '.pan', links['pan'])}</b></td><td class="stamp">Revenue<br>Stamp</td>
<td class="r">{s.person(landlord_name, slot + '.landlord', links['landlord'], landlord.origin, 'landlord')}<br><span class="small">(Signature of Landlord)</span></td></tr></table></div>""")
    css = """.rc{border:0.8pt dashed #555;padding:8pt 10pt;margin-bottom:11pt} .rh{display:flex;justify-content:space-between;margin-bottom:5pt}
.rc p{line-height:1.45} .sg td{vertical-align:bottom} .stamp{width:20mm;height:20mm;border:0.6pt solid #777;text-align:center;vertical-align:middle !important;font-size:7pt;color:#666}
.sg .r{width:45%}"""
    if layout == "six":
        css += " .rc{margin-bottom:22pt;padding:12pt 12pt}"
    return finish(doc, css, font, ["".join(receipts) for receipts in pages])
