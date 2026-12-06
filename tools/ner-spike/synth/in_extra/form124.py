"""Form 124 (2026 rules): an employee's statement of claims (the old Form 12BB).

Both pages of `form-no-124.pdf` are kept (page 2 holds the declaration above the notes).
In Part A the value cells of Name and Address print "(refer Note N)" across their middle;
the value goes in the free part of the cell to the right of the note, in small type over two
to four lines: the cell is 42 pt wide there. In Part B, values go in the "Particulars" column. The section lines "A. ......" are
dotted leaders; the kind of saving is written on them with the print check off. In the
declaration, the name and PAN go in the free strip above their leaders; the name at the foot
sits on its leader with the print check off.
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc
from .base import Copy, day, money

BLANK = "form-no-124.pdf"
RIGHT_X, RIGHT_W = 438, 42  # Part A, right of the note (the cell ends at 481.9)
VALUE_X, VALUE_W = 328, 151  # Part A, a value cell with no note
PART_X, PART_W = 409, 88  # Part B, "Particulars"
SAVINGS = ("Life insurance premium", "Public Provident Fund", "ELSS mutual fund", "Tuition fees", "Sukanya Samriddhi")


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form124", BLANK, None)
    rng = c.rng
    caps = c.caps
    employee = c.person()
    landlord = c.person()

    # Part A. Name row 136.7-153.5, address 153.5-170.4.
    c.lines(0, "person", c.name(employee), "employee-name", "person:1", RIGHT_X, 141.8, RIGHT_W, lines=3, pitch=5, size=5.5, min_size=4.5, origin=employee.origin, role="employee")
    home = c.address(RIGHT_W, 4, 4.5, 4, length="short", origin=employee.origin)
    c.lines(0, "address", c.c(home.one_line), "employee-address", "address:1", RIGHT_X, 157.4, RIGHT_W, lines=4, pitch=4.1, size=4.5, min_size=4, role="full")
    pan = W.pan_for(rng, employee).value
    c.w(0, "in-pan", pan, "employee-pan", "pan:1", VALUE_X, 182, VALUE_W, size=9)
    c.w(0, "email", W.email(rng, person=employee, country="IN").value, "employee-email", "email:1", VALUE_X, 199, VALUE_W, size=9)
    c.t(0, "+91", VALUE_X + 10, 230, 60, size=9)
    c.w(0, "phone", W.in_phone(rng).form("split"), "employee-mobile", "phone:1", 414, 230, 66, size=9)
    c.w(0, "date", W.tax_year(2026).form("fy"), "tax-year", "date:1", VALUE_X, 252.5, VALUE_W, size=9, role="tax-year")

    # Part B. 1. House rent: rows of 16.9 pt from 350.0.
    rent = 12 * rng.randrange(9_000, 45_000, 500)
    c.w(0, "person", c.name(landlord), "landlord-name", "person:2", PART_X, 361.5, PART_W, size=7.5, min_size=5, origin=landlord.origin, role="landlord")
    flat = c.address(PART_W, 2, 6.5, 5, length="short", state=home.fields()["state"])
    c.lines(0, "address", c.c(flat.one_line), "landlord-address", "address:2", PART_X, 373.5, PART_W, lines=2, pitch=6.6, size=6.5, min_size=5, role="full")
    c.w(0, "in-pan", W.pan_for(rng, landlord).value, "landlord-pan", "pan:2", PART_X, 395.3, PART_W, size=8)
    if not caps:
        c.w(0, "in-aadhaar", W.aadhaar(rng).form("spaced"), "landlord-aadhaar", "aadhaar:1", PART_X, 412.2, PART_W, size=7.5)
        c.w(0, "relationship", W.relationship(rng, "Father"), "relationship", "relationship:1", PART_X, 429.1, PART_W, size=8)
    c.w(0, "amount", money(rent), "rent-paid", "amount:1", PART_X, 446, PART_W, size=8, role="rent")

    # 2. Leave travel; 3. a home loan from a bank.
    c.w(0, "amount", money(rng.randrange(8_000, 60_000, 100)), "ltc", "amount:2", PART_X, 479.9, PART_W, size=8, role="leave-travel")
    bank = W.bank(rng, "IN")
    c.w(0, "organisation", c.c(bank.name), "lender-name", "org:1", PART_X, 513.8, PART_W, size=7.5, min_size=5, org_kind="bank")
    branch = c.address(PART_W, 2, 6.5, 5, length="short", state=home.fields()["state"])
    c.lines(0, "address", c.c(branch.one_line), "lender-address", "address:3", PART_X, 524.8, PART_W, lines=2, pitch=6.6, size=6.5, min_size=5, role="full")
    c.w(0, "in-pan", W.pan_for(rng, bank).value, "lender-pan", "pan:3", PART_X, 564.4, PART_W, size=8)
    c.w(0, "amount", money(rng.randrange(60_000, 200_000, 1)), "interest", "amount:3", PART_X, 615.2, PART_W, size=8, role="interest")

    # 4. Section 123 savings on the "A. ......" leaders.
    for number, kind in enumerate(rng.sample(SAVINGS, 2 if caps else 3)):
        base = (693.5, 707.1, 720.5)[number]
        c.t(0, kind, 212, base - 2, 78, size=7, min_size=5, check=False)
        c.w(0, "amount", money(rng.randrange(5_000, 60_000, 100)), f"section-123-{number + 1}", f"amount:{4 + number}", PART_X, base, PART_W, size=8, role="deduction-section-123")

    # Page 2: the declaration.
    signed = datetime.date(2027, 1, 1) + datetime.timedelta(days=rng.randint(0, 60))
    c.w(1, "person", c.name(employee, titled=False), "declaration-name", "person:1", 72, 176.4, 180, size=6.5, min_size=5, origin=employee.origin, role="employee")
    c.w(1, "in-pan", pan, "declaration-pan", "pan:1", 318, 176.4, 70, size=6.5)
    c.w(1, "address", c.c(home.fields()["town"]), "place", "address:1", 92, 237, 160, size=9, role="part:place")
    c.w(1, "date", day(signed, "in_slash" if caps else "in_long"), "date-signed", "date:2", 90, 255.5, 160, size=9, role="signature")
    c.w(1, "person", c.name(employee), "foot-name", "person:1", 307, 254, 220, size=9, min_size=6, check=False, origin=employee.origin, role="employee")
    return c.save()
