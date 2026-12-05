"""Every other made-up value a document prints: money, dates that are not dates of
birth, tax years and periods, words (designations, gender, nationality,
statuses, relationships), reference numbers with no ground-truth type, and a
payment card number."""

from __future__ import annotations

import datetime
import random
import string

from . import checks as C
from .ids import Value, _digits, _until, _v
from .people import MONTHS, Person

MONTHS_LONG = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")

# ------------------------------------------------------------------------ money


def _indian(n: int) -> str:
    """1,23,45,678: the last three digits, then groups of two."""
    s = str(n)
    if len(s) <= 3:
        return s
    head, tail = s[:-3], s[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return ",".join(([head] if head else []) + groups + [tail])


def money(cents: int, country: str) -> Value:
    """A sum you computed, in cents or paise, in the print forms of the country."""
    units, cc = divmod(int(cents), 100)
    if country == "US":
        plain = f"{units:,}.{cc:02d}"
        return _v("amount", "plain", plain=plain, dollar=f"${plain}", bare=f"{units}.{cc:02d}")
    plain = f"{_indian(units)}.{cc:02d}"
    return _v(
        "amount", "plain", plain=plain, rs=f"Rs. {plain}", rs_bare=f"Rs {_indian(units)}", inr=f"INR {plain}",
        slash=f"{_indian(units)}/-", bare=f"{units}.{cc:02d}", rupee=f"₹{plain}",
    )  # fmt: skip


def amount(rng: random.Random, lo: float, hi: float, country: str = "US", cents: bool = True) -> Value:
    """An amount between `lo` and `hi` (dollars or rupees). Without cents the paise or cents are 00,
    which the whole-number forms (`rs_bare`, `slash`) need to be the same sum."""
    c = rng.randint(round(lo * 100), round(hi * 100))
    return money(c if cents else c - c % 100, country)


# ------------------------------------------------------------------------ dates


def when(d: datetime.date, country: str = "US") -> Value:
    """One date in every print form; `value` is the country's usual one."""
    mon, month = MONTHS[d.month - 1], MONTHS_LONG[d.month - 1]
    forms = {
        "us": d.strftime("%m/%d/%Y"), "us_long": f"{month} {d.day}, {d.year}", "us_short": f"{mon} {d.day}, {d.year}",
        "in_slash": d.strftime("%d/%m/%Y"), "in_dash": d.strftime("%d-%m-%Y"), "in_mon": f"{d.day:02d}-{mon}-{d.year}",
        "in_dot": d.strftime("%d.%m.%Y"), "in_long": f"{d.day} {month} {d.year}",
    }  # fmt: skip
    return Value("date", forms, "us" if country == "US" else "in_slash")


def date(rng: random.Random, start: datetime.date, end: datetime.date, country: str = "US") -> Value:
    """A date between `start` and `end`, both included."""
    return when(start + datetime.timedelta(days=rng.randint(0, (end - start).days)), country)


def period(start: datetime.date, end: datetime.date, country: str = "US") -> Value:
    a, b = when(start, country), when(end, country)
    ma, mb = f"{MONTHS[start.month - 1]} {start.year}", f"{MONTHS[end.month - 1]} {end.year}"
    forms = {
        "us": f"{a.form('us')} - {b.form('us')}", "us_to": f"{a.form('us')} to {b.form('us')}",
        "in_to": f"{a.form('in_dash')} to {b.form('in_dash')}", "in_slash": f"{a.form('in_slash')} - {b.form('in_slash')}",
        "in_mon": f"{ma} - {mb}", "in_mon_to": f"{ma.replace(' ', '-')} to {mb.replace(' ', '-')}",
    }  # fmt: skip
    return Value("date", forms, "us" if country == "US" else "in_to", "period", (a, b))


def tax_year(year: int, country: str = "US") -> Value:
    """`year` is the calendar year (US) or the first year of India's financial year (2025 = FY 2025-26, AY 2026-27)."""
    fy, ay = f"{year}-{(year + 1) % 100:02d}", f"{year + 1}-{(year + 2) % 100:02d}"
    forms = {"us": str(year), "fy": fy, "fy_label": f"FY {fy}", "fy_long": f"{year}-{year + 1}", "ay": ay, "ay_label": f"AY {ay}", "ay_dots": f"A.Y. {ay}"}
    return Value("date", forms, "us" if country == "US" else "fy", "tax-year")


# ------------------------------------------------------------------------ words

DESIGNATIONS = {
    ("US", "job"): (
        "Staff Accountant", "Senior Accountant", "Controller", "Office Manager", "Registered Nurse", "Software Engineer",
        "Warehouse Associate", "Sales Representative", "Dental Hygienist", "Truck Driver", "Bookkeeper", "Payroll Specialist",
        "Operations Manager", "Electrician", "Cashier", "Customer Service Representative", "Project Manager", "Medical Assistant", "Line Cook",
    ),
    ("US", "capacity"): ("Owner", "Managing Member", "President", "Partner", "Sole Proprietor", "Treasurer", "Secretary", "CEO", "CFO", "Executor", "Trustee"),
    ("US", "occupation"): ("Retired", "Self-employed", "Homemaker", "Student", "Teacher", "Nurse", "Engineer", "Accountant", "Attorney", "Physician", "Contractor", "Realtor"),
    ("IN", "job"): (
        "Accounts Manager", "Sr. Executive", "Assistant Manager", "Deputy General Manager", "Software Engineer", "Accounts Assistant",
        "Clerk", "Store Keeper", "Sales Officer", "HR Executive", "Branch Manager", "Supervisor", "Technician", "Driver", "Lecturer",
        "Staff Nurse", "Data Entry Operator",
    ),
    ("IN", "capacity"): (
        "Director", "Managing Director", "Partner", "Designated Partner", "Proprietor", "Karta", "Authorised Signatory", "Trustee",
        "Company Secretary", "Chief Financial Officer", "Principal Officer",
    ),
    ("IN", "occupation"): ("Salaried", "Business", "Professional", "Retired", "Housewife", "Student", "Agriculturist", "Self-employed", "Teacher", "Doctor", "Advocate"),
}  # fmt: skip


def designation(rng: random.Random, country: str, kind: str = "job") -> str:
    """Plant type `designation`. `kind`: job, capacity or occupation."""
    return rng.choice(DESIGNATIONS[(country, kind)])


def gender_word(person: Person, style: str = "word") -> str:
    """Plant type `gender`. `style`: word (Male), letter (M), upper (MALE)."""
    word = "Male" if person.gender == "m" else "Female"
    return {"word": word, "letter": word[0], "upper": word.upper()}[style]


NATIONALITY = {
    "US": {"adjective": "American", "country": "United States", "citizen": "U.S. citizen", "short": "USA"},
    "IN": {"adjective": "Indian", "country": "India", "citizen": "Citizen of India", "short": "IND"},
}


def nationality(country: str, style: str = "adjective") -> str:
    """Plant type `nationality`. `style`: adjective, country, citizen, short."""
    return NATIONALITY[country][style]


STATUSES = {
    ("US", "residential"): ("Resident", "Nonresident", "Part-year resident", "Resident alien", "Nonresident alien"),
    ("US", "marital"): ("Single", "Married", "Divorced", "Widowed", "Separated"),
    ("US", "filing"): ("Single", "Married filing jointly", "Married filing separately", "Head of household", "Qualifying surviving spouse"),
    ("US", "entity"): ("Individual/sole proprietor", "C Corporation", "S Corporation", "Partnership", "Trust/estate", "Limited liability company", "Single-member LLC"),
    ("IN", "residential"): ("Resident", "Non-Resident", "Resident but Not Ordinarily Resident", "RNOR", "NRI", "Resident and Ordinarily Resident"),
    ("IN", "marital"): ("Married", "Unmarried", "Single", "Widow", "Widower", "Divorced"),
    ("IN", "filing"): ("Original", "Revised", "Belated", "Updated"),
    ("IN", "entity"): ("Individual", "HUF", "Firm", "Company", "AOP", "BOI", "Trust", "LLP", "Local Authority"),
}  # fmt: skip


def status(rng: random.Random, country: str, kind: str) -> str:
    """Plant type `status`, role = `kind`: residential, marital, filing or entity."""
    return rng.choice(STATUSES[(country, kind)])


RELATIONSHIPS = ("Spouse", "Son", "Daughter", "Father", "Mother", "Husband", "Wife", "Dependent", "Brother", "Sister", "Grandchild", "Stepchild")


def relationship(rng: random.Random, rel: str | None = None) -> str:
    """Plant type `relationship`."""
    if rel is not None and rel not in RELATIONSHIPS:
        raise ValueError(rel)
    return rel or rng.choice(RELATIONSHIPS)


# ------------------------------------------------------- reference numbers, card

CIN_STATES = {
    "Maharashtra": "MH", "Delhi": "DL", "Karnataka": "KA", "Tamil Nadu": "TN", "Gujarat": "GJ", "West Bengal": "WB", "Uttar Pradesh": "UP",
    "Telangana": "TG", "Andhra Pradesh": "AP", "Kerala": "KL", "Rajasthan": "RJ", "Haryana": "HR", "Punjab": "PB", "Madhya Pradesh": "MP",
    "Odisha": "OR", "Assam": "AS", "Bihar": "BR", "Chandigarh": "CH", "Goa": "GA", "Uttarakhand": "UR", "Jharkhand": "JH", "Chhattisgarh": "CT",
}  # fmt: skip
UP = string.ascii_uppercase


def _letters(rng: random.Random, n: int) -> str:
    return "".join(rng.choice(UP) for _ in range(n))


def _ref_forms(rng: random.Random, role: str, kw: dict) -> dict[str, str]:
    d = lambda n, first="0123456789": _digits(rng, n, first)  # noqa: E731
    yy = kw.get("year", 2026) % 100
    if role == "employee-number":
        return {"plain": rng.choice((f"E{d(5)}", f"EMP{d(4)}", d(6, "123456789"), f"{_letters(rng, 2)}-{d(4)}"))}
    if role == "w2-control-number":
        return {"plain": rng.choice((d(5), f"{_letters(rng, 1)}{d(1)}{_letters(rng, 1)}{d(1)} {d(5)}", f"{d(4)}-{d(3)}"))}
    if role == "state-employer-id":
        return {"plain": rng.choice((f"{d(3)}-{d(4)}-{d(1)}", f"{d(2)}-{d(6)}", f"{d(8)}"))}
    if role == "marketplace-policy-number":
        return {"plain": f"{kw.get('state', _letters(rng, 2))}{d(10, '123456789')}"}
    if role == "certificate-number":
        return {"plain": _letters(rng, 7)}
    if role == "cin":
        st = CIN_STATES.get(kw.get("state", ""), rng.choice(tuple(CIN_STATES.values())))
        return {"plain": f"{rng.choice('UUUL')}{d(5, '1234567')}{st}{rng.randint(1985, 2024)}{rng.choice(('PTC', 'PTC', 'PLC', 'OPC', 'FTC', 'NPL'))}{d(6)}"}
    if role == "din":
        return {"plain": "0" + d(7, "123456789")}
    if role == "membership-number":
        return {"plain": d(6)}
    if role == "firm-registration-number":
        return {"plain": f"{d(6)}{rng.choice('WNSEC')}"}
    if role == "udin":
        return {"plain": f"{yy:02d}{kw.get('membership', d(6))}{_letters(rng, 6)}{d(4)}"}
    if role == "bsr-code":
        return {"plain": d(7)}
    if role == "challan-serial":
        return {"plain": d(5)}
    if role == "pf-member-id":
        st, off, est, mem = rng.choice(("MH", "DL", "KN", "TN", "GJ", "WB", "AP", "UP")), _letters(rng, 3), d(7), d(7)
        return {"plain": f"{st}{off}{est}000{mem}", "slashed": f"{st}/{off}/{est}/000/{mem}"}
    if role == "customer-id":
        return {"plain": d(rng.choice((8, 11)), "123456789")}
    if role == "transaction-reference":
        kind = kw.get("kind") or rng.choice(("neft", "upi", "imps", "ach"))
        code = kw.get("bank_code", rng.choice(C.BANK_CODES))
        return {"plain": {"neft": f"{code}N{yy:02d}{d(9)}", "upi": d(12, "3456"), "imps": d(12, "3456"), "ach": d(15, "0")}[kind]}
    if role == "cheque-number":
        return {"plain": d(6)}
    if role == "invoice-number":
        y = kw.get("year", 2025)
        return {"plain": rng.choice((f"INV-{y}-{d(5)}", f"GST/{y % 100:02d}-{(y + 1) % 100:02d}/{d(4)}", f"{_letters(rng, 3)}/{y % 100:02d}{(y + 1) % 100:02d}/{d(3)}", f"#{d(5, '123456789')}"))}
    raise ValueError(f"unknown reference role {role!r}; one of {REF_ROLES}")


REF_ROLES = (
    "employee-number", "w2-control-number", "state-employer-id", "marketplace-policy-number", "certificate-number", "cin", "din",
    "membership-number", "firm-registration-number", "udin", "bsr-code", "challan-serial", "pf-member-id", "customer-id",
    "transaction-reference", "cheque-number", "invoice-number",
)  # fmt: skip
# Rules that take a value without a label, or by a list: a reference number must pass none of them.
_UNLABELLED = ("us-routing-number", "us-ein", "us-ptin", "in-ifsc", "in-aadhaar", "in-pan", "in-tan", "in-gstin", "in-upi-id", "email", "phone", "payment-card")


def _clear(forms: dict[str, str]) -> bool:
    for v in forms.values():
        digits = "".join(c for c in v if c.isdigit())
        if (digits == v.replace("-", "").replace(" ", "") and C.collides(digits)) or any(C.check(t, v) for t in _UNLABELLED):
            return False
    return True


def ref(rng: random.Random, role: str, **kw) -> Value:
    """A reference number with no ground-truth type: plant type `reference-number`, role = `role`.
    Keywords: `state` (state-employer-id: none; marketplace-policy-number: two letters; cin: an Indian
    state name), `membership` (udin), `year` (udin, invoice-number), `kind` and `bank_code` (transaction-reference)."""
    forms = None
    for _ in range(1000):
        forms = _ref_forms(rng, role, kw)
        if _clear(forms):
            return Value("reference-number", forms, "plain", role)
    raise RuntimeError(f"no clear {role} in 1000 tries: {forms}")


CARD_BRANDS = {"visa": (("4",), 16), "mastercard": (("51", "52", "53", "54", "55"), 16), "amex": (("34", "37"), 15), "rupay": (("60", "65"), 16)}


def card(rng: random.Random, brand: str | None = None) -> Value:
    """Plant type `payment-card`. Passes the Luhn check; never also an Aadhaar Virtual ID."""
    brand = brand or rng.choice(tuple(CARD_BRANDS))
    prefixes, n = CARD_BRANDS[brand]

    def make() -> str:
        head = rng.choice(prefixes)
        head += _digits(rng, n - 1 - len(head))
        return head + next(c for c in "0123456789" if C.luhn(head + c))

    p = _until(rng, make, lambda v: not (C.verhoeff(v) and v[0] in "23456789"))
    if n == 15:
        return _v("payment-card", "spaced", spaced=f"{p[:4]} {p[4:10]} {p[10:]}", plain=p, dashed=f"{p[:4]}-{p[4:10]}-{p[10:]}")
    g = [p[i : i + 4] for i in range(0, 16, 4)]
    return _v("payment-card", "spaced", spaced=" ".join(g), plain=p, dashed="-".join(g))
