"""Identifiers that pass the pattern packs' checks (`checks.py`), in the print
formats forms use. Each returns a `Value`."""

from __future__ import annotations

import dataclasses
import random
import re
import string

from . import checks as C
from .orgs import Org
from .people import Person

UPPER = string.ascii_uppercase


@dataclasses.dataclass(frozen=True)
class Value:
    type: str  # the plant type: a ground-truth schema type or a side kind
    forms: dict[str, str]  # print style -> printed string
    default: str  # the style `value` gives
    role: str = ""  # a suggested role (side kinds)
    parts: tuple["Value", ...] = ()  # a period's start and end

    @property
    def value(self) -> str:
        return self.forms[self.default]

    def form(self, style: str) -> str:
        return self.forms[style]

    @property
    def start(self) -> "Value":
        return self.parts[0]

    @property
    def end(self) -> "Value":
        return self.parts[1]

    def __str__(self) -> str:
        return self.value


Ident = Value


def _digits(rng: random.Random, n: int, first: str = "0123456789") -> str:
    return rng.choice(first) + "".join(rng.choice(string.digits) for _ in range(n - 1))


def _until(rng: random.Random, make, ok) -> str:
    for _ in range(1000):
        value = make()
        if ok(value):
            return value
    raise RuntimeError("no value passed its checks in 1000 tries")


def _v(type: str, default: str, **forms: str) -> Value:
    return Value(type, forms, default)


# ---------------------------------------------------------------- United States


def _nine(rng: random.Random, area, group) -> str:
    """Nine digits that do not pass the ABA check, so the routing rule does not take them unlabelled.
    (Most nine-digit numbers begin with an EIN prefix; that cannot be avoided for an SSN.)"""
    return _until(rng, lambda: f"{area()}{group()}{rng.randint(1, 9999):04d}", lambda v: not C.aba(v))


def ssn(rng: random.Random) -> Value:
    d = _nine(rng, lambda: f"{rng.choice([a for a in range(1, 900) if a != 666]):03d}", lambda: f"{rng.randint(1, 99):02d}")
    return _v("us-ssn", "dashed", dashed=f"{d[:3]}-{d[3:5]}-{d[5:]}", plain=d, spaced=f"{d[:3]} {d[3:5]} {d[5:]}")


ITIN_GROUPS = [g for g in range(50, 100) if g <= 65 or 70 <= g <= 88 or g in (90, 91, 92) or g >= 94]


def itin(rng: random.Random) -> Value:
    d = _nine(rng, lambda: f"9{rng.randint(0, 99):02d}", lambda: f"{rng.choice(ITIN_GROUPS):02d}")
    return _v("us-itin", "dashed", dashed=f"{d[:3]}-{d[3:5]}-{d[5:]}", plain=d)


def ein(rng: random.Random) -> Value:
    d = _until(rng, lambda: rng.choice(C.EIN_PREFIXES) + _digits(rng, 7), lambda v: not C.aba(v))
    return _v("us-ein", "dashed", dashed=f"{d[:2]}-{d[2:]}", plain=d)


def ptin(rng: random.Random) -> Value:
    return _v("us-ptin", "plain", plain=f"P{_digits(rng, 8)}")


def routing(rng: random.Random) -> Value:
    head = rng.choice([f"{n:02d}" for n in list(range(1, 13)) + list(range(21, 33))]) + _digits(rng, 6)
    s = sum(int(d) * w for d, w in zip(head, (3, 7, 1, 3, 7, 1, 3, 7)))
    return _v("us-routing-number", "plain", plain=head + str((10 - s % 10) % 10))


def us_account(rng: random.Random) -> Value:
    n = rng.choice((8, 10, 10, 11, 12, 12))  # never 9: a bare nine-digit number with an IRS prefix reads as an EIN
    return _v("us-bank-account", "plain", plain=_until(rng, lambda: _digits(rng, n, "123456789"), lambda v: not C.collides(v)))


def us_phone(rng: random.Random) -> Value:
    area = _until(rng, lambda: _digits(rng, 3, "23456789"), lambda a: a[1:] != "11" and a != "555")
    if rng.random() < 0.6:
        ex, line = "555", f"01{rng.randint(0, 99):02d}"  # the fictional range
    else:
        ex, line = _until(rng, lambda: _digits(rng, 3, "23456789"), lambda e: e[1:] != "11"), _digits(rng, 4)
    return _v("phone", "paren", paren=f"({area}) {ex}-{line}", dashed=f"{area}-{ex}-{line}", dotted=f"{area}.{ex}.{line}", intl=f"+1 {area} {ex} {line}", plain=f"{area}{ex}{line}")


# ------------------------------------------------------------------------ India

PAN_HOLDERS = "PCHFATBLJG"
PAN_FOR_KIND = {"company": "C", "corporation": "C", "llc": "C", "bank": "C", "huf": "H", "proprietorship": "P", "tax": "G", "cit-tds": "G", "gst": "G", "agency": "G", "municipal": "L"}


def _initial_letter(name: str) -> str:
    name = re.sub(r"^(M/s|The)\s+", "", name.strip(), flags=re.I)
    return next((c.upper() for c in name if c.isalpha()), None) or "X"


def pan(rng: random.Random, holder: str = "P", name: str | None = None) -> Value:
    """`holder` is the fourth letter; `name` gives the fifth (a person's surname, an entity's name)."""
    if holder not in PAN_HOLDERS:
        raise ValueError(holder)
    fifth = _initial_letter(name) if name else rng.choice(UPPER)
    value = "".join(rng.choice(UPPER) for _ in range(3)) + holder + fifth + f"{rng.randint(1, 9999):04d}" + rng.choice(UPPER)
    return _v("in-pan", "plain", plain=value)


