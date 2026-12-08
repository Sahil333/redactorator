"""The pattern-stage findings checked against the plants, per ground-truth type.

    uv run python patterns/score.py [--data <folder>] [--misses <type>] [doc_id...]

With no doc_id it takes every patterns/<doc_id>.patterns.json that has a
plants/<doc_id>.located.json. For each type: plants located in the text,
plants a finding of that type overlaps ("found") and those it covers exactly,
then findings of that type on no plant of that type ("false"), split by what
they fall on: another plant's type, or nothing planted. `--misses <type>` lists
the missed plants of that type by document, page and offsets (no text).
"""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

PATTERN_TYPES = [
    "us-ssn", "us-ein", "us-ptin", "us-routing-number", "us-bank-account", "us-passport", "us-drivers-license",
    "in-pan", "in-tan", "in-gstin", "in-aadhaar", "in-ifsc", "in-bank-account", "in-upi-id", "in-uan",
    "in-passport", "in-driving-licence", "email", "phone", "date-of-birth", "payment-card",
]


def overlaps(a, b):
    return a["page"] == b["page"] and a["start"] < b["end"] and b["start"] < a["end"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(Path.home() / "redactorator-data/phase-6"))
    parser.add_argument("--misses")
    parser.add_argument("ids", nargs="*")
    args = parser.parse_args()
    data = Path(args.data)
    ids = args.ids or sorted(p.name[: -len(".patterns.json")] for p in (data / "patterns").glob("*.patterns.json"))
    planted, unlocated, found, exact, false_on = Counter(), Counter(), Counter(), Counter(), defaultdict(Counter)
    misses = []
    docs = 0
    for doc in ids:
        located = data / "plants" / f"{doc}.located.json"
        if not located.exists():
            continue
        docs += 1
        plants = json.loads(located.read_text())["plants"]
        findings = json.loads((data / "patterns" / f"{doc}.patterns.json").read_text())["findings"]
        placed = [p for p in plants if p.get("start") is not None]
        for p in plants:
            if p.get("start") is None:
                unlocated[p["type"]] += 1
        for p in placed:
            planted[p["type"]] += 1
            same = [f for f in findings if f["type"] == p["type"] and overlaps(f, p)]
            if same:
                found[p["type"]] += 1
                exact[p["type"]] += any(f["start"] == p["start"] and f["end"] == p["end"] for f in same)
            elif p["type"] == args.misses:
                other = sorted({f["type"] for f in findings if overlaps(f, p)})
                misses.append((doc, p["page"], p["start"], p["end"], p.get("slot"), p.get("spaced"), other))
        for f in findings:
            if any(p["type"] == f["type"] and overlaps(f, p) for p in placed):
                continue
            under = sorted({p["type"] for p in placed if overlaps(f, p)})
            false_on[f["type"]][", ".join(under) or "nothing planted"] += 1
    types = PATTERN_TYPES + sorted((set(planted) | set(false_on)) - set(PATTERN_TYPES))
    print(f"{docs} documents")
    print(f"{'type':22} {'planted':>7} {'found':>6} {'exact':>6} {'false':>6}  false finds fall on")
    for t in types:
        if t not in PATTERN_TYPES and not false_on[t]:
            continue
        falls = "; ".join(f"{k} {v}" for k, v in false_on[t].most_common())
        extra = f" (+{unlocated[t]} unlocated)" if unlocated[t] else ""
        print(f"{t:22} {planted[t]:7} {found[t]:6} {exact[t]:6} {sum(false_on[t].values()):6}  {falls}{extra}")
    for m in misses:
        print("miss", *m)


if __name__ == "__main__":
    main()
