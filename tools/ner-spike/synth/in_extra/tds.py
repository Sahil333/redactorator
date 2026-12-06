"""The made-up facts of one TDS certificate on a payment other than salary (Forms 16A and 131)."""

from __future__ import annotations

import dataclasses
import datetime

from .. import world as W
from .base import Copy

QUARTERS = {1: ((4, 1), (6, 30)), 2: ((7, 1), (9, 30)), 3: ((10, 1), (12, 31)), 4: ((1, 1), (3, 31))}
NATURES = (("194J", 10.0), ("194C", 2.0), ("194I", 10.0), ("194H", 2.0))


@dataclasses.dataclass
class Tds:
    quarter: int
    start: datetime.date
    end: datetime.date
    paid_on: datetime.date
    deposited_on: datetime.date
    updated_on: datetime.date
    signed_on: datetime.date
    section: str
    rate: float
    amount: float
    tax: float
    certificate: str
    receipt: str
    bsr: str
    challan: str
    reference: str


def facts(c: Copy, tax_year: int) -> Tds:
    """`tax_year` 2025 is the year from 1 April 2025 to 31 March 2026."""
    rng = c.rng
    quarter = rng.randint(1, 4)
    (m0, d0), (m1, d1) = QUARTERS[quarter]
    year = tax_year + (1 if quarter == 4 else 0)
    start, end = datetime.date(year, m0, d0), datetime.date(year, m1, d1)
    paid_on = start + datetime.timedelta(days=rng.randint(0, (end - start).days))
    deposited_on = (paid_on.replace(day=1) + datetime.timedelta(days=32)).replace(day=7)
    updated_on = end + datetime.timedelta(days=rng.randint(40, 75))
    signed_on = updated_on + datetime.timedelta(days=rng.randint(1, 12))
    section, rate = rng.choice(NATURES)
    amount = float(rng.randrange(25_000, 450_000, 50))
    tax = round(amount * rate / 100)
    receipt = "".join(rng.choice("ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(8))
    reference = f"{rng.choice('ABCDEFGHJK')}{rng.randint(1000, 99999)}"
    return Tds(
        quarter, start, end, paid_on, deposited_on, updated_on, signed_on, section, rate, amount, float(tax),
        W.ref(rng, "certificate-number").value, receipt, W.ref(rng, "bsr-code").value, W.ref(rng, "challan-serial").value, reference,
    )  # fmt: skip
