"""Build the synthetic set and count it against its target.

    uv run python -m synth.build                    # every document
    uv run python -m synth.build --only w2,form16   # some kinds
    uv run python -m synth.build --seed 7           # another seed
    uv run python -m synth.build --verify-rebuild   # build twice, compare every hash
    uv run python -m synth.build --counts           # only count what is in the data folder

Each kind names the function that makes one copy: `make(doc_id, seed) -> Doc`.
The function writes `doc.pdf_path` and records every string it printed with
`doc.plant(...)`; this script saves the plant list, reads the page text the way
the app does, and turns the plants into ground truth (`locate.py`).

The target is the first set of phase-6-research/synthetic-set.md (84
documents) plus every other downloaded Indian form in two copies (22).
The follow-up round adds six documents with passport and driving licence
numbers (part "followup"); they are counted apart.
"""

from __future__ import annotations

import argparse
import importlib
import json
import sys
import traceback
from collections import Counter

from .common import DEFAULT_SEED, HEADLINE_TYPES, SIDE_KINDS, data_dir, sha256_file
from .locate import extract_text, locate, validate


def ids(prefix: str, copies: int) -> list[str]:
    return [f"{prefix}-{index:02d}" for index in range(1, copies + 1)]


# kind, country, part of the set, document ids, maker
REGISTRY: list[tuple[str, str, str, list[str], str]] = [
    # United States, 44
    ("w2", "US", "first-84", ids("us-w2", 6), "synth.us.w2:make"),
    ("w9", "US", "first-84", ids("us-w9", 6), "synth.us.w9:make"),
    ("f1040", "US", "first-84", ids("us-f1040", 6), "synth.us.f1040:make"),
    ("f1099nec", "US", "first-84", ids("us-f1099nec", 4), "synth.us.f1099nec:make"),
    ("f1095a", "US", "first-84", ids("us-f1095a", 4), "synth.us.f1095a:make"),
    ("k1-1065", "US", "first-84", ids("us-k1-1065", 4), "synth.us.k1:make"),
    ("us-bank-statement", "US", "first-84", ids("us-bank-statement", 4), "synth.us.bank_statement:make"),
    ("us-payroll-register", "US", "first-84", ids("us-payroll-register", 3), "synth.us.payroll_register:make"),
    ("us-intake-sheet", "US", "first-84", ids("us-intake-sheet", 4), "synth.us.intake_sheet:make"),
    ("us-engagement-letter", "US", "first-84", ids("us-engagement-letter", 3), "synth.us.engagement_letter:make"),
    # India, 40. Official pages: Form 16 (01-03 on the 1962 form, 04-06 on Form 130), 15G, 15H,
    # the PAN application (49A twice, 93 and 94 once each), the tax audit report (3CB and page 1 of 3CD).
    ("form16", "IN", "first-84", ids("in-form16", 6), "synth.in_forms.form16:make"),
    ("form15g", "IN", "first-84", ids("in-form15g", 2), "synth.in_forms.form15g:make"),
    ("form15h", "IN", "first-84", ids("in-form15h", 2), "synth.in_forms.form15h:make"),
    ("pan-application", "IN", "first-84", ["in-pan-49a-01", "in-pan-49a-02", "in-pan-93-01", "in-pan-94-01"], "synth.in_forms.pan:make"),
    ("tax-audit", "IN", "first-84", ids("in-tax-audit", 3), "synth.in_forms.tax_audit:make"),
    # India, our own templates (01-02 headed Form 26AS, 03-04 headed Form 168).
    ("form26as", "IN", "first-84", ids("in-form26as", 4), "synth.in_templates.form26as:make"),
    ("itr1", "IN", "first-84", ids("in-itr1", 4), "synth.in_templates.itr1:make"),
    ("gst-registration", "IN", "first-84", ids("in-gst-registration", 4), "synth.in_templates.gst_registration:make"),
    ("salary-slip", "IN", "first-84", ids("in-salary-slip", 4), "synth.in_templates.salary_slip:make"),
    ("in-bank-statement", "IN", "first-84", ids("in-bank-statement", 4), "synth.in_templates.bank_statement:make"),
    ("rent-receipts", "IN", "first-84", ids("in-rent-receipts", 3), "synth.in_templates.rent_receipts:make"),
    # The other downloaded Indian forms, two copies each, on the official page.
    ("form16a", "IN", "extra", ids("in-form16a", 2), "synth.in_extra.form16a:make"),
    ("form60", "IN", "extra", ids("in-form60", 2), "synth.in_extra.form60:make"),
    ("form12bb", "IN", "extra", ids("in-form12bb", 2), "synth.in_extra.form12bb:make"),
    ("form3ca", "IN", "extra", ids("in-form3ca", 2), "synth.in_extra.form3ca:make"),
    ("form131", "IN", "extra", ids("in-form131", 2), "synth.in_extra.form131:make"),
    ("form121", "IN", "extra", ids("in-form121", 2), "synth.in_extra.form121:make"),
    ("form93", "IN", "extra", ["in-pan-93-02", "in-pan-93-03"], "synth.in_forms.pan:make"),
    ("form94", "IN", "extra", ["in-pan-94-02", "in-pan-94-03"], "synth.in_forms.pan:make"),
    ("form97", "IN", "extra", ids("in-form97", 2), "synth.in_extra.form97:make"),
    ("form124", "IN", "extra", ids("in-form124", 2), "synth.in_extra.form124:make"),
    ("form26", "IN", "extra", ids("in-form26", 2), "synth.in_extra.form26:make"),
    # Added for the follow-up round (8 December 2026): documents that carry passport and driving
    # licence numbers, which nothing in the 106 does. The 106 are unchanged, so earlier tables
    # stay comparable; scores for the first set are computed over parts "first-84" and "extra" only.
    ("us-identity-sheet", "US", "followup", ids("us-identity-sheet", 3), "synth.identity.us_identity_sheet:make"),
    ("in-kyc-sheet", "IN", "followup", ids("in-kyc-sheet", 3), "synth.identity.in_kyc_sheet:make"),
]


