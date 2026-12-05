"""Organisations: businesses and firms composed from parts (many named after
made-up people, on purpose), and real banks and public bodies."""

from __future__ import annotations

import dataclasses
import random

from . import people
from .names import w
from .people import Person


@dataclasses.dataclass(frozen=True)
class Org:
    name: str
    org_kind: str  # employer-or-client, bank, public-body
    country: str  # "US" or "IN"
    kind: str  # finer: llc, corporation, cpa-firm, law-firm, business, proprietorship, ca-firm, huf, bank, tax, ...
    dba: str = ""  # a trade name, or ""
    named_after: tuple[Person, ...] = ()
    code: str = ""  # Indian banks: the IFSC bank code
    account_digits: int = 0  # Indian banks: the usual account number length
    domain: str = ""  # for email addresses

    @property
    def upper(self) -> str:
        return self.name.upper()

    @property
    def ms(self) -> str:
        return f"M/s {self.name}"

    @property
    def dba_line(self) -> str:
        return f"{self.name} dba {self.dba}" if self.dba else self.name


def _domain(name: str, tld: str) -> str:
    stem = "".join(c for c in name.split(",")[0].lower() if c.isalnum())[:18]
    return f"{stem}.{tld}"


# ---------------------------------------------------------------- United States

US_STEM = w(
    "Summit Blue_Ridge Harbor Pinnacle Lakeside Redwood Granite Ironwood Cedar_Creek Prairie Northstar Silver_Lake Riverbend "
    "Coastal Desert_Sun Bayview Evergreen Keystone Magnolia Liberty Heritage Frontier Sierra Cascade Copper_Canyon Bluebonnet Tidewater"
)
US_TRADE = w(
    "Logistics Dental_Group Construction Landscaping Auto_Repair Bakery Consulting Property_Management Plumbing_&_Heating "
    "Family_Medicine Realty Staffing Trucking Software Roofing Catering Pharmacy Veterinary_Clinic Cleaning_Services Insurance_Agency Tax_Services"
)
US_END = ("LLC", "LLC", "L.L.C.", "Inc.", "Inc", "Co.", "Corp.", "Corporation", "Holdings, LLC", "Group, Inc.")


def _us_names(rng: random.Random, n: int) -> tuple[Person, ...]:
    return tuple(people.us_person(rng) for _ in range(n))


def us_business(rng: random.Random) -> Org:
    """A US business; about a third are named after people ("Okafor & Sons Construction, Inc.")."""
    trade, end = rng.choice(US_TRADE), rng.choice(US_END)
    sep = ", " if end.startswith("Inc") and rng.random() < 0.5 else " "
    owners: tuple[Person, ...] = ()
    if rng.random() < 0.35:
        owners = _us_names(rng, rng.choice((1, 1, 2)))
        lasts = [p.last for p in owners]
        stem = rng.choice((f"{lasts[0]} & Sons", f"{lasts[0]} Family", f"{lasts[0]} Brothers", f"{owners[0].first} {lasts[0]}")) if len(lasts) == 1 else f"{lasts[0]}-{lasts[1]}"
        name = f"{stem} {trade}{sep}{end}"
    else:
        name = f"{rng.choice(US_STEM)} {trade}{sep}{end}"
    kind = "llc" if "LLC" in end.replace(".", "") else "corporation" if end.startswith(("Inc", "Corp")) else "business"
    dba = f"{rng.choice(US_STEM)} {rng.choice(US_TRADE)}" if rng.random() < 0.2 else ""
    return Org(name, "employer-or-client", "US", kind, dba, owners, domain=_domain(name, "com"))


def us_firm(rng: random.Random) -> Org:
    """A CPA or law firm named after people, the hardest case for telling a firm from a person."""
    law = rng.random() < 0.3
    ps = _us_names(rng, 3)
    a, b, c = (p.last for p in ps)
    if law:
        name = rng.choice((f"{a} & {b} LLP", f"{a}, {b} & {c}, LLP", f"Law Offices of {ps[0].first} {a}, PLLC", f"{a} Law Group, P.C."))
    else:
        name = rng.choice((
            f"{a} & {b}, CPAs, PLLC", f"{a}, {b} & {c} LLP", f"{a} & Associates, P.C.", f"{a} {b} & Co., CPAs",
            f"{ps[0].full}, CPA, P.C.", f"{a} & {b} PLLC", f"{a} Tax & Accounting, LLC",
        ))  # fmt: skip
    used = tuple(p for p in ps if p.last in name)
    return Org(name, "employer-or-client", "US", "law-firm" if law else "cpa-firm", "", used, domain=_domain(name, "com"))


