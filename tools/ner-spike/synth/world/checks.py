"""The pattern packs' checks, ported from `engine/detect/packs/src/*.yaml` and
`engine/detect/validators/` so every generated value would be accepted.

`check(type, printed)` is true when the printed value fully matches one of the
type's rule patterns and passes that rule's validator, and, where a rule has a
list, its list group is on the list. It judges the value alone: labels,
companions and `notNextTo` depend on the page around it (see README.md).

What is not ported exactly: Python's `re` has no variable-width lookbehind,
so the phone rules' "not after + or a digit" guards are left out (they judge
the neighbours, not the value). The lists are cut to the entries used here
(bank codes, UPI handles, top-level domains); `selftest` confirms each is on
the repo's list file.
"""

from __future__ import annotations

import re

SEP = r"[^\S\n\r  ]|[-.‐-―−]"


def _rx(pattern: str) -> re.Pattern:
    return re.compile(pattern.replace("{sep?}", f"(?:{SEP})?").replace("{sep}", f"(?:{SEP})"))


def _alnum(value: str) -> str:
    return re.sub(r"[^0-9A-Za-z]", "", value)


def luhn(digits: str) -> bool:
    total = 0
    for place, ch in enumerate(reversed(digits)):
        v = int(ch) * (2 if place % 2 else 1)
        total += v - 9 if v > 9 else v
    return digits != "" and total % 10 == 0


_MUL = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]  # fmt: skip
_PERM = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]  # fmt: skip


def verhoeff(digits: str) -> bool:
    c = 0
    for place, ch in enumerate(reversed(digits)):
        c = _MUL[c][_PERM[place % 8][int(ch)]]
    return digits.isdigit() and c == 0


def verhoeff_digit(digits: str) -> str:
    return next(d for d in "0123456789" if verhoeff(digits + d))


def aba(v: str) -> bool:
    return bool(re.fullmatch(r"\d{9}", v)) and sum(int(d) * w for d, w in zip(v, (3, 7, 1) * 3)) % 10 == 0


def aadhaar(v: str) -> bool:
    return bool(re.fullmatch(r"[2-9]\d{11}", v)) and v != v[::-1] and verhoeff(v)


