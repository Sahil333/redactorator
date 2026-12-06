"""The made-up facts of one tax audit (Forms 3CA and 26)."""

from __future__ import annotations

import dataclasses
import datetime

from .. import world as W
from .base import Copy


@dataclasses.dataclass
class Audit:
    assessee: W.Org
    assessee_pan: str
    auditor: W.Person
    firm: W.Org
    firm_address: W.INAddress
    membership: str
    frn: str
    udin: str
    start: datetime.date
    end: datetime.date
    statutory_report: datetime.date
    signed: datetime.date


def facts(c: Copy, first_year: int, firm_room: float, firm_lines: int, firm_size: float) -> Audit:
    rng = c.rng
    assessee = W.in_business(rng)
    auditor = c.person()
    firm = W.in_ca_firm(rng)
    start, end = datetime.date(first_year, 4, 1), datetime.date(first_year + 1, 3, 31)
    statutory = end + datetime.timedelta(days=rng.randint(60, 150))
    return Audit(
        assessee, W.pan_for(rng, assessee).value, auditor, firm, c.address(firm_room, firm_lines, firm_size, 5.5, origin=auditor.origin),
        W.ref(rng, "membership-number").value, W.ref(rng, "firm-registration-number").value, W.ref(rng, "udin").value,
        start, end, statutory, statutory + datetime.timedelta(days=rng.randint(3, 40)),
    )  # fmt: skip
