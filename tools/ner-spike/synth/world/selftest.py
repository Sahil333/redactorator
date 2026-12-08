"""Self-test of the world. From tools/ner-spike:  uv run python -m synth.world.selftest

Prints a few samples per group, and fails when an identifier breaks its ported
check, when two runs from one seed differ, when a group is empty, or when an
address breaks its promises (length, PIN, lines)."""

from __future__ import annotations

import datetime
import random
import re
import sys

from .. import common
from . import addresses as A
from . import checks as C
from . import places as P
from . import people
from .. import world as W

problems: list[str] = []


def fail(msg: str) -> None:
    problems.append(msg)


def world_dump(seed: int) -> list[str]:
    """Many values from one seed, as text, so two runs can be compared."""
    out = []
    for origin in W.ORIGINS:
        rng = common.rng_for(seed, "people", origin)
        for _ in range(40):
            p = W.person(rng, origin)
            out.append(f"{origin}|{p.full}|{p.last_first()}|{p.initials_form}|{p.relation_line}|{p.dob_in_mon}")
    rng = common.rng_for(seed, "things")
    for _ in range(60):
        out += [W.us_address(rng).one_line, W.in_address(rng).one_line, W.organisation(rng, "US").name, W.organisation(rng, "IN").name]
        bank = W.bank(rng, "IN")
        out += [str(x) for x in (W.ssn(rng), W.ein(rng), W.aadhaar(rng), W.ifsc(rng, bank), W.in_account(rng, bank), W.card(rng), W.amount(rng, 10, 99999, "IN"))]
        out += [str(W.ref(rng, role)) for role in W.REF_ROLES]
    return out


def check_determinism() -> None:
    random.seed(1)
    a = world_dump(common.DEFAULT_SEED)
    random.seed(2)  # a global seed must change nothing
    b = world_dump(common.DEFAULT_SEED)
    if a != b:
        fail(f"two runs from one seed differ ({sum(x != y for x, y in zip(a, b))} of {len(a)} lines)")
    if a == world_dump(common.DEFAULT_SEED + 1):
        fail("two seeds give the same world")


def check_groups() -> None:
    for origin in W.ORIGINS:
        rng = common.rng_for(1, origin)
        ps = [W.person(rng, origin) for _ in range(200)]
        if not ps or any(not p.full or p.origin != origin for p in ps):
            fail(f"{origin}: empty or mislabelled")
        if origin.startswith("in-"):
            for sub in people.IN_SUBGROUPS[origin]:
                if not any(p.subgroup == sub for p in ps):
                    fail(f"{origin}: no {sub} in 200 people")
        print(f"  {origin:26} " + " | ".join(ps[i].full for i in range(4)) + f" | {ps[4].last_first()} | {ps[5].initials_form}")
        if origin.startswith("in-"):
            print(f"  {'':26} {ps[6].titled} {ps[6].relation_line} | {ps[7].care_of} | expanded {ps[8].expanded} | alt {ps[9].alt}")
    counts = {o: 0 for o in W.IN_ORIGINS}
    for o in W.spread(random.Random(3), W.IN_ORIGINS, 23):
        counts[o] += 1
    if max(counts.values()) - min(counts.values()) > 1:
        fail(f"spread is uneven: {counts}")


def check_ids() -> None:
    known = [(C.aadhaar, "234123412346"), (C.gstin, "27AAPFU0939F1ZV"), (C.aba, "021000021"), (C.luhn, "4111111111111111")]
    for fn, v in known:
        if not fn(v):
            fail(f"ported check {fn.__name__} rejects the published example {v}")
    if C.aadhaar("234123412347") or C.gstin("27AAPFU0939F1ZX") or C.aba("021000022"):
        fail("a ported check accepts a wrong check digit")
    rng = common.rng_for(1, "ids")
    count = 0
    for _ in range(300):
        us, inb = W.us_person(rng), W.in_person(rng)
        bank = W.bank(rng, "IN")
        org = W.organisation(rng, "IN", "employer-or-client")
        p = W.pan_for(rng, org)
        made = [
            W.ssn(rng), W.itin(rng), W.ein(rng), W.ptin(rng), W.routing(rng), W.us_account(rng), W.us_phone(rng),
            W.pan_for(rng, inb), p, W.tan(rng, org.name), W.gstin(rng, p, rng.choice(tuple(W.GST_STATE_CODES))),
            W.aadhaar(rng), W.ifsc(rng, bank), W.in_account(rng, bank), W.upi(rng, inb), W.uan(rng),
            W.in_phone(rng), W.in_phone(rng, landline=True), W.email(rng, us), W.email(rng, inb, org, "IN"), W.card(rng),
        ]  # fmt: skip
        if W.pan_for(rng, inb).value[4] != (re.sub(r"[^A-Za-z]", "", inb.last)[:1].upper() or "X"):
            fail(f"PAN fifth letter is not the surname's initial for {inb.last}")
        for ident in made:
            for style, printed in ident.forms.items():
                count += 1
                if not C.check(ident.type, printed):
                    fail(f"{ident.type} {style} {printed!r} fails its ported check")
        for role in W.REF_ROLES:
            r = W.ref(rng, role)
            if r.type != "reference-number" or r.role != role or not r.value:
                fail(f"ref {role}: {r}")
    print(f"  {count} printed identifiers checked")
    rng = common.rng_for(2, "ids")
    bank = W.bank(rng, "IN")
    pn = W.pan(rng, "P", "Sharma")
    print("  " + " | ".join(str(x) for x in (W.ssn(rng), W.itin(rng), W.ein(rng), W.ptin(rng), W.routing(rng), W.us_account(rng), W.us_phone(rng))))
    print("  " + " | ".join(str(x) for x in (pn, W.tan(rng, "Sharma Traders"), W.gstin(rng, pn, "Maharashtra"), W.aadhaar(rng), W.ifsc(rng, bank), W.in_account(rng, bank), W.upi(rng), W.uan(rng), W.in_phone(rng))))
    print("  " + " | ".join(f"{role}={W.ref(rng, role)}" for role in W.REF_ROLES))
    print(f"  card {W.card(rng)} | {W.card(rng, 'amex')}")