US_BANKS = (
    "Bank of America, N.A.", "JPMorgan Chase Bank, N.A.", "Wells Fargo Bank, N.A.", "Citibank, N.A.", "U.S. Bank National Association",
    "PNC Bank, N.A.", "Truist Bank", "TD Bank, N.A.", "Capital One, N.A.", "Fifth Third Bank, N.A.", "KeyBank National Association",
    "Regions Bank", "Navy Federal Credit Union", "Ally Bank", "Citizens Bank, N.A.",
)  # fmt: skip

US_BODIES = (
    ("Internal Revenue Service", "tax"), ("Department of the Treasury", "tax"), ("Department of the Treasury - Internal Revenue Service", "tax"),
    ("California Franchise Tax Board", "tax"), ("New York State Department of Taxation and Finance", "tax"),
    ("Texas Comptroller of Public Accounts", "tax"), ("Illinois Department of Revenue", "tax"), ("Georgia Department of Revenue", "tax"),
    ("Ohio Department of Taxation", "tax"), ("Pennsylvania Department of Revenue", "tax"),
    ("Health Insurance Marketplace", "marketplace"), ("Covered California", "marketplace"), ("NY State of Health", "marketplace"),
    ("Massachusetts Health Connector", "marketplace"), ("Pennie", "marketplace"),
    ("Social Security Administration", "agency"), ("Centers for Medicare & Medicaid Services", "agency"),
)  # fmt: skip

# ------------------------------------------------------------------------ India

IN_STEM = w(
    "Shree_Ganesh Sai Balaji Om_Sai Laxmi Jai_Ambe Mahalaxmi Shiv_Shakti Vinayak Annapurna Kaveri Narmada Sahyadri Himalaya "
    "Vindhya Ganga Sri_Venkateswara Murugan Sri_Lakshmi Deccan Konark Ma_Tara Brahmaputra Navkar Kalpataru Shubham Utkal"
)
IN_TRADE = w(
    "Textiles Steels Agro_Industries Pharma Electricals Hardware Infra_Projects Logistics Constructions Garments Jewellers "
    "Food_Products Plastics Auto_Parts Chemicals Paper_Mills Software_Solutions Tours_and_Travels Cold_Storage Polymers"
)
IN_END = ("Private Limited", "Pvt. Ltd.", "Pvt Ltd", "Limited", "LLP", "& Co.", "Enterprises", "Industries", "Agencies")


def _in_names(rng: random.Random, n: int) -> tuple[Person, ...]:
    return tuple(people.in_person(rng) for _ in range(n))


def in_business(rng: random.Random) -> Org:
    """An Indian business; some named after a family ("Agarwal & Sons", "Patel Brothers")."""
    owners: tuple[Person, ...] = ()
    if rng.random() < 0.25:
        owners = _in_names(rng, 1)
        name = f"{owners[0].last} {rng.choice(('& Sons', 'Brothers', 'Group'))}" + rng.choice(("", " Pvt. Ltd.", " LLP", ""))
    else:
        name = f"{rng.choice(IN_STEM)} {rng.choice(IN_TRADE)} {rng.choice(IN_END)}"
    kind = "company" if "Limited" in name or "Ltd" in name else "llp" if name.endswith("LLP") else "firm"
    return Org(name, "employer-or-client", "IN", kind, "", owners, domain=_domain(name, rng.choice(("in", "co.in", "com"))))


def in_proprietorship(rng: random.Random, owner: Person | None = None) -> Org:
    """A proprietorship named after its owner: "Rakesh Traders", "Jignesh Patel Enterprises"."""
    owner = owner or people.in_person(rng, gender="m")
    trade = rng.choice(("Traders", "Enterprises", "Kirana Stores", "Associates", "Agencies", "Electricals", "Medicals", "Hardware"))
    name = rng.choice((f"{owner.first} {trade}", f"{owner.first} {owner.last} {trade}", f"{owner.last} {trade}", f"New {owner.first} {trade}"))
    return Org(name, "employer-or-client", "IN", "proprietorship", "", (owner,), domain=_domain(name, "in"))