B36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def gstin(v: str) -> bool:
    v = v.upper()
    if len(v) != 15 or any(c not in B36 for c in v):
        return False
    total = sum(B36.index(c) if p % 2 == 0 else (B36.index(c) * 2) // 36 + (B36.index(c) * 2) % 36 for p, c in enumerate(reversed(v)))
    return total % 36 == 0


def card(v: str) -> bool:
    return bool(re.fullmatch(r"\d{14,19}", v)) and luhn(v)


# The list entries the generators use; selftest checks each is on the repo's list.
EIN_PREFIXES = tuple(
    "01 02 03 04 05 06 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 50 51 52 53 54 55 56 57 58 59 "
    "60 61 62 63 64 65 66 67 68 71 72 73 74 75 76 77 80 81 82 83 84 85 86 87 88 90 91 92 93 94 95 98 99".split()
)
BANK_CODES = tuple("SBIN HDFC ICIC UTIB PUNB BARB CNRB UBIN KKBK IDIB IOBA BKID MAHB YESB INDB FDRL".split())
UPI_HANDLES = tuple("okaxis okhdfcbank okicici oksbi ybl paytm ibl axl apl icici axisbank boi cnrb".split())
TLDS = tuple("com net org in co us biz info".split())

# type -> list of (pattern, validator or None, (list group, entries) or None)
RULES: dict[str, list] = {
    "us-ssn": [(r"((?!000|666|9)\d{3}{sep?}(?!00)\d{2}{sep?}(?!0000)\d{4})", None, None)],
    "us-itin": [(r"(9\d{2}{sep?}(?:5\d|6[0-5]|7\d|8[0-8]|9[0-24-9]){sep?}\d{4})", None, None)],
    "us-routing-number": [(r"((?:0\d|1[0-2]|2[1-9]|3[0-2]|6[1-9]|7[0-2]|80)\d{2}{sep?}\d{4}{sep?}\d)", aba, None)],
    "us-ein": [(r"((\d{2}){sep?}\d{7})", None, (2, EIN_PREFIXES))],
    "us-ptin": [(r"([Pp]{sep?}\d{8})", None, None)],
    "us-bank-account": [(r"(\d{6,17})", None, None)],
    "in-ifsc": [(r"(([A-Z]{4})0[A-Z0-9]{6})", None, (2, BANK_CODES))],
    "in-aadhaar": [(r"([2-9]\d{3}{sep?}\d{4}{sep?}\d{4})", aadhaar, None)],
    "in-uan": [(r"(\d{4}{sep?}\d{4}{sep?}\d{4})", None, None)],
    "in-bank-account": [(r"(\d{9,18})", None, None)],
    "in-pan": [(r"([A-Za-z]{3}[ABCFGHJKLPTabcfghjklpt][A-Za-z]\d{4}[A-Za-z])", None, None)],
    "in-tan": [(r"([A-Z]{4}\d{5}[A-Z])", None, None)],
    "in-gstin": [(r"(\d{2}[A-Za-z]{5}\d{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z])", gstin, None)],
    "in-upi-id": [(r"([A-Za-z0-9._-]{1,256}@([A-Za-z][A-Za-z0-9]{1,63}))", None, (2, UPI_HANDLES))],
    "email": [(r"([A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+([A-Za-z]{2,63}))", None, (2, TLDS))],
    "phone": [
        (r"(\+1{sep?}(?:\([2-9]\d{2}\)|[2-9]\d{2}){sep?}[2-9]\d{2}{sep?}\d{4}|\+91{sep?}[2-9](?:{sep?}\d){9})", None, None),
        (r"(\([2-9]\d{2}\){sep?}[2-9]\d{2}{sep?}\d{4}|\(0[1-9]\)(?:{sep?}\d){8,9}|\(0[1-9]\d\)(?:{sep?}\d){7,8}|\(0[1-9]\d{2}\)(?:{sep?}\d){6,7}|\(0[1-9]\d{3}\)(?:{sep?}\d){5,6})", None, None),
        (r"((?:1{sep?})?(?:\([2-9]\d{2}\){sep?}|[2-9]\d{2}{sep?})[2-9]\d{2}{sep?}\d{4}|\(?0[1-9](?:\)?{sep?}\d){8,9}|[6-9](?:{sep?}\d){9})", None, None),
    ],
    "payment-card": [(r"(\d{14,19}|\d{4}(?:{sep}\d{4}){2,3}(?:{sep}\d{1,3})?|\d{4}{sep}\d{6}{sep}\d{4,5})", card, None)],
}
COMPILED = {t: [(_rx(p), v, l) for p, v, l in rules] for t, rules in RULES.items()}


def check(type: str, printed: str) -> bool:
    """Whether `printed` alone would be found as `type` by one of its rules (pattern, validator, list)."""
    for rx, validator, listed in COMPILED[type]:
        m = rx.fullmatch(printed)
        if not m:
            continue
        if validator and not validator(_alnum(m.group(1))):
            continue
        if listed and m.group(listed[0]).lower() not in {e.lower() for e in listed[1]}:
            continue
        return True
    return False


def collides(digits: str) -> bool:
    """Whether a string of digits made for another purpose would pass a checked rule by chance
    (Aadhaar or its VID, a payment card, an ABA routing number)."""
    return aadhaar(digits) or (len(digits) == 16 and digits[0] in "23456789" and verhoeff(digits)) or card(digits) or aba(digits)


# The follow-up round's four rules, ported from us.yaml and in.yaml. None has a validator.
RULES.update({
    "us-passport": [(r"([A-Z0-9]\d{8})", None, None)],
    "us-drivers-license": [(r"((?=(?:[A-Za-z0-9]{sep?}){3}[A-Za-z0-9])(?=[A-Za-z0-9-]{0,40}\d)[A-Za-z0-9]{1,20}(?:(?:-|(?<=\d){sep}(?=\d))[A-Za-z0-9]{1,20}){0,6})", None, None)],
    "in-passport": [(r"([A-Z]\d{2}{sep?}\d{5}|[A-Z]{2}\d{6})", None, None)],
    "in-driving-licence": [(r"([A-Z]{2}{sep?}\d{2}{sep?}\d{4}{sep?}\d{7})", None, None)],
})
COMPILED.update({t: [(_rx(p), v, l) for p, v, l in RULES[t]] for t in ("us-passport", "us-drivers-license", "in-passport", "in-driving-licence")})
