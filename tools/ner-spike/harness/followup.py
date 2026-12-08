"""The follow-up round (8 December 2026): organisation labels, the pattern-stage filter, the
address join, passports and licences. Every rule here was fixed before any follow-up score was
seen; harness/README.md ("Follow-up round") says the same in prose.

    uv run python -m harness.followup orgs     --runs <run>...            # piece 1
    uv run python -m harness.followup patterns --bare <run> --best <run>  # piece 2
    uv run python -m harness.followup join     --runs <w8 run> <w12 run>  # piece 3
    uv run python -m harness.followup identity --run <run>                # piece 4
    uv run python -m harness.followup summary                             # runs/followup/summary.md

Each piece writes runs/followup/<piece>.md (and .json) in the data folder; `summary` joins them.
The first set's 106 documents are scored (`synth.build.FIRST_SET`), except `identity`, which
scores the six follow-up documents.

**Rules, fixed in code before scoring**

- Shown kinds (`kinds.SHOWN`): person, address, organisation, and the identifier groups bank
  account (`bank_account`, `account_number`), tax id (`tax_id`, `tax_number`), government id
  (`government_id`, `national_id_number`), passport (`passport_number`), licence
  (`drivers_license_number`, `license_number`). Every other label is asked and makes no row. A
  tax id or government id row is true on any type of `kinds.GOVERNMENT_IDS` (SSN, ITIN, EIN, PTIN,
  PAN, TAN, GSTIN, Aadhaar, UAN, ...); a bank account row on any bank account type or IBAN.
- A row is a distinct (document, page, start, end, kind), as in `score.py`; per label, a
  distinct (document, page, start, end, label).
- Filter A (the owner's rule): a model row is left out when a pattern finding has the same start
  and end, or contains it. Filter B: A, and also a row of a kind that counts for the finding's
  type (a tax id row on an SSN finding) is left out when it overlaps the finding at all.
- "Found by the packs": a pattern finding of any type overlaps the plant. "Gain": a plant the packs
  did not find that a row of the group, left after the filter, overlaps.
- Address join J1: address rows of one page, in order of start, are joined while the text between
  the end of the joined row so far and the next row's start holds only spaces, commas and at most
  one line end, or the next row starts at or before that end (overlap, nesting). A block end is two
  line ends and is never crossed. J2: as J1, and the text between may also hold - – . / ; : # ( ).
  A joined row runs from the first row's start to the furthest end; its score is the highest of its
  parts (the threshold is applied before joining). Only rows of kind address are joined.
- Wrong joins, over joined rows (made of two rows or more): (a) the row overlaps address plants of
  two different `link_id`s; (b) the row covers a letter or digit that no address plant covers.
- Whole addresses: plants of type address with role `full`. "Covered by one row": one address row
  covers every letter and digit of the plant; "by the union": address rows together do.
- Best organisation description (for piece 2): among `org-desc`, `company-desc`,
  `orgname-acct` and `institution`, the highest mean over thresholds 0.3, 0.5 and 0.7 of the
  organisation F1 (overlap recall and precision); on a tie, the fewer prompt tokens. The bare
  names are `orgco` (organization and company).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict

from .kinds import IDENTIFIER_GROUPS, PATTERN_PACKS, SHOWN, counts_for
from .load import data_dir, load_docs
from .score import _cell, _exact, _on, _overlaps, _page_text, _ratio, load_rows, load_truth, score_block

SHOW = ("0.3", "0.5", "0.7")
J1 = re.compile(r"[ ,]*\n?[ ,]*")
J2 = re.compile(r"[ ,\-–./;:#()]*\n?[ ,\-–./;:#()]*")
DESCRIPTION_VARIANTS = ("org-desc", "company-desc", "orgname-acct", "institution")


def first_set() -> list[str]:
    from synth.build import FIRST_SET, doc_ids

    return doc_ids(FIRST_SET)


def followup_set() -> list[str]:
    from synth.build import doc_ids

    return doc_ids(("followup",))


def out_dir():
    path = data_dir() / "runs" / "followup"
    path.mkdir(parents=True, exist_ok=True)
    return path


def table(title: str, columns: list[str], lines: list[tuple]) -> str:
    head = "| | " + " | ".join(columns) + " |\n|---|" + "---:|" * len(columns) + "\n"
    return f"**{title}**\n\n{head}" + "".join(f"| {label} | " + " | ".join(_cell(v) for v in values) + " |\n" for label, *values in lines) + "\n"


def command(argv: list[str], runs: list[str]) -> str:
    made = []
    for name in runs:
        run = json.loads((data_dir() / "runs" / name / "run.json").read_text())
        made.append(f"`{run['command']}`")
    return f"Made by `uv run python -m harness.followup {' '.join(argv)}` from the runs:\n" + "".join(f"- {m}\n" for m in made) + "\n"


def load_truth_for(doc_ids: list[str]):
    docs = load_docs(doc_ids)
    plants, pages, public = load_truth(docs)
    texts = {(doc["doc_id"], index): _page_text(page) for doc in docs for index, page in enumerate(doc["text"]["pages"])}
    for plant in plants:
        text = texts[(plant["doc"], plant["page"])]
        plant["solid"] = {offset for offset in range(plant["start"], plant["end"]) if text[offset].isalnum()}
    return docs, plants, pages, public, texts


def rows_of(name: str, keep: set[str], kinds: tuple[str, ...] | None = None) -> dict[str, list[dict]]:
    rows_at, _ = load_rows(data_dir() / "runs" / name)
    return {str(t): [r for r in rows if r["doc"] in keep and (kinds is None or r["kind"] in kinds)] for t, rows in rows_at.items()}


def label_rows_of(name: str, keep: set[str], kinds: tuple[str, ...]) -> dict[str, list[dict]]:
    best: dict[str, dict] = defaultdict(dict)
    with (data_dir() / "runs" / name / "predictions.jsonl").open() as handle:
        for line in handle:
            row = json.loads(line)
            if row["doc"] not in keep or row["kind"] not in kinds:
                continue
            key = (row["doc"], row["page"], row["start"], row["end"], row["label"])
            bucket = best[str(row["threshold"])]
            if key not in bucket or bucket[key]["score"] < row["score"]:
                bucket[key] = {k: row[k] for k in ("doc", "page", "start", "end", "kind", "label", "score")}
    return {t: list(rows.values()) for t, rows in best.items()}


def by_page(items: list[dict]) -> dict:
    grouped = defaultdict(list)
    for item in items:
        grouped[(item["doc"], item["page"])].append(item)
    return grouped


# Piece 1 ------------------------------------------------------------------------------------

def orgs(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", nargs="+", required=True)
    parser.add_argument("--out", default="orgs")
    args = parser.parse_args(argv)
    runs = data_dir() / "runs"
    scores = {name: json.loads((runs / name / "scores.json").read_text()) for name in args.runs}
    infos = {name: json.loads((runs / name / "run.json").read_text()) for name in args.runs}
    at = lambda name, t: scores[name]["subsets"]["all"]["by_threshold"][t]  # noqa: E731
    variant = lambda name: name.removeprefix("followup-")  # noqa: E731
    out = [f"## Piece 1: organisation as a custom label\n\n{command(['orgs', *argv], args.runs)}"]
    out.append(table("Prompt tokens per variant", ["prompt tokens", "organisation labels"], [(variant(n), infos[n]["counts"]["prompt_tokens"], ", ".join(infos[n]["labels"].get("organisation", [])) or "none") for n in args.runs]))
    cols = [f"{m} @{t}" for m in ("R", "P") for t in SHOW]
    lines = []
    f1 = {}
    for name in args.runs:
        if "organisation" not in infos[name]["labels"]:
            continue
        k = lambda t: at(name, t)["kinds"]["organisation"]  # noqa: E731
        v = variant(name)
        lines.append((f"{v}: overlap", *[k(t)["recall_overlap"] for t in SHOW], *[k(t)["precision_overlap"] for t in SHOW]))
        lines.append((f"{v}: exact", *[k(t)["recall_exact"] for t in SHOW], *[k(t)["precision_exact"] for t in SHOW]))
        lines.append((f"{v}: precision without rows on a printed public body", *[None] * 3, *[at(name, t)["organisation_precision"]["ignoring_public_bodies"]["precision_overlap"] for t in SHOW]))
        scores_f1 = []
        for t in SHOW:
            r, p = k(t)["recall_overlap"] or 0, k(t)["precision_overlap"] or 0
            scores_f1.append(2 * r * p / (r + p) if r + p else 0)
        f1[v] = (round(sum(scores_f1) / 3, 4), infos[name]["counts"]["prompt_tokens"])
    n = next(at(name, "0.5")["kinds"]["organisation"]["n"] for name in args.runs if "organisation" in infos[name]["labels"])
    out.append(table(f"Organisation, all {n} planted occurrences (R recall, P precision)", cols, lines))
    candidates = {v: f for v, f in f1.items() if any(v.startswith(d + "-b") for d in DESCRIPTION_VARIANTS)}
    best = min(candidates, key=lambda v: (-candidates[v][0], candidates[v][1])) if candidates else None
    out.append(table("Organisation F1 (overlap), mean over 0.3, 0.5, 0.7; the rule picks the best description", ["mean F1", "prompt tokens"], [(v, *f) for v, f in f1.items()]))
    out.append(f"Best description by the rule: **{best}**.\n\n")
    lines = []
    for name in args.runs:
        if "organisation" not in infos[name]["labels"]:
            continue
        for group, entry in at(name, "0.5")["organisation_by_kind"].items():
            lines.append((f"{variant(name)}: {group} (n={entry['n']})", *[at(name, t)["organisation_by_kind"][group]["recall_overlap"] for t in SHOW], *[at(name, t)["organisation_by_kind"][group]["recall_exact"] for t in SHOW]))
    out.append(table("Organisation recall by kind of organisation", [f"{m} @{t}" for m in ("overlap", "exact") for t in SHOW], lines))
    lines = []
    for name in args.runs:
        if "organisation" not in infos[name]["labels"]:
            continue
        groups = at(name, "0.5")["kinds"]["organisation"]["by_doc_kind"]
        for group in sorted(groups):
            g = lambda t: at(name, t)["kinds"]["organisation"]["by_doc_kind"].get(group, {})  # noqa: E731
            lines.append((f"{variant(name)}: {group} (n={groups[group]['n']})", *[g(t).get("recall_overlap") for t in SHOW], *[g(t).get("precision_overlap") for t in SHOW]))
    out.append(table("Organisation by document kind, overlap", cols, lines))
    lines = []
    for name in args.runs:
        conf = lambda t: at(name, t)["confusions"].get("person -> organisation", 0)  # noqa: E731
        p = lambda t, m: at(name, t)["kinds"]["person"][m]  # noqa: E731
        a = lambda t, m: at(name, t)["kinds"]["address"][m]  # noqa: E731
        lines.append((f"{variant(name)}: person rows on a planted organisation", *[conf(t) for t in SHOW], *[None] * 3))
        lines.append((f"{variant(name)}: person, overlap", *[p(t, "recall_overlap") for t in SHOW], *[p(t, "precision_overlap") for t in SHOW]))
        lines.append((f"{variant(name)}: address, overlap", *[a(t, "recall_overlap") for t in SHOW], *[a(t, "precision_overlap") for t in SHOW]))
    out.append(table("What the organisation label does to person and address (the variant 'none' is the 42 alone)", cols, lines))
    (out_dir() / f"{args.out}.md").write_text("".join(out))
    (out_dir() / f"{args.out}.json").write_text(json.dumps({"f1": f1, "best": best}, indent=1) + "\n")
    print("".join(out))
    return 0


# Piece 2 ------------------------------------------------------------------------------------

def load_patterns(doc_ids: list[str], docs: list[dict]) -> dict:
    sha = {doc["doc_id"]: doc["located"]["sha256"] for doc in docs}
    findings, missing = [], []
    for doc_id in doc_ids:
        path = data_dir() / "patterns" / f"{doc_id}.patterns.json"
        if not path.exists():
            missing.append(doc_id)
            continue
        data = json.loads(path.read_text())
        if data["sha256"] != sha[doc_id]:
            sys.exit(f"{path}: made from another PDF than the page text")
        findings += [{**finding, "doc": doc_id} for finding in data["findings"]]
    if missing:
        sys.exit(f"no pattern findings for {len(missing)} document(s), first {missing[0]}")
    return by_page(findings)


def apply_filter(rows: list[dict], findings: dict, rule: str) -> list[dict]:
    if rule == "none":
        return rows
    kept = []
    for row in rows:
        here = findings.get((row["doc"], row["page"]), ())
        if any(f["start"] <= row["start"] and row["end"] <= f["end"] for f in here):
            continue
        if rule == "B" and any(_overlaps(row, f) and counts_for(row["kind"], {"type": f["type"]}) for f in here):
            continue
        kept.append(row)
    return kept


def group_stats(rows: list[dict], plants_on: dict, targets: list[dict], found_by_packs: set, page_count: int) -> dict:
    index = by_page(rows)
    gain, gain_types = 0, defaultdict(int)
    for plant in targets:
        if id(plant) in found_by_packs:
            continue
        if any(_overlaps(row, plant) for row in index.get((plant["doc"], plant["page"]), ())):
            gain += 1
            gain_types[plant["type"]] += 1
    true, falls = 0, defaultdict(int)
    for row in rows:
        here = _on(row, plants_on)
        if any(counts_for(row["kind"], plant) for plant in here):
            true += 1
        else:
            for plant_type in sorted({plant["type"] for plant in here}) or ["nothing planted"]:
                falls[plant_type] += 1
    return {"planted": len(targets), "packs_found": sum(id(p) in found_by_packs for p in targets), "gain": gain, "gain_types": dict(gain_types),
            "rows": len(rows), "rows_per_page": _ratio(len(rows), page_count), "share_true": _ratio(true, len(rows)), "false_rows_fall_on": dict(sorted(falls.items(), key=lambda kv: -kv[1]))}


def join_rows(rows: list[dict], texts: dict, rule: re.Pattern | None) -> list[dict]:
    """Address rows joined by `rule` (None: no join); other rows unchanged."""
    if rule is None:
        return rows
    out = [row for row in rows if row["kind"] != "address"]
    for (doc, page), members in by_page([row for row in rows if row["kind"] == "address"]).items():
        text = texts[(doc, page)]
        current = None
        for row in sorted(members, key=lambda r: (r["start"], r["end"])):
            if current and (row["start"] <= current["end"] or rule.fullmatch(text[current["end"] : row["start"]])):
                current["end"] = max(current["end"], row["end"])
                current["score"] = max(current["score"], row["score"])
                current["parts"] += 1
            else:
                if current:
                    out.append(current)
                current = {**row, "parts": 1}
        if current:
            out.append(current)
    return out


def patterns(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--bare", required=True, help="the run with organization and company")
    parser.add_argument("--best", help="the run with the best organisation description")
    parser.add_argument("--docs", choices=("first", "followup"), default="first")
    parser.add_argument("--out", default="patterns")
    args = parser.parse_args(argv)
    doc_ids = first_set() if args.docs == "first" else followup_set()
    keep = set(doc_ids)
    docs, plants, pages, _, texts = load_truth_for(doc_ids)
    findings = load_patterns(doc_ids, docs)
    page_count = sum(meta["pages"] for meta in pages.values())
    plants_on = by_page(plants)
    found_by_packs = {id(p) for p in plants if any(_overlaps(f, p) for f in findings.get((p["doc"], p["page"]), ()))}
    out = [f"## Piece 2: what the model adds beyond the pattern packs ({len(doc_ids)} documents, {page_count} pages)\n\n{command(['patterns', *argv], [r for r in (args.bare, args.best) if r])}"]
    out.append(f"Pattern findings: {sum(len(v) for v in findings.values())} ({_cell(_ratio(sum(len(v) for v in findings.values()), page_count))} per page).\n\n")
    report = {}
    rows_at = rows_of(args.bare, keep, SHOWN)
    labels_at = label_rows_of(args.bare, keep, IDENTIFIER_GROUPS)
    run_labels = json.loads((data_dir() / "runs" / args.bare / "run.json").read_text())["labels"]
    label_kind = {label: kind for kind, labels in run_labels.items() for label in labels}
    cols = ["planted", "packs found", "gain (model, packs missed)", "rows per page", "share true"]
    for rule in ("none", "A", "B"):
        lines, falls = [], []
        for group in IDENTIFIER_GROUPS:
            targets = [p for p in plants if counts_for(group, p)]
            for t in SHOW:
                s = group_stats(apply_filter([r for r in rows_at.get(t, []) if r["kind"] == group], findings, rule), plants_on, targets, found_by_packs, page_count)
                report[f"{rule}/{group}/{t}"] = s
                lines.append((f"{group} @{t}", s["planted"], s["packs_found"], s["gain"], s["rows_per_page"], s["share_true"]))
                falls.append((f"{group} @{t}", ", ".join(f"{k} {v}" for k, v in s["gain_types"].items()) or "–", ", ".join(f"{k} {v}" for k, v in list(s["false_rows_fall_on"].items())[:6]) or "–"))
        title = {"none": "No filter (reference)", "A": "Filter A: rows at or inside a pattern finding left out", "B": "Filter B: A, and rows of a kind both stages find that overlap a finding"}[rule]
        out.append(table(f"{title}, by identifier group", cols, lines))
        out.append(table(f"{title}: the gain by planted type, and what false rows fall on", ["gain by type", "false rows fall on (top 6)"], falls))
        lines = []
        for label in sorted(label for kind in IDENTIFIER_GROUPS for label in run_labels.get(kind, [])):
            for t in SHOW:
                rows = apply_filter([r for r in labels_at.get(t, []) if r["label"] == label], findings, rule)
                kind = label_kind[label]
                targets = [p for p in plants if counts_for(kind, p)]
                s = group_stats(rows, plants_on, targets, found_by_packs, page_count)
                lines.append((f"{label} @{t}", s["planted"], s["packs_found"], s["gain"], s["rows_per_page"], s["share_true"]))
        out.append(table(f"{title}, by label", cols, lines))

    lines = []
    for title, name in (("bare names", args.bare), ("best description", args.best)):
        if not name:
            continue
        shown = rows_of(name, keep, SHOWN)
        for rule in ("none", "A", "B"):
            for join_name, join in (("no join", None), ("J1", J1)):
                values = []
                for t in SHOW:
                    rows = join_rows(apply_filter(shown.get(t, []), findings, rule), texts, join)
                    true = sum(any(counts_for(r["kind"], p) for p in _on(r, plants_on)) for r in rows)
                    values += [_ratio(len(rows), page_count), _ratio(true, len(rows))]
                lines.append((f"{title}, filter {rule}, {join_name}", *values))
    out.append(table("The whole shown set (person, address, organisation, five identifier groups): rows a user faces", [f"{m} @{t}" for t in SHOW for m in ("rows/page", "true")], lines))
    (out_dir() / f"{args.out}.md").write_text("".join(out))
    (out_dir() / f"{args.out}.json").write_text(json.dumps(report, indent=1) + "\n")
    print("".join(out))
    return 0


# Piece 3 ------------------------------------------------------------------------------------

def join(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", nargs="+", required=True, help="the same label set at width 8 and at width 12")
    args = parser.parse_args(argv)
    doc_ids = first_set()
    keep = set(doc_ids)
    docs, plants, pages, public, texts = load_truth_for(doc_ids)
    page_count = sum(meta["pages"] for meta in pages.values())
    addresses_on = by_page([p for p in plants if p["type"] == "address"])
    whole = [p for p in plants if p["type"] == "address" and p["role"] == "full"]
    out = [f"## Piece 3: the address join ({len(whole)} whole addresses)\n\n{command(['join', *argv], args.runs)}"]
    cols = [f"{m} @{t}" for t in SHOW for m in ("one row", "union")]
    cover_lines, score_lines, wrong_lines = [], [], []
    for name in args.runs:
        width = json.loads((data_dir() / "runs" / name / "run.json").read_text())["description"].get("max_width_words", 8)
        rows_at = rows_of(name, keep, ("address",))
        for join_name, rule in (("before", None), ("J1", J1), ("J2", J2)):
            cover, scores_, wrongs = [], [], []
            for t in SHOW:
                rows = join_rows(rows_at.get(t, []), texts, rule)
                index = by_page(rows)
                one = union = 0
                for plant in whole:
                    here = [r for r in index.get((plant["doc"], plant["page"]), ()) if _overlaps(r, plant)]
                    covered = set()
                    for r in here:
                        covered |= set(range(r["start"], r["end"]))
                    one += any(plant["solid"] <= set(range(r["start"], r["end"])) for r in here)
                    union += plant["solid"] <= covered
                cover += [_ratio(one, len(whole)), _ratio(union, len(whole))]
                block = score_block(plants, rows, 0, pages, public, ["address"])["kinds"]["address"]
                scores_ += [block["recall_overlap"], block["precision_overlap"], block["recall_exact"], block["precision_exact"], _ratio(len(rows), page_count)]
                joined = [r for r in rows if r.get("parts", 1) > 1] if rule else rows
                two = sum(len({p["link_id"] for p in addresses_on.get((r["doc"], r["page"]), ()) if _overlaps(r, p)}) > 1 for r in joined)
                stray = 0
                for r in joined:
                    inside = set()
                    for p in addresses_on.get((r["doc"], r["page"]), ()):
                        inside |= set(range(p["start"], p["end"]))
                    text = texts[(r["doc"], r["page"])]
                    stray += any(text[i].isalnum() and i not in inside for i in range(r["start"], r["end"]))
                wrongs += [len(joined), two, stray]
            label = f"width {width}, {join_name}"
            cover_lines.append((label, *cover))
            score_lines.append((label, *scores_))
            wrong_lines.append((label, *wrongs))
    out.append(table("Whole planted addresses fully covered (letters and digits), by one row and by the union of rows", cols, cover_lines))
    out.append(table("Address rows: recall and precision (overlap, exact) and rows per page", [f"{m} @{t}" for t in SHOW for m in ("R ov", "P ov", "R ex", "P ex", "rows/page")], score_lines))
    out.append(table("Wrong joins: joined rows (all rows for 'before'), rows over two planted addresses, rows over a letter or digit of no planted address", [f"{m} @{t}" for t in SHOW for m in ("rows", "two addresses", "non-address text")], wrong_lines))
    (out_dir() / "join.md").write_text("".join(out))
    print("".join(out))
    return 0


# Piece 4 ------------------------------------------------------------------------------------

def identity(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", required=True)
    args = parser.parse_args(argv)
    doc_ids = followup_set()
    keep = set(doc_ids)
    docs, plants, pages, public, texts = load_truth_for(doc_ids)
    page_count = sum(meta["pages"] for meta in pages.values())
    plants_on = by_page(plants)
    groups = ("passport", "licence")
    out = [f"## Piece 4: passports and driving licences ({len(docs)} documents, {page_count} pages)\n\n{command(['identity', *argv], [args.run])}"]
    rows_at = rows_of(args.run, keep, groups)
    labels_at = label_rows_of(args.run, keep, groups)
    targets_of = {g: [p for p in plants if counts_for(g, p)] for g in groups}
    out.append("Planted: " + ", ".join(f"{g} {len(t)} ({', '.join(sorted({p['type'] for p in t}))})" for g, t in targets_of.items()) + ".\n\n")
    roles = sorted({(p.get("role") or "-") for t in targets_of.values() for p in t})
    out.append(f"Plant roles of these: {', '.join(roles)}.\n\n")
    cols = [f"{m} @{t}" for t in SHOW for m in ("R ov", "P ov", "R ex", "P ex")]

    def rp(rows, targets):
        hit = sum(any(_overlaps(r, p) for r in rows if (r["doc"], r["page"]) == (p["doc"], p["page"])) for p in targets)
        ex = sum(any(_exact(r, p) for r in rows if r["doc"] == p["doc"]) for p in targets)
        tr = sum(any(counts_for(r["kind"], p) for p in _on(r, plants_on)) for r in rows)
        te = sum(any(counts_for(r["kind"], p) and _exact(r, p) for p in _on(r, plants_on)) for r in rows)
        return [_ratio(hit, len(targets)), _ratio(tr, len(rows)), _ratio(ex, len(targets)), _ratio(te, len(rows))]

    lines = []
    for g in groups:
        for country in ("all", "US", "IN"):
            targets = [p for p in targets_of[g] if country == "all" or p["country"] == country]
            values = []
            for t in SHOW:
                rows = [r for r in rows_at.get(t, []) if r["kind"] == g and (country == "all" or pages[r["doc"]]["country"] == country)]
                values += rp(rows, targets)
            lines.append((f"{g}, {country} (n={len(targets)})", *values))
        # The plants carry no role for this; the page text says it. "Label beside": the value's own
        # line holds text before it ("Passport No. K1234567"). Otherwise the value stands alone on
        # its line, under a column or after a document-type cell ("U.S. Passport" on the line before).
        for beside in (True, False):
            targets = [p for p in targets_of[g] if beside == bool(texts[(p["doc"], p["page"])][: p["start"]].rsplit("\n", 1)[-1].strip())]
            values = []
            for t in SHOW:
                recall_overlap, _, recall_exact, _ = rp([r for r in rows_at.get(t, []) if r["kind"] == g], targets)
                values += [recall_overlap, None, recall_exact, None]
            lines.append((f"{g}, {'label beside the value' if beside else 'value alone on its line'} (n={len(targets)}), recall only", *values))
    for label in ("passport_number", "drivers_license_number", "license_number"):
        values = []
        for t in SHOW:
            rows = [r for r in labels_at.get(t, []) if r["label"] == label]
            kind = "passport" if label == "passport_number" else "licence"
            values += rp(rows, targets_of[kind])
        lines.append((f"label {label}", *values))
    out.append(table("Passports and licences (R recall, P precision; overlap and exact)", cols, lines))
    (out_dir() / "identity.md").write_text("".join(out))
    print("".join(out))
    print("Then the pattern filter: uv run python -m harness.followup patterns --bare <run> --docs followup --out identity-patterns", file=sys.stderr)
    return 0


def summary(argv: list[str]) -> int:
    folder = out_dir()
    parts = [folder / f"{name}.md" for name in ("checks", "orgs", "orgs-b512", "patterns", "join", "identity", "identity-patterns", "thresholds", "rules")]
    body = "# Follow-up round: tables\n\nAll documents of the first set (106) unless a section says otherwise. Columns are thresholds; none is picked.\n\n"
    body += "".join(path.read_text() + "\n" for path in parts if path.exists())
    missing = [path.name for path in parts if not path.exists()]
    if missing:
        body += "Not made yet: " + ", ".join(missing) + ".\n"
    (folder / "summary.md").write_text(body)
    print(f"wrote {folder / 'summary.md'}")
    return 0


# Per-kind thresholds (owner, 9 December 2026: D38 to D41) ------------------------------------
#
# Fixed before any result was printed:
# - Configuration: run `followup-company-b2048` (int8emb, the 42 trained labels and bare `company`,
#   2,048-token windows, the 106 documents). Every kind's rows come from the rows decoded at 0.1,
#   kept when their score is at least the kind's threshold (valid only if the check below finds
#   that the rows decoded at t are the rows decoded at 0.1 with score >= t, per label).
# - Order: threshold per kind -> filter A (a row at the same place as a pattern finding, or inside
#   one, is left out) -> join J1 for address (a joined row's score is the highest of its parts;
#   the join runs after thresholding, so every part has passed the address threshold).
# - "Share true": rows overlapping a plant their kind counts for, over all rows of the kind.
#   Recall (model): plant occurrences the kind counts for that a kept row of the kind overlaps.
#   Packs: occurrences overlapped by a pattern finding of the plant's own type. Packs or model:
#   either.
# - The rule: for each kind, the lowest threshold of 0.1 ... 0.9 whose share true is at least the
#   floor (a threshold with no rows does not reach it); if none reaches it, 0.9, marked. Floors
#   0.6, 0.7, 0.8. The four default kinds: person, address (J1), company, tax id.
# - Halves: the 106 document ids sorted; positions 1, 3, 5, ... (1-based) are half "odd", the rest
#   half "even". Thresholds chosen by the rule on one half are reported on the other.

DEFAULT_KINDS = ("person", "address", "organisation", "tax-id")
STEPS = [round(0.1 * i, 1) for i in range(1, 10)]
FLOORS = (0.6, 0.7, 0.8)


def kind_name(kind: str) -> str:
    return "company" if kind == "organisation" else kind


def check_monotone(name: str, keep: set[str]) -> dict:
    """Per label: are the rows decoded at t exactly the rows decoded at 0.1 with score >= t?"""
    at: dict[float, dict] = defaultdict(dict)
    with (data_dir() / "runs" / name / "predictions.jsonl").open() as handle:
        for line in handle:
            row = json.loads(line)
            if row["doc"] in keep:
                at[row["threshold"]][(row["doc"], row["page"], row["start"], row["end"], row["label"])] = row["score"]
    base = at[0.1]
    out = {}
    for t in STEPS[1:]:
        expected = {key for key, score in base.items() if score >= t}
        got = set(at[t])
        changed = sum(abs(base.get(key, -1) - score) > 1e-6 for key, score in at[t].items() if key in base)
        near = sum(abs(score - t) < 1e-6 for key, score in base.items())
        out[str(t)] = {"decoded_at_t": len(got), "at_0.1_with_score_ge_t": len(expected), "only_decoded_at_t": len(got - expected), "only_from_0.1": len(expected - got), "score_differs": changed, "scores_equal_to_t": near}
    scores = list(base.values())
    out["ties"] = {"rows_at_0.1": len(scores), "rows_sharing_a_score_with_another_row": len(scores) - len(set(scores))}
    return out


def apply_kind_thresholds(rows: list[dict], thresholds: dict) -> list[dict]:
    return [row for row in rows if row["score"] >= thresholds.get(row["kind"], 9) - 1e-9]


def kind_metrics(rows, kind, plants, plants_on, packs_on, page_count) -> dict:
    mine = [r for r in rows if r["kind"] == kind]
    targets = [p for p in plants if counts_for(kind, p)]
    index = by_page(mine)
    true = sum(any(counts_for(kind, p) for p in _on(r, plants_on)) for r in mine)
    model = packs = either = 0
    for p in targets:
        m = any(_overlaps(r, p) for r in index.get((p["doc"], p["page"]), ()))
        k = any(f["type"] == p["type"] and _overlaps(f, p) for f in packs_on.get((p["doc"], p["page"]), ()))
        model += m
        packs += k
        either += m or k
    return {"planted": len(targets), "recall": _ratio(model, len(targets)), "packs": _ratio(packs, len(targets)), "packs_or_model": _ratio(either, len(targets)),
            "rows": len(mine), "true": true, "share_true": _ratio(true, len(mine)), "rows_per_page": _ratio(len(mine), page_count)}


class Setting:
    """The rows of one run over some documents, ready for any per-kind thresholds."""

    def __init__(self, name: str, doc_ids: list[str], with_patterns: bool = True):
        self.doc_ids, keep = doc_ids, set(doc_ids)
        docs, self.plants, pages, _, self.texts = load_truth_for(doc_ids)
        self.page_count = sum(meta["pages"] for meta in pages.values())
        self.plants_on = by_page(self.plants)
        self.findings = load_patterns(doc_ids, docs) if with_patterns else {}
        self.base = rows_of(name, keep)["0.1"]
        self.labels = label_rows_of(name, keep, tuple(json.loads((data_dir() / "runs" / name / "run.json").read_text())["labels"]))

    def subset(self, doc_ids: list[str]) -> "Setting":
        part = object.__new__(Setting)
        keep = set(doc_ids)
        part.doc_ids, part.texts = doc_ids, self.texts
        part.plants = [p for p in self.plants if p["doc"] in keep]
        part.plants_on = by_page(part.plants)
        part.findings = {k: v for k, v in self.findings.items() if k[0] in keep}
        part.base = [r for r in self.base if r["doc"] in keep]
        part.page_count = len({(d, i) for d in keep for (dd, i) in self.texts if dd == d})
        return part

    def rows(self, thresholds: dict) -> list[dict]:
        return join_rows(apply_filter(apply_kind_thresholds(self.base, thresholds), self.findings, "A"), self.texts, J1)

    def metrics(self, thresholds: dict, kinds) -> dict:
        rows = self.rows(thresholds)
        return {kind: kind_metrics(rows, kind, self.plants, self.plants_on, self.findings, self.page_count) for kind in kinds}

    def pick(self, floor: float, kinds) -> tuple[dict, set]:
        chosen, unreached = {}, set()
        curves = {t: self.metrics({k: t for k in kinds}, kinds) for t in STEPS}
        for kind in kinds:
            reach = [t for t in STEPS if (curves[t][kind]["share_true"] or 0) >= floor and curves[t][kind]["rows"]]
            chosen[kind] = reach[0] if reach else 0.9
            if not reach:
                unreached.add(kind)
        return chosen, unreached

    def together(self, thresholds: dict) -> dict:
        m = self.metrics(thresholds, DEFAULT_KINDS)
        rows = sum(v["rows"] for v in m.values())
        true = sum(v["true"] for v in m.values())
        return {"rows_per_page": _ratio(rows, self.page_count), "share_true": _ratio(true, rows), **{k: m[k] for k in DEFAULT_KINDS}}


def thresholds(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", default="followup-company-b2048")
    parser.add_argument("--identity", default="followup-identity-orgco-b2048")
    args = parser.parse_args(argv)
    doc_ids = sorted(first_set())
    head = f"Made by `uv run python -m harness.followup thresholds {' '.join(argv)}` from `{json.loads((data_dir() / 'runs' / args.run / 'run.json').read_text())['command']}`; filter A; J1 for address.\n\n"
    out = [f"# Per-kind thresholds\n\n{head}"]
    check = check_monotone(args.run, set(doc_ids))
    out.append(table("Check: rows decoded at t against rows decoded at 0.1 with score >= t (per label, the 106 documents)", ["decoded at t", "0.1 and score >= t", "only at t", "only from 0.1", "score differs", "scores equal to t at 0.1"],
                     [(t, *v.values()) for t, v in check.items() if t != "ties"]))
    out.append(f"Ties: {check['ties']['rows_sharing_a_score_with_another_row']} of {check['ties']['rows_at_0.1']} rows at 0.1 share their score with another row.\n\n")
    full = Setting(args.run, doc_ids)
    kinds = [k for k in json.loads((data_dir() / "runs" / args.run / "run.json").read_text())["labels"] if any(counts_for(k, p) for p in full.plants) or k in ("passport", "licence")]
    curves = {t: full.metrics({k: t for k in kinds}, kinds) for t in STEPS}
    lines = []
    for kind in kinds:
        packs = any(counts_for(kind, p) and p["type"] in PATTERN_PACKS for p in full.plants)
        for metric, name in (("recall", "recall (model)"), ("packs_or_model", "recall (packs or model)"), ("share_true", "share true"), ("rows_per_page", "rows per page")):
            if metric == "packs_or_model" and not packs:
                continue
            lines.append((f"{kind_name(kind)} (n={curves[0.5][kind]['planted']}) {name}", *[curves[t][kind][metric] for t in STEPS]))
        if packs:
            lines.append((f"{kind_name(kind)} recall (packs alone)", curves[0.5][kind]["packs"], *[None] * 8))
    out.append(table("1. Every kind, at one threshold for all, after filter A (address with J1)", [str(t) for t in STEPS], lines))
    ident = Setting(args.identity, followup_set())
    icurves = {t: ident.metrics({k: t for k in ("passport", "licence")}, ("passport", "licence")) for t in STEPS}
    lines = [(f"{k} (n={icurves[0.5][k]['planted']}) {name}", *[icurves[t][k][m] for t in STEPS]) for k in ("passport", "licence")
             for m, name in (("recall", "recall (model)"), ("packs_or_model", "recall (packs or model)"), ("share_true", "share true"), ("rows_per_page", "rows per page"))]
    lines += [(f"{k} recall (packs alone)", icurves[0.5][k]["packs"], *[None] * 8) for k in ("passport", "licence")]
    out.append(table(f"1b. Passport and licence on the six identity documents, from `{args.identity}` (asked with organization AND company, not company alone), after filter A", [str(t) for t in STEPS], lines))

    single = full.together({k: 0.5 for k in DEFAULT_KINDS})
    picks = {}
    lines, together = [], []
    for floor in FLOORS:
        chosen, unreached = full.pick(floor, kinds)
        picks[floor] = chosen
        lines.append((f"floor {floor}", *[f"{chosen[k]}{'*' if k in unreached else ''}" for k in kinds]))
    out.append(table("2. Threshold per kind by the rule (* : the floor was never reached; 0.9 is used)", [kind_name(k) for k in kinds], lines))
    cols = ["rows/page", "share true", "person R", "address R", "company R", "tax id R", "tax id R (packs or model)"]
    row = lambda label, m: (label, m["rows_per_page"], m["share_true"], m["person"]["recall"], m["address"]["recall"], m["organisation"]["recall"], m["tax-id"]["recall"], m["tax-id"]["packs_or_model"])  # noqa: E731
    together = [row("one threshold, 0.5", single)] + [row(f"floor {f}: " + ", ".join(f"{kind_name(k)} {picks[f][k]}" for k in DEFAULT_KINDS), full.together(picks[f])) for f in FLOORS]
    out.append(table("2b. The four default kinds together (person, address with J1, company, tax id)", cols, together))
    lines = []
    for f in [None, *FLOORS]:
        m = full.metrics({k: (0.5 if f is None else picks[f][k]) for k in DEFAULT_KINDS}, DEFAULT_KINDS)
        lines += [(f"{'0.5' if f is None else f'floor {f}'}: {kind_name(k)}", m[k]["rows_per_page"], m[k]["share_true"], m[k]["recall"]) for k in DEFAULT_KINDS]
    out.append(table("2c. Each default kind at its threshold", ["rows/page", "share true", "recall (model)"], lines))

    label_rows = apply_filter(full.labels["0.5"], full.findings, "A")
    lines = []
    for kind in json.loads((data_dir() / "runs" / args.run / "run.json").read_text())["labels"].items():
        for label in kind[1]:
            mine = [r for r in label_rows if r["label"] == label]
            true = sum(any(counts_for(kind[0], p) for p in _on(r, full.plants_on)) for r in mine)
            lines.append((f"{kind_name(kind[0])}: {label}", len(mine), _ratio(true, len(mine)), _ratio(len(mine), full.page_count)))
    out.append(table("3. Per label at 0.5, after filter A, before the join", ["rows", "share true", "rows per page"], lines))

    odd, even = doc_ids[0::2], doc_ids[1::2]
    halves = {"odd": full.subset(odd), "even": full.subset(even)}
    lines, scores = [], []
    for floor in FLOORS:
        chosen = {h: halves[h].pick(floor, DEFAULT_KINDS)[0] for h in halves}
        lines.append((f"floor {floor}", *[f"{kind_name(k)} {picks[floor][k]} / {chosen['odd'][k]} / {chosen['even'][k]}" for k in DEFAULT_KINDS]))
        for pick_on, report_on in (("odd", "even"), ("even", "odd")):
            m = halves[report_on].together(chosen[pick_on])
            own = halves[report_on].together(picks[floor])
            scores.append(row(f"floor {floor}: chosen on {pick_on}, reported on {report_on}", m))
            scores.append(row(f"floor {floor}: full-set thresholds, reported on {report_on}", own))
    out.append(table("4. Thresholds: full set / chosen on odd half / chosen on even half (53 documents each; not a test split: same kinds of document from the same generator)", [kind_name(k) for k in DEFAULT_KINDS], lines))
    out.append(table("4b. The four default kinds on one half with thresholds chosen on the other", cols, scores))
    exceptions = sum(v["only_decoded_at_t"] + v["only_from_0.1"] for t, v in check.items() if t != "ties")
    out.append(
        "**5. Where a per-kind threshold goes.** "
        f"The check above finds {exceptions} exception(s): the rows the library decodes at t are its rows at 0.1 with score >= t, per label, "
        "because its overlap removal is per label and greedy by score. So the threshold can be applied after the library's decoding "
        "(decode once at the lowest threshold of any kind, then drop each row below its kind's threshold), and it does not matter whether the labels "
        "of one kind share a threshold, since no label's removal looks at another label. "
        "The threshold must come before the address join: the join gives a joined row the highest score of its parts, so joining first would let "
        "parts below the address threshold ride on one part above it.\n"
    )
    (out_dir() / "thresholds.md").write_text("".join(out))
    (out_dir() / "thresholds.json").write_text(json.dumps({"check": check, "picks": {str(f): p for f, p in picks.items()}}, indent=1) + "\n")
    print("".join(out))
    return 0


def rules(argv: list[str]) -> int:
    from .rules import run

    return run(argv)


def main(argv: list[str]) -> int:
    commands = {"rules": rules, "orgs": orgs, "patterns": patterns, "join": join, "identity": identity, "summary": summary, "thresholds": thresholds}
    if not argv or argv[0] not in commands:
        sys.exit(f"usage: python -m harness.followup {{{','.join(commands)}}} ...")
    return commands[argv[0]](argv[1:])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
