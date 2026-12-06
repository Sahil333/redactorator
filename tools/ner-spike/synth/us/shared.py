"""What the US generators share: origin tags spread over the copies, link ids,
and money and date strings."""

from __future__ import annotations

import datetime
import random
from collections import Counter
from collections.abc import Iterator

from .. import world as W

# Each kind starts the cycle of origin groups at its own place, so the groups
# fall evenly over all US documents and not only over one kind's copies.
KIND_OFFSET = {
    "w2": 0, "w9": 1, "f1040": 2, "f1099nec": 3, "f1095a": 4, "k1-1065": 5,
    "us-bank-statement": 6, "us-payroll-register": 7, "us-intake-sheet": 3, "us-engagement-letter": 5,
}  # fmt: skip


def origins(kind: str, copy: int, per_copy: int) -> Iterator[str]:
    """The origin tags of one copy's people: the groups in turn, `per_copy` steps on per copy."""
    return W.origin_cycle(random.Random(0), W.US_ORIGINS, start=KIND_OFFSET[kind] + (copy - 1) * per_copy)


class Links:
    def __init__(self):
        self._count: Counter[str] = Counter()

    def __call__(self, prefix: str) -> str:
        self._count[prefix] += 1
        return f"{prefix}:{self._count[prefix]}"


def usd(cents: int) -> str:
    """1,234.56"""
    return f"{cents / 100:,.2f}"


def cents(rng: random.Random, low: float, high: float) -> int:
    return rng.randint(int(low * 100), int(high * 100))


def us_date(day: datetime.date) -> str:
    return day.strftime("%m/%d/%Y")


def children(rng: random.Random, parent, count: int, age: tuple[int, int]) -> list:
    """Children of the parent with different first names."""
    out: list = []
    while len(out) < count:
        child = W.child_of(rng, parent, age=age)
        if all(child.first != other.first for other in out) and child.first != parent.first:
            out.append(child)
    return out
