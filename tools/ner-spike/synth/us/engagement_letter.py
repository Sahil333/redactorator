"""An engagement letter from a CPA firm to a married couple: prose, one page.

Variants by copy: 01 Georgia, letterhead centred, address in lines; 02 Times,
letterhead at the left with the address on one line, a fixed fee; 03 Helvetica,
the client's own business named, an hourly rate and a retainer.
"""

from __future__ import annotations

import datetime

from .. import world as W
from .html import Sheet, copy_number, doc_rng, esc, new_doc, page_html, print_pages
from .shared import cents, origins, us_date, usd

CSS = """
section.page { font-size: 10.2pt; line-height: 1.38; }
.letterhead { border-bottom: 0.8pt solid #333; padding-bottom: 6pt; margin-bottom: 16pt; }
.firm { font-size: 15pt; font-weight: bold; letter-spacing: 0.3pt; }
p { margin: 0 0 8pt 0; }
"""
VARIANTS = {1: "georgia", 2: "times", 3: "helvetica"}


def make(doc_id: str, seed: int):
    copy = copy_number(doc_id)
    rng = doc_rng(seed, doc_id)
    font = VARIANTS[copy]
    doc = new_doc(doc_id, "us-engagement-letter", seed, f"font={font};letter={copy}")
    s = Sheet(doc)
    tags = origins("us-engagement-letter", copy, 3)
    client = W.us_person(rng, origin=next(tags), age=(30, 72))
    spouse = W.spouse_of(rng, client)
    partner = W.us_person(rng, origin=next(tags), age=(35, 68))
    firm = W.us_firm(rng)
    office = W.us_address(rng, kind="street")
    home = W.us_address(rng)
    business = W.us_business(rng)
    sent = datetime.date(2027, 1, rng.randint(5, 28))
    due = sent + datetime.timedelta(days=rng.choice((14, 21, 30)))

    firm_id, client_id, spouse_id, partner_id = s.link("org"), s.link("person"), s.link("person"), s.link("person")
    name = lambda person, pid, role, text=None: s.v("person", text or person.full, role, pid, origin=person.origin, role=role)  # noqa: E731
    firm_name = lambda: s.v("organisation", firm.name, "firm", firm_id, org_kind="employer-or-client", role="cpa-firm")  # noqa: E731

    office_id = s.link("address")
    if copy == 2:
        address = s.v("address", office.one_line, "firm address", office_id, role="full")
        letterhead = f'<div class="letterhead"><div class="firm">{firm_name()}</div><div class="small">Certified Public Accountants &middot; {address}</div>'
    else:
        s.v("address", " ".join(office.lines()), "firm address", office_id, role="full")
        address = "<br>".join(esc(line) for line in office.lines())
        letterhead = f'<div class="letterhead" style="text-align:center"><div class="firm">{firm_name()}</div><div class="small">Certified Public Accountants<br>{address}</div>'
    letterhead += f'<div class="small">Tel. {s.v("phone", W.us_phone(rng).form("paren"), "firm phone", s.link("phone"))}</div></div>'

    s.v("address", " ".join(home.lines()), "client address", s.link("address"), role="full")
    addressee = f"""<p>{s.date(sent.strftime('%B %-d, %Y'), 'letter')}</p>
      <p>{name(client, client_id, 'client')}<br>{name(spouse, spouse_id, 'spouse')}<br>{'<br>'.join(esc(line) for line in home.lines())}</p>"""
    year = s.v("date", "2026", "tax year", "date:tax-year", role="tax-year")
    same = client.last == spouse.last
    dear = f"Dear {esc(client.honorific)} and {'Mrs.' if spouse.gender == 'f' else 'Mr.'} {name(client, client_id, 'client', client.last)}:" if same else f"Dear {name(client, client_id, 'client', client.first)} and {name(spouse, spouse_id, 'spouse', spouse.first)}:"
    body = [
        f"<p><b>Re: Engagement for the preparation of your {year} income tax returns</b></p><p>{dear}</p>",
        f"<p>Thank you for choosing {firm_name()}. This letter confirms the terms of our engagement and the services we will provide to "
        f"{name(client, client_id, 'client')} and {name(spouse, spouse_id, 'spouse')} for the tax year ended {s.date('December 31, 2026', 'period-end')}.</p>",
        "<p>We will prepare your federal and state income tax returns from the information you give us. We will not audit or otherwise verify that information, "
        "although we may ask you to clarify some of it. You are responsible for the completeness and accuracy of what you provide, and for keeping the records that support it.</p>",
    ]
    if copy == 3:
        body.append(
            f"<p>Our work includes Schedule C for {s.v('organisation', business.name, 'client business', s.link('org'), org_kind='employer-or-client', role='client-business')}, "
            f"the business {name(client, client_id, 'client', client.first)} operates as a sole proprietor. Please send us its year-end bank statements and a summary of its receipts and expenses.</p>"
        )
        rate, retainer = cents(rng, 150, 325), cents(rng, 500, 2500)
        body.append(
            f"<p>Our fees are based on the time required at our standard rate of {s.amount('$' + usd(rate), 'hourly-rate')} per hour. "
            f"We ask for a retainer of {s.amount('$' + usd(retainer), 'retainer')}, due by {s.date(due.strftime('%B %-d, %Y'), 'due')}, which will be applied to our final invoice.</p>"
        )
    else:
        fee = cents(rng, 650, 4200)
        body.append(
            f"<p>Our fee for these services will be {s.amount('$' + usd(fee), 'fixed-fee')}, payable when the returns are delivered. "
            f"Work outside this engagement, such as responding to a notice from a taxing authority, will be billed separately.</p>"
        )
    body.append(
        f"<p>{name(partner, partner_id, 'signatory')} will be the partner in charge of your returns. You may reach {'him' if partner.gender == 'm' else 'her'} at "
        f"{s.v('phone', W.us_phone(rng).form('dashed'), 'partner phone', s.link('phone'))} or {s.v('email', W.email(rng, person=partner, org=firm), 'partner email', s.link('email'))}.</p>"
        "<p>If this letter sets out your understanding of our engagement, please sign below and return a copy to us. We appreciate the opportunity to serve you.</p>"
    )
    title_text = rng.choice(("Partner", "Managing Partner", "Tax Partner", "Principal"))

    def closing(top: str) -> str:
        """The signatures, planted on the page being written (`s.page`)."""
        title = s.v("designation", title_text, "partner title", "designation:1", role="capacity")
        return f"""<p style="margin-top:{top}">Sincerely,</p><p style="margin-top:22pt">{name(partner, partner_id, 'signatory')}, CPA<br>{title}<br>{firm_name()}</p>
      <p style="margin-top:16pt"><b>Accepted and agreed:</b></p>
      <table><tr><td style="width:50%">______________________________<br>{name(client, client_id, 'client')}</td>
      <td>______________________________<br>{name(spouse, spouse_id, 'spouse')}</td></tr>
      <tr><td>Date: ______________</td><td>Date: ______________</td></tr></table>"""

    if copy != 3:
        return print_pages(doc, [page_html(letterhead + addressee + "".join(body) + closing("14pt"))], font, CSS)
    # Copy 3 runs onto a second page, and the forced break falls inside a name: its first words
    # end page 1 and its surname starts page 2 (one value in two parts, one link id).
    manager = W.us_person(rng, origin=next(tags), age=(26, 60))
    head_part = " ".join(part for part in (manager.first, manager.middle + ("." if len(manager.middle) == 1 else "")) if part)
    manager_id = s.link("person")
    page_one_end = (
        "<p>Your returns will be prepared by our staff and reviewed before they are delivered to you. The day-to-day contact for "
        f"your file will be our tax manager, {s.v('person', head_part, 'manager first names', manager_id, origin=manager.origin, role='split:page-end')}</p>"
    )
    s.page = 1
    page_two_start = (
        f"<p>{s.v('person', manager.last_suffix, 'manager surname', manager_id, origin=manager.origin, role='split:page-start')}, "
        "who will send you a list of the documents we need and confirm when each has arrived.</p>"
        "<p>We will keep copies of your returns and our working papers for seven years. Records you give us are yours, and we will return them "
        "when the engagement ends. Our engagement ends when the returns are filed, or earlier if either of us ends it in writing.</p>"
    )
    second = page_two_start + closing("8pt")
    return print_pages(doc, [page_html(letterhead + addressee + "".join(body) + page_one_end), page_html(second)], font, CSS)
