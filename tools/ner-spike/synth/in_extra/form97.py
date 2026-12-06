"""Form 97 (2026 rules): declaration by a person who has no PAN (the old Form 60).

Pages 1 and 2 of `form-no-97.pdf` are kept; pages 3 to 5 are notes and code tables only.
Most value cells print "(Refer Note N)" at their left; the value goes in the free part of the
cell to the right of the note. A residence address there has two lines in a 12 pt row, so its
type is small. The "Name" and "Designation" under the signature are right-aligned labels at
the page margin with no room after them; they stay empty (the name is in the verification).
"""

from __future__ import annotations

import datetime

from .. import world as W
from ..common import Doc
from .base import Copy, day

BLANK = "form-no-97.pdf"


def make(doc_id: str, seed: int) -> Doc:
    c = Copy(doc_id, seed, "form97", BLANK, [0, 1])
    rng = c.rng
    caps = c.caps
    who = c.person()
    when = datetime.date(2026, 11, 30) - datetime.timedelta(days=rng.randint(5, 200))
    signed = when - datetime.timedelta(days=rng.randint(0, 2))

    # Part A and Part B.
    code = rng.choice(("01", "02", "03", "06"))
    c.w(0, "status", code, "nature-of-transaction", "code:1", 425, 173.8, 100, size=9, role="transaction-code")
    home = c.address(126, 2, 6.5, 5, origin=who.origin)
    f = home.fields()
    c.w(0, "address", c.c(f["town"]), "place", "address:1", 140, 388.8, 150, size=9, role="part:place")
    c.w(0, "date", day(signed, "in_slash" if caps else "in_dash"), "date-signed", "date:1", 140, 411.8, 150, size=9, role="signature")

    # Part C: identity and address.
    x, room = 401, 128
    c.w(0, "person", c.name(who, titled=False) if caps else who.expanded, "name", "person:1", x, 484.6, room, size=8, min_size=5.5, origin=who.origin, role="declarant")
    c.w(0, "date-of-birth", who.dob_in_slash, "date-of-birth", "dob:1", 451, 496.6, 78, size=8)
    c.w(0, "person", c.c(who.father), "father", "person:2", x, 508.6, room, size=8, min_size=5.5, origin=who.origin, role="father")
    c.w(0, "in-aadhaar", W.aadhaar(rng).form("spaced" if caps else "plain"), "aadhaar", "aadhaar:1", 336, 556.6, 190, size=8.5)
    c.lines(0, "address", c.c(home.one_line), "residence-address", "address:1", x, 564.7, room, lines=2, pitch=5.6, size=6.5, min_size=5, role="full")
    if not caps:
        work = c.address(room, 2, 6.5, 5, state=f["state"])
        c.lines(0, "address", c.c(work.one_line), "office-address", "address:2", x, 576.7, room, lines=2, pitch=5.6, size=6.5, min_size=5, role="full")
        c.w(0, "email", W.email(rng, person=who, country="IN").value, "email", "email:1", 336, 710.6, 190, size=8.5)
    c.t(0, "+91", 400, 640, 42, size=8.5)
    c.w(0, "phone", W.in_phone(rng).form("split"), "mobile", "phone:1", 449, 652, 80, size=8.5)
    if not caps:
        c.w(0, "phone", W.in_phone(rng, landline=True).form("std_dash"), "telephone", "phone:2", 449, 688, 80, size=8.5)

    # Part D: the transaction.
    amount = float(rng.randrange(60_000, 2_500_000, 500))
    cash = float(min(amount, rng.randrange(10_000, 190_000, 500)))
    c.w(1, "date", day(when), "date-of-transaction", "date:2", 411, 104.2, 118, size=8.5, role="transaction")
    c.w(1, "amount", W.money(round(amount * 100), "IN").form("plain"), "total-amount", "amount:1", 421, 116.2, 108, size=8.5, role="transaction")
    c.w(1, "amount", W.money(round(cash * 100), "IN").form("plain"), "cash-amount", "amount:2", 421, 128.2, 108, size=8.5, role="cash")
    c.w(1, "status", rng.choice(("01", "02", "03")), "mode-of-transaction", "code:2", 421, 151.7, 108, size=8.5, role="mode-code")

    # Part E: documents (two code boxes, then number, authority and its address under each).
    boxes = [355.0, 366.85]
    docs = [("09", "government-id", None, 276.4), ("16", "reference-number", "electricity-consumer-number", 325.4)]
    if not caps:
        docs.append(("09", "government-id", None, 374.4))
    for number, (doc_code, id_type, id_role, top) in enumerate(docs):
        link = number + 1
        c.boxes(1, "status", doc_code, f"document-code-{link}", f"doc:{link}", boxes, top, size=8.5, role="document-code")
        if id_type == "government-id":
            ident = f"{rng.choice(('CC', 'DC', 'DOM'))}/{rng.randint(10, 99)}/{when.year - rng.randint(1, 6)}/{rng.randint(10000, 99999)}"
            authority = "Office of the Tahsildar"
        else:
            ident = "".join(str(rng.randint(0, 9)) for _ in range(12))
            authority = f"{f['state']} Power Co. Ltd."
        tags = {"role": id_role} if id_role else {}
        c.w(1, id_type, ident, f"document-number-{link}", f"docno:{link}", 351, top + 12, 178, size=8, **tags)
        c.w(1, "organisation", c.c(authority), f"authority-{link}", f"org:{link}", 412, top + 24, 117, size=7, min_size=5, org_kind="public-body")
        office = c.address(117, 2, 5.5, 5, length="short", state=f["state"])
        c.lines(1, "address", c.c(office.one_line), f"authority-address-{link}", f"address:{2 + link}", 412, top + 31.2, 117, lines=2, pitch=5.4, size=5.5, min_size=5, role="full")

    # Part F: verification; the blanks are ruled lines.
    c.w(1, "person", c.name(who, titled=False), "verification-name", "person:1", 117, 482.6, 84, size=8, min_size=5, origin=who.origin, role="declarant")
    c.w(1, "person", c.c(who.father), "verification-father", "person:2", 338, 482.6, 75, size=8, min_size=5, origin=who.origin, role="father")
    c.w(1, "date", day(signed, "in_mon"), "verification-date", "date:3", 134, 573.5, 150, size=9, role="signature")
    c.w(1, "address", c.c(f["town"]), "verification-place", "address:1", 137, 596.5, 150, size=9, role="part:place")
    return c.save()
