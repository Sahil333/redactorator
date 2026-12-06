"""Form 12BB (1962 rules): an employee's statement of claims for deduction of tax.

Both pages of `form-12BB-rules-1962.pdf` are kept. Items 1 to 3 are written after their
labels on the same line. In the table, amounts go in column (3) and names, addresses and
PANs in column (4), "Evidence/particulars". The 80C lines print "(a) ......" as a dotted
leader in column (2); the kind of saving is written on the leader with the print check off.
In the verification, the name and father's name go just above their leaders; Place, Date,
Designation and Full Name sit on their dotted leaders with the print check off.
"""

from __future__ import annotations

import datetime

import pymupdf

from .. import world as W
from ..common import Doc
from .base import Copy, day, money

BLANK = "form-12BB-rules-1962.pdf"
AMOUNT_X, AMOUNT_W = 347, 63  # column (3)
PART_X, PART_W = 416, 94  # column (4)
SAVINGS = ("Life insurance premium", "Public Provident Fund", "ELSS mutual fund", "Tuition fees", "Home loan principal", "Sukanya Samriddhi")


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form12bb", BLANK, None)
    rng = c.rng
    caps = c.caps
    employee = c.person()
    landlord = c.person()
    designation = c.c(W.designation(rng, "IN", kind="job"))

    # Items 1 to 3, after their labels.
    c.w(0, "person", c.name(employee), "employee-name", "person:1", 256, 131, 120, size=9, min_size=6.5, origin=employee.origin, role="employee")
    after = pymupdf.Rect(c.doc.plants[-1].rect).x1
    c.t(0, ",", after, 131, 4, size=9)
    room = 512 - after - 6
    home = c.address(room, 1, 8, 5.5, origin=employee.origin)
    c.lines(0, "address", c.c(home.one_line), "employee-address", "address:1", after + 6, 131, room, lines=1, size=8, min_size=5.5, role="full")
    c.w(0, "in-pan", W.pan_for(rng, employee).value, "employee-pan", "pan:1", 388, 147, 120, size=9)
    c.w(0, "date", W.tax_year(2025).form("fy_long" if caps else "fy"), "financial-year", "date:1", 172, 163.4, 120, size=9, role="tax-year")

    # 1. House rent allowance.
    rent = 12 * rng.randrange(9_000, 45_000, 500)
    c.w(0, "amount", money(rent), "rent-paid", "amount:1", AMOUNT_X, 262, AMOUNT_W, size=8, min_size=6, role="rent")
    c.t(0, "Rent receipts", PART_X, 262, PART_W, size=8)
    c.w(0, "person", c.name(landlord), "landlord-name", "person:2", PART_X, 281, PART_W, size=8, min_size=5.5, origin=landlord.origin, role="landlord")
    flat = c.address(PART_W, 2, 7, 5.5, length="short", state=home.fields()["state"])
    c.lines(0, "address", c.c(flat.one_line), "landlord-address", "address:2", PART_X, 298.8, PART_W, lines=2, pitch=7, size=7, min_size=5.5, role="full")
    c.w(0, "in-pan", W.pan_for(rng, landlord).value, "landlord-pan", "pan:2", PART_X, 331.5, PART_W, size=8)

    # 2. Leave travel (copy 01 only).
    if not caps:
        c.w(0, "amount", money(rng.randrange(8_000, 60_000, 100)), "ltc", "amount:2", AMOUNT_X, 396, AMOUNT_W, size=8, role="leave-travel")
        c.t(0, "Travel tickets", PART_X, 396, PART_W, size=8)

    # 3. Interest on a home loan; the lender is a bank.
    bank = W.bank(rng, "IN")
    c.w(0, "amount", money(rng.randrange(60_000, 200_000, 1)), "interest", "amount:3", AMOUNT_X, 435, AMOUNT_W, size=8, role="interest")
    c.w(0, "organisation", c.c(bank.name), "lender-name", "org:1", PART_X, 454, PART_W, size=8, min_size=5.5, org_kind="bank")
    branch = c.address(PART_W, 2, 7, 5.5, length="short", state=home.fields()["state"])
    c.lines(0, "address", c.c(branch.one_line), "lender-address", "address:3", PART_X, 472.6, PART_W, lines=2, pitch=7, size=7, min_size=5.5, role="full")
    c.w(0, "in-pan", W.pan_for(rng, bank).value, "lender-pan", "pan:3", PART_X, 525, PART_W, size=8)

    # 4. 80C savings, on the "(a) ......" leaders.
    lines = (639.8, 658.8, 677.8, 696.7)
    for number, kind in enumerate(rng.sample(SAVINGS, 2 if caps else 4)):
        base = lines[number]
        c.t(0, kind, 192, base - 3, 86, size=7, min_size=5.5, check=False)
        c.w(0, "amount", money(rng.randrange(5_000, 60_000, 100)), f"80c-{number + 1}", f"amount:{4 + number}", AMOUNT_X, base, AMOUNT_W, size=8, role="deduction-80c")

    # Page 2: 80D on the first "section ......" leader, then the verification.
    c.t(1, "80D", 198, 151, 40, size=8, check=False)
    c.w(1, "amount", money(rng.randrange(12_000, 50_000, 100)), "80d", "amount:9", AMOUNT_X, 154, AMOUNT_W, size=8, role="deduction-80d")
    signed = datetime.date(2026, 1, 1) + datetime.timedelta(days=rng.randint(0, 60))
    c.w(1, "person", c.name(employee, titled=False), "verification-name", "person:1", 95, 268.5, 150, size=6.5, min_size=5.5, origin=employee.origin, role="employee")
    c.w(1, "person", c.c(employee.father), "verification-father", "person:3", 250, 268.5, 160, size=6.5, min_size=5.5, origin=employee.origin, role="father")
    c.w(1, "address", c.c(home.fields()["town"]), "place", "address:1", 115, 302.5, 200, size=8.5, check=False, role="part:place")
    c.w(1, "date", day(signed, "in_dot" if caps else "in_slash"), "date-signed", "date:2", 112, 318.3, 200, size=8.5, check=False, role="signature")
    c.w(1, "designation", designation, "designation", "designation:1", 140, 334.3, 190, size=8.5, min_size=6, check=False, role="employee")
    c.w(1, "person", c.name(employee), "full-name", "person:1", 404, 334.3, 120, size=8.5, min_size=5.5, check=False, origin=employee.origin, role="employee")
    return c.save()