def pan_for(rng: random.Random, who: Person | Org) -> Value:
    if isinstance(who, Person):
        return pan(rng, "P", who.last)
    if who.kind == "proprietorship" and who.named_after:
        return pan(rng, "P", who.named_after[0].last)
    return pan(rng, PAN_FOR_KIND.get(who.kind, "F"), who.name)


TAN_CITIES = ("MUM", "DEL", "CHE", "BLR", "HYD", "PNE", "CAL", "AHM", "LKN", "JPR", "BPL", "PTN", "CMB", "NGP")


def tan(rng: random.Random, name: str | None = None, city: str | None = None) -> Value:
    city = city or rng.choice(TAN_CITIES)
    fourth = _initial_letter(name) if name else rng.choice(UPPER)
    return _v("in-tan", "plain", plain=f"{city}{fourth}{_digits(rng, 5)}{rng.choice(UPPER)}")


GST_STATE_CODES = {
    "Jammu and Kashmir": "01", "Himachal Pradesh": "02", "Punjab": "03", "Chandigarh": "04", "Uttarakhand": "05", "Haryana": "06",
    "Delhi": "07", "Rajasthan": "08", "Uttar Pradesh": "09", "Bihar": "10", "Assam": "18", "West Bengal": "19", "Jharkhand": "20",
    "Odisha": "21", "Chhattisgarh": "22", "Madhya Pradesh": "23", "Gujarat": "24", "Maharashtra": "27", "Karnataka": "29", "Goa": "30",
    "Kerala": "32", "Tamil Nadu": "33", "Puducherry": "34", "Telangana": "36", "Andhra Pradesh": "37",
}  # fmt: skip


def gstin(rng: random.Random, pan_value: Value | str, state: str, entity: str = "1") -> Value:
    body = f"{GST_STATE_CODES[state]}{pan_value}{entity}Z"
    check = next(c for c in C.B36 if C.gstin(body + c))
    return _v("in-gstin", "plain", plain=body + check)


def aadhaar(rng: random.Random) -> Value:
    d = _until(rng, lambda: (lambda h: h + C.verhoeff_digit(h))(_digits(rng, 11, "23456789")), C.aadhaar)
    return _v("in-aadhaar", "spaced", spaced=f"{d[:4]} {d[4:8]} {d[8:]}", plain=d, dashed=f"{d[:4]}-{d[4:8]}-{d[8:]}")


def ifsc(rng: random.Random, bank: Org) -> Value:
    branch = _digits(rng, 6) if rng.random() < 0.9 else "".join(rng.choice(UPPER + string.digits) for _ in range(6))
    return _v("in-ifsc", "plain", plain=f"{bank.code}0{branch}")


def in_account(rng: random.Random, bank: Org | None = None) -> Value:
    n = bank.account_digits if bank and bank.account_digits else rng.choice((10, 11, 12, 14, 15, 16))
    return _v("in-bank-account", "plain", plain=_until(rng, lambda: _digits(rng, n, "123456789"), lambda v: not C.collides(v)))


def _slug(text: str) -> str:
    return "".join(c for c in text.lower() if c.isalnum())


def upi(rng: random.Random, person: Person | None = None) -> Value:
    if person and rng.random() < 0.8:
        local = rng.choice((f"{_slug(person.first)}.{_slug(person.last)}", f"{_slug(person.first)}{rng.randint(1, 99)}", f"{_slug(person.first)[:1]}{_slug(person.last)}"))
    else:
        local = _digits(rng, 10, "6789")
    return _v("in-upi-id", "plain", plain=f"{local}@{rng.choice(C.UPI_HANDLES)}")


def uan(rng: random.Random) -> Value:
    d = "10" + _digits(rng, 10)  # begins with 1, so never an Aadhaar
    return _v("in-uan", "plain", plain=d, spaced=f"{d[:4]} {d[4:8]} {d[8:]}")


STD_CODES = ("022", "011", "044", "080", "033", "040", "020", "079", "0522", "0484", "0141", "0712", "0674", "0361")


def in_phone(rng: random.Random, landline: bool = False) -> Value:
    if landline:
        std = rng.choice(STD_CODES)
        num = _digits(rng, 11 - len(std), "23456")
        half = len(num) // 2
        return _v("phone", "std_paren", std_paren=f"({std}) {num[:half]} {num[half:]}", std_dash=f"{std}-{num}")
    m = _digits(rng, 10, "6789")
    return _v("phone", "split", plain=m, split=f"{m[:5]} {m[5:]}", intl=f"+91 {m[:5]} {m[5:]}", intl_dash=f"+91-{m}")


# ----------------------------------------------------------------------- shared

FREE_MAIL = {"US": ("gmail.com", "yahoo.com", "outlook.com", "icloud.com", "aol.com", "hotmail.com"), "IN": ("gmail.com", "yahoo.co.in", "rediffmail.com", "outlook.com", "gmail.com")}


def email(rng: random.Random, person: Person | None = None, org: Org | None = None, country: str = "US") -> Value:
    if person:
        f, l = _slug(person.first) or "x", _slug(person.last) or "y"
        local = rng.choice((f"{f}.{l}", f"{f[0]}{l}", f"{f}{l}", f"{f}_{l}", f"{f}.{l}{rng.randint(1, 99)}", f"{f}{rng.randint(70, 99)}"))
    else:
        local = rng.choice(("info", "accounts", "office", "admin", "billing", "contact", "hr", "payroll"))
    domain = org.domain if org and org.domain else rng.choice(FREE_MAIL.get(country, FREE_MAIL["US"]))
    return _v("email", "plain", plain=f"{local}@{domain}")