def check_lists() -> None:
    lists = common.REPO / "engine" / "detect" / "packs" / "lists"
    for name, entries in (("in-bank-codes", C.BANK_CODES), ("in-upi-handles", C.UPI_HANDLES), ("top-level-domains", C.TLDS), ("us-ein-prefixes", C.EIN_PREFIXES)):
        text = (lists / f"{name}.yaml").read_text()
        for e in entries:
            if not re.search(rf"(?<![\w-]){re.escape(e)}(?![\w-])", text):
                fail(f"{e} is not on the pack list {name}")


def check_addresses() -> None:
    rng = common.rng_for(1, "addresses")
    prefixes = {(c[0], c[2]): c[3] for c in P.IN_CITIES}
    long_seen = 0
    for i in range(400):
        length = (None, "short", "long")[i % 3]
        a = W.in_address(rng, length=length, rural=i % 5 == 0, origin=W.IN_ORIGINS[i % 7])
        if length == "short" and a.words > 8 or length == "long" and a.words <= 12:
            fail(f"{length} address has {a.words} words: {a.one_line}")
        long_seen += a.words > 12
        if not re.fullmatch(r"\d{6}", a.pin) or a.pin_printed.replace(" ", "").replace("-", "") != a.pin:
            fail(f"bad PIN {a.pin} / {a.pin_printed}")
        city = next(c for c in P.IN_CITIES if c[2] == a.state and (c[0] == a.town or c[1] == a.town))
        if not a.pin.startswith(prefixes[(city[0], city[2])]) and not any(a.pin.startswith(c[3]) for c in P.IN_CITIES if c[2] == a.state):
            fail(f"PIN {a.pin} does not fit {a.town}, {a.state}")
        lines = a.lines()
        if " ".join(lines) != a.one_line or not (min(3, len(a.chunks)) <= len(lines) <= 5):
            fail(f"lines do not make one_line: {lines}")
        if any(v and v not in a.one_line for k, v in a.fields().items() if k not in ("town", "pin", "state")):
            fail(f"a field is not in one_line: {a.fields()} / {a.one_line}")
    if long_seen < 130:
        fail(f"only {long_seen} of 400 addresses run past twelve words")
    for kind in ("street", "po-box", "rural-route", "military"):
        u = W.us_address(rng, kind=kind)
        if not re.fullmatch(r"\d{5}(-\d{4})?", u.zip) or not re.fullmatch(r"[A-Z]{2}", u.state):
            fail(f"bad US address {u}")
        print(f"  US {kind:12} {u.one_line}")
    for length in ("short", None, "long"):
        a = W.in_address(rng, length=length)
        print(f"  IN {str(length):6} ({a.words:2} words) {a.one_line}")
    a = W.in_address(rng, length="long", rural=True)
    print(f"  IN rural  fields {a.fields()}")
    print(f"  IN lines  {a.lines()}")
    print(f"  {long_seen} of 400 Indian addresses run past twelve words")