def doc_ids(parts: tuple[str, ...]) -> list[str]:
    """The document ids of the named parts of the set, in registry order."""
    return [doc_id for _kind, _country, part, ids_, _maker in REGISTRY if part in parts for doc_id in ids_]


FIRST_SET = ("first-84", "extra")

# Planted occurrences each kind was designed to hold: persons, addresses, organisations,
# dates of birth (synthetic-set.md, "A first set"). The extras have no design count.
DESIGN: dict[str, tuple[int, int, int, int]] = {
    "w2": (6, 12, 6, 0), "w9": (4, 12, 12, 0), "f1040": (30, 12, 6, 0), "f1099nec": (4, 8, 4, 0),
    "f1095a": (16, 4, 4, 16), "k1-1065": (4, 8, 4, 0), "us-bank-statement": (20, 8, 24, 0),
    "us-payroll-register": (36, 3, 3, 0), "us-intake-sheet": (16, 4, 8, 16), "us-engagement-letter": (9, 6, 6, 0),
    "form16": (18, 12, 6, 0), "form26as": (4, 4, 16, 0), "itr1": (8, 4, 4, 4), "form15g": (2, 4, 2, 0),
    "form15h": (2, 4, 2, 2), "pan-application": (12, 8, 4, 4), "gst-registration": (8, 8, 8, 0),
    "salary-slip": (4, 4, 8, 2), "in-bank-statement": (24, 8, 20, 0), "rent-receipts": (6, 3, 0, 0),
    "tax-audit": (12, 6, 6, 0),
}  # fmt: skip


def make_document(maker: str, doc_id: str, seed: int):
    module_name, function_name = maker.split(":")
    function = getattr(importlib.import_module(module_name), function_name)
    doc = function(doc_id, seed)
    if doc.doc_id != doc_id or not doc.pdf_path.exists():
        raise RuntimeError(f"{maker} did not write {doc_id}")
    doc.save_plants()
    return doc


def build(seed: int, only: set[str] | None) -> dict[str, str]:
    """Make the documents. Returns a problem for each document that could not be made."""
    failures: dict[str, str] = {}
    built: list[str] = []
    for kind, _country, _part, doc_ids, maker in REGISTRY:
        if only and kind not in only:
            continue
        for doc_id in doc_ids:
            try:
                make_document(maker, doc_id, seed)
                built.append(doc_id)
            except ModuleNotFoundError as error:
                failures[doc_id] = f"not built: {error}"
            except Exception:
                failures[doc_id] = "the generator failed:\n" + traceback.format_exc(limit=4)
    if built:
        extract_text(built)
        for doc_id in built:
            problems = locate(doc_id)
            if problems:
                failures[doc_id] = "plants not located:\n  " + "\n  ".join(problems)
        if not validate(built):
            failures["validator"] = "tools/dataset/validate.py reported problems (printed above)"
    return failures


