"""Tables across runs: the headline, every other type, the cost of more labels, and width 12.

    uv run python -m harness.report [--prefix gliner2-pii]

Reads runs/<prefix>-{small,trained42,untrained,full,trained42-w12}/ (those that exist) and the
latest runs/timing/*.json, and writes runs/report-<prefix>.md. Person, address and date of birth
come from `trained42`, organisation from `untrained` (the model has no trained organisation
label), as the tables say. All numbers are for all documents.
"""

from __future__ import annotations

import argparse
import json
import sys

from .kinds import HEADLINE, KINDS, PATTERN_PACKS
from .load import data_dir
from .score import MIN_OCCURRENCES, _cell, _curve

SETS = ("small", "trained42", "untrained", "full", "trained42-w12")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prefix", default="gliner2-pii")
    args = parser.parse_args(argv)
    runs = data_dir() / "runs"
    scores, meta = {}, {}
    for label_set in SETS:
        folder = runs / f"{args.prefix}-{label_set}"
        if (folder / "scores.json").exists():
            scores[label_set] = json.loads((folder / "scores.json").read_text())
            meta[label_set] = json.loads((folder / "run.json").read_text())
    if "trained42" not in scores:
        sys.exit("needs at least the trained42 run")
    thresholds = scores["trained42"]["thresholds"]
    keys = [str(t) for t in thresholds]
    at = lambda s, t: scores[s]["subsets"]["all"]["by_threshold"][t]  # noqa: E731
    out = [f"# {args.prefix}: across label sets\n\nAll documents. Thresholds are decoded by the model's library; none is picked.\n\n"]

    window_meta = meta["trained42"]["windows"]
    out.append("## Prompt tokens per label set\n\n| Label set | Labels | Prompt tokens | Text tokens a 512-token window could hold | More than the windows used |\n|---|---:|---:|---:|---:|\n")
    for label_set in scores:
        prompt = meta[label_set]["counts"]["prompt_tokens"]
        labels = sum(len(v) for v in meta[label_set]["labels"].values())
        out.append(f"| {label_set} | {labels} | {prompt} | {window_meta['budget'] - prompt} | {(window_meta['budget'] - prompt) - window_meta['text_budget']} |\n")
    out.append(f"\nEvery run used the same windows (`{window_meta['name']}`, cut for a prompt of {window_meta['prompt_tokens']} tokens: at most {window_meta['text_budget']} text tokens each).\n\n")

    source = {"person": "trained42", "address": "trained42", "date-of-birth": "trained42", "organisation": "untrained" if "untrained" in scores else None}
    lines = []
    for kind in HEADLINE:
        label_set = source[kind]
        if label_set is None:
            continue
        first = at(label_set, keys[0])["kinds"][kind]
        for metric, name in (("recall_overlap", "recall, overlap"), ("precision_overlap", "precision, overlap"), ("recall_exact", "recall, exact"), ("precision_exact", "precision, exact"), ("values_found", "values found")):
            lines.append((f"{kind} ({label_set}, n={first['n']}) {name}", [at(label_set, t)["kinds"][kind][metric] for t in keys]))
    out.append(_curve("Headline: person, address and date of birth from trained42; organisation from untrained (an untrained label)", lines, thresholds))

    occurrences = scores["trained42"]["occurrences_by_type"]
    lines = []
    for plant_type, count in occurrences.items():
        if plant_type in HEADLINE or count < MIN_OCCURRENCES:
            continue
        label_set = next((s for s in ("trained42", "untrained") if s in scores and at(s, keys[0])["types"][plant_type]["kinds"]), None)
        if label_set is None:
            lines.append((f"{plant_type} n={count}: no label counts for it", [None] * len(keys)))
            continue
        entry = at(label_set, keys[0])["types"][plant_type]
        mark = ", pattern packs cover this" if plant_type in PATTERN_PACKS else ""
        lines.append((f"{plant_type} n={count} ({label_set}: {', '.join(entry['kinds'])}{mark})", [at(label_set, t)["types"][plant_type]["recall_overlap"] for t in keys]))
    out.append(_curve("Every other type: recall by the right kind, overlap", lines, thresholds, "(trained labels from trained42, untrained from untrained)"))
    lines = []
    for label_set in ("trained42", "untrained"):
        if label_set not in scores:
            continue
        for kind in meta[label_set]["labels"]:
            if kind in HEADLINE and source.get(kind) == label_set:
                continue
            lines.append((f"{kind} ({label_set}) precision, overlap", [at(label_set, t)["kinds"][kind]["precision_overlap"] for t in keys]))
            lines.append((f"{kind} ({label_set}) rows per page", [at(label_set, t)["kinds"][kind]["rows_per_page"] for t in keys]))
    out.append(_curve("Every other kind: precision and rows per page", lines, thresholds))
    rare = {t: c for t, c in occurrences.items() if c < MIN_OCCURRENCES}
    out.append("Too rare to score (under 10 occurrences): " + (", ".join(f"{t} ({c})" for t, c in rare.items()) or "none") + ".\n\n")

    lines = []
    for kind in HEADLINE:
        for label_set in ("small", "trained42", "untrained", "full"):
            if label_set in scores and kind in meta[label_set]["labels"]:
                lines.append((f"{kind}, {label_set}: recall / precision (overlap)", [f"{_cell(at(label_set, t)['kinds'][kind]['recall_overlap'])} / {_cell(at(label_set, t)['kinds'][kind]['precision_overlap'])}" for t in keys]))
    out.append(_curve("Cost of more labels: the headline kinds with each label set", lines, thresholds))

    if "trained42-w12" in scores:
        lines = []
        for label_set in ("trained42", "trained42-w12"):
            first = at(label_set, keys[0])
            lines.append((f"{label_set}: address recall, overlap", [at(label_set, t)["kinds"]["address"]["recall_overlap"] for t in keys]))
            lines.append((f"{label_set}: address recall, exact", [at(label_set, t)["kinds"]["address"]["recall_exact"] for t in keys]))
            lines.append((f"{label_set}: address precision, overlap", [at(label_set, t)["kinds"]["address"]["precision_overlap"] for t in keys]))
            for group in ("all", "full"):
                if group in first.get("address_in_parts", {}):
                    lines.append((f"{label_set}: {group} addresses fully covered", [at(label_set, t)["address_in_parts"][group]["fully_covered"] for t in keys]))
                    lines.append((f"{label_set}: {group} addresses, mean share covered", [at(label_set, t)["address_in_parts"][group]["mean_covered"] for t in keys]))
            lines.append((f"{label_set}: person recall, overlap", [at(label_set, t)["kinds"]["person"]["recall_overlap"] for t in keys]))
            lines.append((f"{label_set}: person precision, overlap", [at(label_set, t)["kinds"]["person"]["precision_overlap"] for t in keys]))
        out.append(_curve("The 8-word limit: width 8 against width 12 (trained42)", lines, thresholds, f"({meta['trained42-w12']['description'].get('max_width_change')})"))

    timing = sorted((runs / "timing").glob("*.md")) if (runs / "timing").exists() else []
    out.append("## Time per window in Python\n\n" + (timing[-1].read_text() if timing else "Not measured yet: run `python -m harness.time_labels`.\n"))
    out.append("\n## Kinds and the plant types they count for\n\n" + "".join(f"- {kind}: {', '.join(sorted(types))}{' (roles ' + ', '.join(sorted(roles)) + ')' if roles else ''}\n" for kind, (types, roles) in KINDS.items()))
    path = runs / f"report-{args.prefix}.md"
    path.write_text("".join(out))
    print(f"wrote {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