def check_orgs_and_values() -> None:
    rng = common.rng_for(1, "orgs")
    for make in (W.us_business, W.us_firm, W.in_business, W.in_ca_firm, W.in_proprietorship, W.in_huf):
        names = [make(rng).name for _ in range(3)]
        print(f"  {make.__name__:18} " + " | ".join(names))
    for country in ("US", "IN"):
        print(f"  {country} bank {W.bank(rng, country).name} | public body {W.public_body(rng, country).name}")
        for kind in (("tax", "marketplace", "agency") if country == "US" else ("tax", "cit-tds", "gst", "agency", "municipal")):
            o = W.public_body(rng, country, kind)
            if o.org_kind != "public-body" or not o.name:
                fail(f"public body {kind}")
    for _ in range(200):
        o = W.organisation(rng, rng.choice(("US", "IN")))
        if o.org_kind not in common.ORG_KINDS or not o.name:
            fail(f"bad organisation {o}")
    if W.money(12345678, "IN").value != "1,23,456.78" or W.money(12345678, "US").form("dollar") != "$123,456.78":
        fail(f"money formats: {W.money(12345678, 'IN').forms}")
    if W.tax_year(2025, "IN").form("ay_label") != "AY 2026-27":
        fail("tax year")
    d = W.date(rng, datetime.date(2025, 4, 1), datetime.date(2026, 3, 31), "IN")
    pr = W.period(datetime.date(2025, 4, 1), datetime.date(2026, 3, 31), "IN")
    print(f"  amount {W.amount(rng, 1000, 900000, 'IN').forms} | {W.amount(rng, 10, 90000).form('dollar')}")
    print(f"  date {d.forms} | period {pr.value} ({pr.start} .. {pr.end}) | {W.tax_year(2025, 'IN').forms}")
    print(f"  {W.designation(rng, 'IN', 'capacity')} | {W.designation(rng, 'US')} | {W.status(rng, 'US', 'filing')} | {W.status(rng, 'IN', 'residential')} | {W.relationship(rng)} | {W.nationality('IN')}")
    for t in ("amount", "date", "designation", "gender", "nationality", "status", "relationship", "reference-number"):
        if t not in common.SIDE_KINDS:
            fail(f"{t} is not a side kind in synth.common")
    for t in ("payment-card", "us-ssn", "in-pan", "email", "phone"):
        if t not in common.SCHEMA_TYPES:
            fail(f"{t} is not a schema type")


def check_licences_and_passports() -> None:
    """The follow-up round's four identifiers: the ported patterns are the packs' own, the packs'
    examples pass and their near misses fail, and every generated form passes."""
    packs = common.REPO / "engine" / "detect" / "packs" / "src"
    for rule, file in (("us-passport", "us"), ("us-drivers-license", "us"), ("in-passport", "in"), ("in-driving-licence", "in")):
        block = (packs / f"{file}.yaml").read_text().split(f"  - id: {rule}\n", 1)[1]
        pattern = re.search(r"\n    pattern: '(.*)'\n", block).group(1)
        if C.RULES[rule][0][0] != pattern:
            fail(f"{rule}: the ported pattern is not the pack's")
        if rule not in common.SCHEMA_TYPES:
            fail(f"{rule} is not a schema type")
    for rule, good, bad in (
        ("us-passport", ("412839057", "C03178246"), ("41283905", "4128390571")),
        ("us-drivers-license", ("D4827163", "482 716 395", "S530-4821-7790", "D5938217"), ("D48",)),
        ("in-passport", ("M48 23196", "TK305718"), ()),
        ("in-driving-licence", ("MH14 2011 0062821", "KA0120190004567"), ("MH14 2011 006282",)),
    ):
        for v in good:
            if not C.check(rule, v):
                fail(f"{rule}: the pack's example {v!r} fails the ported check")
        for v in bad:
            if C.check(rule, v):
                fail(f"{rule}: the pack's near miss {v!r} passes the ported check")
    rng = common.rng_for(1, "licences")
    count = 0
    for _ in range(200):
        made = [W.us_passport(rng), W.in_passport(rng), W.in_driving_licence(rng)] + [W.us_drivers_license(rng, s) for s in W.US_DL_STATES]
        for ident in made:
            for style, printed in ident.forms.items():
                count += 1
                if not C.check(ident.type, printed):
                    fail(f"{ident.type} {style} {printed!r} fails its ported check")
    print(f"  {count} printed passport and licence numbers checked; DL states {', '.join(W.US_DL_STATES)}")
    rng = common.rng_for(2, "licences")
    print("  " + " | ".join(str(x) for x in [W.us_passport(rng), W.in_passport(rng), W.in_driving_licence(rng).form("grouped")] + [f"{s} {W.us_drivers_license(rng, s)}" for s in W.US_DL_STATES]))


def main() -> int:
    for name, fn in (("groups", check_groups), ("identifiers", check_ids), ("pack lists", check_lists), ("addresses", check_addresses), ("organisations and values", check_orgs_and_values), ("passports and licences", check_licences_and_passports), ("determinism", check_determinism)):
        print(f"== {name}")
        fn()
    print("\n".join(problems) if problems else "world selftest passed")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