def hashes(only: set[str] | None) -> dict[str, str]:
    data = data_dir()
    out = {}
    for kind, _country, _part, doc_ids, _maker in REGISTRY:
        if only and kind not in only:
            continue
        for doc_id in doc_ids:
            for path in (data / "filled" / f"{doc_id}.pdf", data / "plants" / f"{doc_id}.plants.json", data / "truth" / f"{doc_id}.truth.json"):
                if path.exists():
                    out[str(path.relative_to(data))] = sha256_file(path)
    return out


def counts() -> dict:
    """What is in the data folder now, per kind, against the target."""
    data = data_dir()
    rows = []
    by_type: Counter[str] = Counter()
    for kind, country, part, doc_ids, _maker in REGISTRY:
        located = 0
        planted: Counter[str] = Counter()
        pdfs = 0
        for doc_id in doc_ids:
            pdfs += (data / "filled" / f"{doc_id}.pdf").exists()
            path = data / "plants" / f"{doc_id}.located.json"
            if not path.exists() or not (data / "truth" / f"{doc_id}.truth.json").exists():
                continue
            located += 1
            for plant in json.loads(path.read_text())["plants"]:
                plant_type = plant["type"]
                planted[plant_type if plant_type in HEADLINE_TYPES else "other-side" if plant_type in SIDE_KINDS else "other-schema"] += 1
                by_type[plant_type] += 1
        rows.append(
            {
                "kind": kind, "country": country, "part": part, "target": len(doc_ids), "pdfs": pdfs, "with_truth": located,
                "persons": planted["person"], "addresses": planted["address"], "organisations": planted["organisation"],
                "dates_of_birth": planted["date-of-birth"], "other_schema_types": planted["other-schema"], "other_kinds": planted["other-side"], "design": DESIGN.get(kind),
            }  # fmt: skip
        )
    return {"rows": rows, "by_type": dict(sorted(by_type.items())), "target": sum(row["target"] for row in rows), "with_truth": sum(row["with_truth"] for row in rows)}


def print_counts(result: dict) -> None:
    print("| Kind | Country | Part | Target | With truth | Persons | Addresses | Organisations | Dates of birth | Other schema types | Other kinds | Design (P/A/O/D) |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|")
    for row in result["rows"]:
        design = "/".join(map(str, row["design"])) if row["design"] else "none"
        print(f"| {row['kind']} | {row['country']} | {row['part']} | {row['target']} | {row['with_truth']} | {row['persons']} | {row['addresses']} | {row['organisations']} | {row['dates_of_birth']} | {row['other_schema_types']} | {row['other_kinds']} | {design} |")
    print(f"\n{result['with_truth']} of {result['target']} documents have a PDF and ground truth.")
    print("Planted, by type: " + ", ".join(f"{name} {count}" for name, count in result["by_type"].items()))


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    parser.add_argument("--only", default="")
    parser.add_argument("--verify-rebuild", action="store_true")
    parser.add_argument("--counts", action="store_true")
    args = parser.parse_args(argv)
    only = set(filter(None, args.only.split(","))) or None
    unknown = (only or set()) - {entry[0] for entry in REGISTRY}
    if unknown:
        parser.error(f"unknown kind(s): {sorted(unknown)}")

    failures: dict[str, str] = {}
    if not args.counts:
        failures = build(args.seed, only)
        if args.verify_rebuild:
            first = hashes(only)
            failures.update(build(args.seed, only))
            second = hashes(only)
            changed = sorted(name for name in first if first[name] != second.get(name))
            print(f"rebuild: {len(first) - len(changed)} of {len(first)} files identical")
            for name in changed:
                failures[name] = "differs between two builds from the same seed"
    result = counts()
    (data_dir() / "runs").mkdir(parents=True, exist_ok=True)
    (data_dir() / "runs" / "set-counts.json").write_text(json.dumps(result, indent=1) + "\n")
    print_counts(result)
    for name, problem in failures.items():
        print(f"\nFAILED {name}: {problem}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
