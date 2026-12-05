"""Made-up addresses, US and Indian, with the splits forms print them in."""

from __future__ import annotations

import dataclasses
import math
import random

from . import places as P

LETTERS = "ABCDEFGH"


def _fill(rng: random.Random, template: str) -> str:
    return template.format(
        n=rng.randint(1, 120), h=rng.randint(100, 2999), d=rng.randint(1, 9), f=rng.randint(1, 14),
        l=rng.choice(LETTERS[:4]), L=rng.choice(LETTERS), s=rng.randint(2, 78), r=rng.choice(("I", "II", "III", "2", "4")),
    )  # fmt: skip


# ---------------------------------------------------------------- United States


@dataclasses.dataclass(frozen=True)
class USAddress:
    street: str  # "4417 N Cedar Ridge Dr", "PO Box 1234", "RR 2 Box 145", "PSC 3012, Box 4471"
    unit: str  # "Apt 12B"; "" when there is none
    city: str
    state: str  # two letters
    zip: str  # "45402" or "45402-1187"
    kind: str  # street, po-box, rural-route, military

    @property
    def line1(self) -> str:
        return f"{self.street} {self.unit}".strip()

    @property
    def city_state_zip(self) -> str:
        return f"{self.city}, {self.state} {self.zip}"

    @property
    def one_line(self) -> str:
        return f"{self.line1}, {self.city_state_zip}"

    def lines(self, unit_own_line: bool = False) -> list[str]:
        if unit_own_line and self.unit:
            return [self.street, self.unit, self.city_state_zip]
        return [self.line1, self.city_state_zip]

    def parts(self) -> dict[str, str]:
        return {"street": self.street, "unit": self.unit, "city": self.city, "state": self.state, "zip": self.zip, "city-state-zip": self.city_state_zip}

    @property
    def words(self) -> int:
        return len(self.one_line.split())


def _zip(rng: random.Random, prefix: str) -> str:
    base = f"{prefix}{rng.randint(1, 99):02d}"
    return f"{base}-{rng.randint(1, 9999):04d}" if rng.random() < 0.3 else base


def us_street(rng: random.Random) -> str:
    name = rng.choice(P.US_STREET)
    if rng.random() < 0.15:
        name = _ordinal(rng.randint(1, 120))
    pre = rng.choice(("N ", "S ", "E ", "W ", "NE ", "NW ")) if rng.random() < 0.12 else ""
    post = rng.choice((" SW", " NE", " NW")) if rng.random() < 0.05 else ""
    return f"{rng.randint(1, 19999)} {pre}{name} {rng.choice(P.US_SUFFIX)}{post}"


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def us_address(rng: random.Random, kind: str | None = None, state: str | None = None) -> USAddress:
    """`kind`: street (most), po-box, rural-route, military. `state` narrows the city (not for military)."""
    kind = kind or rng.choices(("street", "po-box", "rural-route", "military"), (82, 8, 5, 5))[0]
    if kind == "military":
        city, st, prefix = rng.choice(P.US_MILITARY)
        street = rng.choice(("PSC {a}, Box {b}", "Unit {a} Box {b}", "CMR {a} Box {b}")).format(a=rng.randint(400, 9999), b=rng.randint(1, 9999))
        return USAddress(street, "", city, st, _zip(rng, prefix), kind)
    pool = P.US_TOWNS if kind == "rural-route" else P.US_CITIES + P.US_TOWNS
    if state:
        pool = tuple(c for c in P.US_CITIES + P.US_TOWNS if c[1] == state) or pool
    city, st, prefix = rng.choice(pool)
    unit = ""
    if kind == "street":
        street = us_street(rng)
        unit = _fill(rng, rng.choice(P.US_UNIT)) if rng.random() < 0.3 else ""
    elif kind == "po-box":
        street = f"{rng.choice(('PO Box', 'P.O. Box', 'PO BOX'))} {rng.randint(1, 99999)}"
    else:
        street = rng.choice(("RR {a} Box {b}", "Rural Route {a}, Box {b}", "RR {a}, Box {b}A")).format(a=rng.randint(1, 9), b=rng.randint(1, 499))
    return USAddress(street, unit, city, st, _zip(rng, prefix), kind)


# ------------------------------------------------------------------------ India

FIELDS = ("flat", "premises", "road", "area", "town", "state", "pin")