def in_ca_firm(rng: random.Random) -> Org:
    """A chartered accountants' firm named after its partners."""
    ps = _in_names(rng, 2)
    a, b = ps
    name = rng.choice((
        f"{a.last} & Co.", f"{a.last} {b.last} & Associates", f"{a.initials_form} & Co.", f"{a.last} & {b.last} LLP",
        f"{a.last} {b.last} & Co.", f"{a.full} & Associates",
    ))  # fmt: skip
    used = tuple(p for p in ps if p.last in name or p.full in name or p.initials_form in name)
    return Org(name, "employer-or-client", "IN", "ca-firm", "", used, domain=_domain(name, "in"))


def in_huf(rng: random.Random, karta: Person | None = None) -> Org:
    karta = karta or people.in_person(rng, origin="in-hindi-belt", gender="m")
    return Org(people.huf_name(rng, karta), "employer-or-client", "IN", "huf", "", (karta,))


# (name, IFSC bank code, usual account digits)
IN_BANKS = (
    ("State Bank of India", "SBIN", 11), ("HDFC Bank", "HDFC", 14), ("ICICI Bank", "ICIC", 12), ("Axis Bank", "UTIB", 15),
    ("Punjab National Bank", "PUNB", 16), ("Bank of Baroda", "BARB", 14), ("Canara Bank", "CNRB", 13), ("Union Bank of India", "UBIN", 15),
    ("Kotak Mahindra Bank", "KKBK", 10), ("Indian Bank", "IDIB", 10), ("Indian Overseas Bank", "IOBA", 15), ("Bank of India", "BKID", 15),
    ("Bank of Maharashtra", "MAHB", 11), ("Yes Bank", "YESB", 15), ("IndusInd Bank", "INDB", 12), ("Federal Bank", "FDRL", 14),
)  # fmt: skip

IN_BODIES = (
    ("Income Tax Department", "tax"), ("Central Board of Direct Taxes", "tax"), ("Centralized Processing Center, Bengaluru", "tax"),
    ("Commissioner of Income Tax (TDS), {city}", "cit-tds"), ("O/o the Commissioner of Income Tax (TDS), {city}", "cit-tds"),
    ("Centralized Processing Cell (TDS), Ghaziabad", "cit-tds"), ("Goods and Services Tax Network", "gst"),
    ("Central Board of Indirect Taxes and Customs", "gst"), ("Office of the Assistant Commissioner of State Tax, Ward {n}, {city}", "gst"),
    ("Employees' Provident Fund Organisation", "agency"), ("Employees' State Insurance Corporation", "agency"),
    ("Unique Identification Authority of India", "agency"), ("Registrar of Companies, {city}", "agency"), ("Ministry of Corporate Affairs", "agency"),
    ("Brihanmumbai Municipal Corporation", "municipal"), ("Pune Municipal Corporation", "municipal"), ("Greater Chennai Corporation", "municipal"),
)  # fmt: skip
IN_BODY_CITIES = ("Mumbai", "Delhi", "Chennai", "Kolkata", "Bengaluru", "Hyderabad", "Pune", "Ahmedabad", "Lucknow", "Kochi")


def bank(rng: random.Random, country: str) -> Org:
    if country == "US":
        name = rng.choice(US_BANKS)
        return Org(name, "bank", "US", "bank", domain=_domain(name, "com"))
    name, code, digits = rng.choice(IN_BANKS)
    return Org(name, "bank", "IN", "bank", code=code, account_digits=digits, domain=_domain(name, "co.in"))


def public_body(rng: random.Random, country: str, kind: str | None = None) -> Org:
    """US kinds: tax, marketplace, agency. India: tax, cit-tds, gst, agency, municipal."""
    table = US_BODIES if country == "US" else IN_BODIES
    pool = [entry for entry in table if kind in (None, entry[1])]
    if not pool:
        raise ValueError(f"no {country} public body of kind {kind!r}")
    template, k = rng.choice(pool)
    name = template.format(city=rng.choice(IN_BODY_CITIES), n=rng.randint(1, 40))
    return Org(name, "public-body", country, k)


def organisation(rng: random.Random, country: str, org_kind: str | None = None) -> Org:
    org_kind = org_kind or rng.choices(("employer-or-client", "bank", "public-body"), (6, 2, 1))[0]
    if org_kind == "bank":
        return bank(rng, country)
    if org_kind == "public-body":
        return public_body(rng, country)
    makers = (us_business, us_business, us_firm) if country == "US" else (in_business, in_business, in_proprietorship, in_ca_firm)
    return rng.choice(makers)(rng)
