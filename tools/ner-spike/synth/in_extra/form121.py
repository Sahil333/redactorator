"""Form 121 (2026 rules): declaration for receiving certain incomes without deduction of tax
(it replaces Forms 15G and 15H).

Pages 1 to 3 of `form-no-121.pdf` are kept; page 4 is notes only. Many value cells print
"(refer Note N)" in their middle and leave about 35 pt on either side, too little for a value.
In those rows (name, address, status, residential status, nature of income; in Part B the
payer's name and address and the declarant's name and address) the value is written in the
free right part of the label cell, after the printed label. Row 15 of Part B prints
"(as per column 10 of Part A)" across its value cell and has no free room; it stays empty.

In the declarations the name and PAN go in the free strip just above their leaders; the
place and date sit on their dotted leaders with the print check off.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc
from .base import Copy, day, money

BLANK = "form-no-121.pdf"
LABEL_END = 384  # the label cells of Part A end at 386.8
VALUE_X, VALUE_W = 390, 130
B_END, B_X, B_W = 326, 333, 178  # Part B: label cells end at 329.2; value cells 329.2-514.3


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form121", BLANK, [0, 1, 2])
    rng = c.rng
    caps = c.caps
    who = c.person(age=(61, 84)) if not caps else c.person(age=(30, 58))
    senior = who.age >= 60
    payer = W.bank(rng, "IN")
    officer = c.person()
    home = c.address(LABEL_END - 178, 2, 7, 5.5, length="long" if not caps else None, origin=who.origin)
    pan = W.pan_for(rng, who).value
    payer_pan, payer_tan = W.pan_for(rng, payer).value, W.tan(rng, name=payer.name).value
    year = W.tax_year(2026)
    income = float(rng.randrange(40_000, 240_000, 100))
    total = income + float(rng.randrange(20_000, 120_000, 100))
    signed = datetime.date(2026, 4, 1) + datetime.timedelta(days=rng.randint(0, 80))
    received = signed + datetime.timedelta(days=rng.randint(0, 6))
    nature = rng.choice(("Interest on deposits", "Interest on securities", "Dividend", "Rent"))

    # Part A. Rows of about 17 pt from 198.3.
    c.w(0, "person", c.name(who), "name", "person:1", 166, 209.6, LABEL_END - 166, size=8.5, min_size=6, origin=who.origin, role="declarant")
    c.lines(0, "address", c.c(home.one_line), "address", "address:1", 178, 221.2, LABEL_END - 178, lines=2, pitch=7, size=7, min_size=5.5, role="full")
    c.w(0, "in-pan", pan, "pan", "pan:1", VALUE_X, 243.4, VALUE_W, size=9)
    c.w(0, "status", c.c("Individual"), "status", "status:1", 170, 260.4, LABEL_END - 170, size=8.5, role="entity")
    c.w(0, "status", c.c("Resident"), "residential-status", "status:2", 214, 277.4, LABEL_END - 214, size=8.5, role="residential")
    c.w(0, "status", "Yes" if senior else "No", "senior", "status:3", 392, 294.4, 46, size=8.5, role="age-60-or-more")
    if not caps:
        c.w(0, "email", W.email(rng, person=who, country="IN").value, "email", "email:1", VALUE_X, 323.6, VALUE_W, size=8, min_size=6)
    c.t(0, "+91", 410, 356, 50, size=8.5)
    c.w(0, "phone", W.in_phone(rng).form("split"), "mobile", "phone:1", 474, 356, 47, size=8, min_size=6)
    c.w(0, "date", year.form("fy"), "tax-year", "date:1", VALUE_X, 377, VALUE_W, size=9, role="tax-year")
    c.w(0, "status", c.c(nature), "nature-of-income", "nature:1", 214, 410.8, LABEL_END - 214, size=8.5, role="nature-of-income")
    c.w(0, "amount", money(income), "estimated-income", "amount:1", VALUE_X, 427.7, VALUE_W, size=9, role="estimated-income")
    c.w(0, "amount", money(income), "aggregate-income", "amount:1", VALUE_X, 520.5, VALUE_W, size=9, role="aggregate-income")
    c.w(0, "amount", money(total), "estimated-total-income", "amount:2", VALUE_X, 562, VALUE_W, size=9, role="estimated-total-income")
    for number, base in enumerate((633.2, 650.2)):
        if caps and number:
            continue
        c.w(0, "date", W.tax_year(2024 - number).form("fy"), f"itr-year-{number + 1}", f"date:{2 + number}", 178, base, 54, size=8, role="tax-year")
        ack = "".join(str(rng.randint(0, 9)) for _ in range(15))
        c.w(0, "reference-number", ack, f"itr-ack-{number + 1}", f"ref:{1 + number}", 237, base, 94, size=7.5, min_size=6, role="itr-acknowledgement")
        c.w(0, "amount", money(rng.randrange(150_000, 450_000, 10)), f"itr-income-{number + 1}", f"amount:{3 + number}", 336, base, 48, size=7, min_size=5.5, role="return-income")
    c.w(0, "person", c.name(who, titled=False), "declaration-name", "person:1", 72, 698.6, 200, size=6.5, min_size=5, origin=who.origin, role="declarant")
    c.w(0, "in-pan", pan, "declaration-pan", "pan:1", 352, 698.6, 80, size=6.5)

    # Page 2: the end of the declaration, then Part B.
    c.w(1, "address", c.c(home.fields()["town"]), "place", "address:1", 86, 182, 140, size=9, min_size=6, check=False, role="part:place")
    c.w(1, "date", day(signed, "in_dash" if caps else "in_slash"), "date-signed", "date:4", 84, 222.8, 140, size=9, check=False, role="signature")
    c.w(1, "person", c.name(who), "signature-name", "person:1", 326, 223, 210, size=9, min_size=6, origin=who.origin, role="declarant")

    branch = c.address(B_END - 160, 2, 7, 5.5, length="short", state=home.fields()["state"])
    c.w(1, "organisation", c.c(payer.name), "payer-name", "org:1", 152, 362.5, B_END - 152, size=8.5, min_size=6, org_kind="bank")
    c.lines(1, "address", c.c(branch.one_line), "payer-address", "address:2", 160, 374.2, B_END - 160, lines=2, pitch=7, size=7, min_size=5.5, role="full")
    c.w(1, "in-tan", payer_tan, "payer-tan", "tan:1", B_X, 396.4, B_W, size=9)
    c.w(1, "in-pan", payer_pan, "payer-pan", "pan:2", B_X, 413.3, B_W, size=9)
    c.w(1, "email", W.email(rng, org=payer, country="IN").value, "payer-email", "email:2", B_X, 430.2, B_W, size=8.5, min_size=6)
    c.t(1, "+91", 360, 462, 50, size=8.5)
    c.w(1, "phone", W.in_phone(rng, landline=True).form("std_paren"), "payer-phone", "phone:2", 425, 462, 87, size=8.5, min_size=6)
    c.w(1, "date", year.form("fy"), "payer-tax-year", "date:1", B_X, 483.7, B_W, size=9, role="tax-year")
    c.w(1, "person", c.name(who, titled=False), "declarant-name", "person:1", 217, 517.6, B_END - 217, size=8.5, min_size=6, origin=who.origin, role="declarant")
    c.w(1, "in-pan", pan, "declarant-pan", "pan:1", B_X, 534.5, B_W, size=9)
    uin = f"{payer_tan[:4]}{rng.randint(1, 4)}{rng.randint(100000, 999999)}"
    c.w(1, "reference-number", uin, "unique-identification-number", "ref:3", B_X, 551.4, B_W, size=9, role="form121-uin")
    c.w(1, "date-of-birth", who.dob_in_slash, "date-of-birth", "dob:1", 455, 568.2, 57, size=8, min_size=6.5)
    if c.fits(c.c(home.one_line), B_END - 163, 2, 7, 5.5):  # a long address has no room here; the row stays empty
        c.lines(1, "address", c.c(home.one_line), "declarant-address", "address:1", 163, 580.6, B_END - 163, lines=2, pitch=7, size=7, min_size=5.5, role="full")
    c.w(1, "amount", money(total), "total-income", "amount:2", B_X, 703, B_W, size=9, role="estimated-total-income")
    c.w(1, "amount", money(income), "aggregate", "amount:1", B_X, 732, B_W, size=9, role="aggregate-income")
    c.w(1, "date", day(received), "date-received", "date:5", 455, 748.2, 57, size=8, min_size=6.5, role="received")

    # Page 3: the payer's declaration.
    c.w(2, "person", c.name(officer, titled=False), "authorised-person", "person:2", 160, 72.6, 160, size=6.5, min_size=5, origin=officer.origin, role="authorised-signatory")
    c.w(2, "in-pan", W.pan_for(rng, officer).value, "authorised-pan", "pan:3", 401, 72.6, 80, size=6.5)
    c.w(2, "address", c.c(branch.fields()["town"]), "payer-place", "address:2", 86, 150, 140, size=9, min_size=6, check=False, role="part:place")
    c.w(2, "date", day(received + datetime.timedelta(days=rng.randint(1, 20))), "payer-date", "date:6", 84, 190.8, 140, size=9, check=False, role="signature")
    c.w(2, "person", c.name(officer), "payer-signature-name", "person:2", 326, 191, 210, size=9, min_size=6, origin=officer.origin, role="authorised-signatory")
    return c.save()