@dataclasses.dataclass(frozen=True)
class INAddress:
    flat: str
    premises: str
    road: str
    area: str
    town: str
    state: str
    pin: str  # six digits, no space
    pin_printed: str  # the PIN as one_line and lines print it: "411038", "411 038" or "411-038"
    district: str
    rural: bool
    chunks: tuple[str, ...]  # the parts one_line joins, in order
    country: str = "India"

    def fields(self) -> dict[str, str]:
        """The seven tax-form fields. Empty ones are not printed and not planted."""
        return {name: getattr(self, name) for name in FIELDS}

    @property
    def one_line(self) -> str:
        return ", ".join(self.chunks)

    def lines(self, n: int | None = None) -> list[str]:
        """3 to 5 lines (fewer if there are fewer parts), split at part boundaries; every line but the
        last ends with a comma, so `" ".join(lines)` is `one_line`."""
        n = n or min(5, max(3, math.ceil(len(self.chunks) / 2)))
        n = max(1, min(n, len(self.chunks)))
        size, extra = divmod(len(self.chunks), n)
        out, i = [], 0
        for k in range(n):
            j = i + size + (k < extra)
            out.append(", ".join(self.chunks[i:j]))
            i = j
        return [line + ("," if k < n - 1 else "") for k, line in enumerate(out)]

    @property
    def words(self) -> int:
        return len(self.one_line.split())


def _village(rng: random.Random, region: str) -> str:
    heads, tails = P.IN_VILLAGE[region]
    return rng.choice(heads) + rng.choice(tails)


def _in_once(rng: random.Random, city: tuple, rural: bool, length: str | None) -> INAddress:
    town, district, state, prefix, region = city
    p = {"short": 0.15, "long": 0.95}.get(length or "", 0.55)
    pin = f"{prefix}{rng.randint(1, 99):03d}"
    pin_printed = rng.choice((pin, pin, f"{pin[:3]} {pin[3:]}", f"{pin[:3]}-{pin[3:]}"))
    landmark = f"{rng.choice(P.IN_LANDMARK_AT)} {rng.choice(P.IN_LANDMARK)}" if rng.random() < p else ""
    if rural:
        flat = _fill(rng, rng.choice(("House No. {n}", "H.No. {n}", "Ward No. {d}", "Door No. {n}"))) if rng.random() < p else ""
        premises = f"{rng.choice(('Village', 'Vill.', 'At'))} {_village(rng, region)}"
        road = f"{rng.choice(('Post', 'PO', 'P.O.'))} {_village(rng, region)}" if rng.random() < p + 0.2 else ""
        word = {"tamil": "Taluk", "south": "Taluk", "telugu": "Mandal"}.get(region, rng.choice(("Tehsil", "Tahsil", "Block")))
        area = f"{word} {_village(rng, region)}" if rng.random() < p + 0.2 else ""
        if landmark:
            road = f"{landmark}, {road}"
        town_field, town_chunk = district, f"{rng.choice(('Dist.', 'District', 'Distt.'))} {district}"
    else:
        flat = _fill(rng, rng.choice(P.IN_UNIT["any"] + P.IN_UNIT[region] * 2))
        premises = f"{rng.choice(P.IN_BUILDING_A)} {rng.choice(P.IN_BUILDING_B)}" if rng.random() < p else ""
        road = rng.choice(P.IN_ROAD["any"] + P.IN_ROAD[region]) if rng.random() < p else ""
        if rng.random() < 0.15:
            area = _fill(rng, rng.choice(P.IN_AREA_EXTRA))
        else:
            area = f"{rng.choice(P.IN_AREA_A)} {rng.choice(P.IN_AREA_B['any'] + P.IN_AREA_B[region])}"
        if landmark:
            road = f"{landmark}, {road}" if road else landmark
        town_field, town_chunk = town, town
    show_state = length == "long" or rng.random() < (0.3 if length == "short" else 0.7)
    if rng.random() < 0.5:
        tail = [f"{town_chunk}{rng.choice((' - ', ' ', '-'))}{pin_printed}"] + ([state] if show_state else [])
    else:
        tail = [town_chunk, f"{state} - {pin_printed}" if show_state else pin_printed]
    chunks = tuple(c for c in (flat, premises, road, area) if c) + tuple(tail)
    return INAddress(flat, premises, road, area, town_field, state, pin, pin_printed, district, rural, chunks)


def in_address(rng: random.Random, length: str | None = None, rural: bool | None = None, origin: str | None = None, state: str | None = None) -> INAddress:
    """`length`: None (mixed), "short" (at most 8 words) or "long" (more than 12). `origin` picks a city of
    the group's region; `state` a city of that state. `rural` defaults to about one in five."""
    pool = P.IN_CITIES
    if state:
        pool = tuple(c for c in pool if c[2] == state) or pool
    elif origin in P.ORIGIN_REGIONS:
        regions = P.ORIGIN_REGIONS[origin]
        pool = tuple(c for c in pool if c[4] in regions)
    city = rng.choice(pool)
    rural = rng.random() < 0.2 if rural is None else rural
    for _ in range(200):
        a = _in_once(rng, city, rural, length)
        if length is None or (length == "short" and a.words <= 8) or (length == "long" and a.words > 12):
            return a
    raise RuntimeError(f"no {length} address for {city[0]} (rural={rural})")
