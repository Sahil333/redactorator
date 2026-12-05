"""Score a run against the plants.

    uv run python -m harness.score <run name>       # reads runs/<run name>/, writes scores.json and tables.md

Definitions, used everywhere below:

- **Plant**: one located occurrence of a planted value (`plants/<id>.located.json`): its page,
  offsets, type and tags.
- **Kind**: what a model label is scored as (`harness/kinds.py`). A kind counts for some plant
  types (a tax id label for SSN, EIN, PAN, ...), and `relative-name` only for persons whose role
  is a relative.
- **Row**: one distinct (document, page, start, end, kind) the model returned at a threshold,
  with the best score among the labels of that kind that returned it. Two labels of one kind on
  the same characters (`person` and `full_name`) are one row, as a user would see one finding; the
  same characters as two kinds are two rows. Rows are what a user would face with rows unticked.
- **True row**: a row that overlaps (shares at least one character with) a plant its kind counts
  for. **Exact**: same start and end.
- **Recall of a kind**: the share of the plants it counts for that a row of that kind overlaps
  (exact: matches exactly). **Recall of a plant type**: the same, by a row of any kind that counts
  for the plant ("right kind"); "any label" accepts a row of any kind at all.
- **Value found**: a distinct (document, type, value) is found when at least one of its
  occurrences is.
- **Address in parts**: for each address plant, the share of its non-space characters covered
  by the union of address rows, and whether all are covered. Only letters and digits count, so
  the space, comma or line end between two parts need not be covered.
- **Confusion**: a row that is not true and overlaps a plant of another type, counted per
  (row kind, plant type). A row overlapping nothing planted is counted as "nothing planted".
- **Organisation precision ignoring public bodies**: organisation rows that are not true and
  fall on a printed name from `PUBLIC_BODIES` (matched in the page text, any case) are left out.

Every number is given for all documents at every threshold of the run; when the set holds
glyph-coded documents (Form 15G), the scores by kind are given again without them and for them alone. Nothing is tuned here.
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict

from .kinds import HEADLINE, KINDS, PATTERN_PACKS, counts_for
from .load import data_dir, load_docs

MIN_OCCURRENCES = 10
PUBLIC_BODIES = (
    "Internal Revenue Service",
    "Department of the Treasury",
    "Social Security Administration",
    "Income Tax Department",
    "Income-tax Department",
    "Government of India",
    "Ministry of Finance",
    "Central Board of Direct Taxes",
    "Goods and Services Tax Network",
    "Centers for Medicare & Medicaid Services",
    "Health Insurance Marketplace",
)
REPLACEMENT = "�"


def _overlaps(a: dict, b: dict) -> bool:
    return a["start"] < b["end"] and b["start"] < a["end"]


def _segments(row: dict) -> list[dict]:
    """A row's places: its own, and with carried lines also the part on the page before."""
    return [row, *row.get("also", ())]


def _on(row: dict, places: dict) -> list:
    """The plants (or other places) of `places` by (doc, page) that some segment of the row overlaps."""
    return [item for segment in _segments(row) for item in places.get((row["doc"], segment["page"]), ()) if _overlaps(segment, item)]


def _exact(row: dict, plant: dict) -> bool:
    return any(segment["page"] == plant["page"] and segment["start"] == plant["start"] and segment["end"] == plant["end"] for segment in _segments(row))


def _ratio(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


def _page_text(page: dict) -> str:
    chars = page.get("chars") or list(page["text"])
    return "".join(char if len(char) == 1 else REPLACEMENT for char in chars)


def load_truth(docs: list[dict]) -> tuple[list[dict], dict, dict]:
    plants, pages, public = [], {}, defaultdict(list)
    patterns = [re.compile(r"\s+".join(map(re.escape, name.split())), re.IGNORECASE) for name in PUBLIC_BODIES]
    for doc in docs:
        located = doc["located"]
        meta = {"doc": doc["doc_id"], "country": located["country"], "doc_kind": located["kind"], "glyph_coded": bool(located.get("glyph_coded"))}
        pages[doc["doc_id"]] = {**meta, "pages": len(doc["text"]["pages"])}
        for plant in located["plants"]:
            plants.append({**meta, **{key: plant.get(key) for key in ("type", "value", "page", "start", "end", "role", "origin", "org_kind", "read_spaced", "link_id")}})
        for index, page in enumerate(doc["text"]["pages"]):
            text = _page_text(page)
            for pattern in patterns:
                public[(doc["doc_id"], index)] += [{"start": m.start(), "end": m.end()} for m in pattern.finditer(text)]
    return plants, pages, public


def load_rows(folder) -> tuple[dict, dict]:
    """threshold -> list of rows (distinct doc, page, start, end, kind; best score), and threshold -> label spans."""
    best: dict[float, dict] = defaultdict(dict)
    spans: dict[float, int] = defaultdict(int)
    with (folder / "predictions.jsonl").open() as handle:
        for line in handle:
            row = json.loads(line)
            threshold = row["threshold"]
            spans[threshold] += 1
            key = (row["doc"], row["page"], row["start"], row["end"], row["kind"])
            if key not in best[threshold] or best[threshold][key]["score"] < row["score"]:
                best[threshold][key] = {key_: row[key_] for key_ in ("doc", "page", "start", "end", "kind", "score", "label")}
                if row.get("also"):
                    best[threshold][key]["also"] = [{"page": row["also"]["page"], "start": row["also"]["start"], "end": row["also"]["end"]}]
    return {threshold: list(rows.values()) for threshold, rows in best.items()}, dict(spans)


class Index:
    """Rows of one threshold by (doc, page), for overlap look-ups."""

    def __init__(self, rows: list[dict]):
        self.by_page: dict[tuple, list[dict]] = defaultdict(list)
        for row in rows:
            for segment in _segments(row):
                self.by_page[(row["doc"], segment["page"])].append({**segment, "kind": row["kind"]})

    def on(self, plant: dict, kinds: set[str] | None) -> tuple[bool, bool]:
        """(some row of these kinds overlaps the plant, some matches it exactly). None = any kind."""
        overlap = exact = False
        for row in self.by_page.get((plant["doc"], plant["page"]), ()):
            if (kinds is None or row["kind"] in kinds) and _overlaps(row, plant):
                overlap = True
                if row["start"] == plant["start"] and row["end"] == plant["end"]:
                    exact = True
                    break
        return overlap, exact


def _recall(plants: list[dict], index: Index, kinds_of) -> dict:
    """kinds_of(plant) -> the kinds whose rows count for it (empty: unscorable here, left out)."""
    n = hits = exact = 0
    values: dict[tuple, list[bool]] = {}
    for plant in plants:
        kinds = kinds_of(plant)
        if kinds is not None and not kinds:
            continue
        overlap, same = index.on(plant, kinds)
        n += 1
        hits += overlap
        exact += same
        found = values.setdefault((plant["doc"], plant["type"], plant["value"]), [False, False])
        found[0] |= overlap
        found[1] |= same
    return {
        "n": n,
        "recall_overlap": _ratio(hits, n),
        "recall_exact": _ratio(exact, n),
        "values": len(values),
        "values_found": _ratio(sum(found[0] for found in values.values()), len(values)),
        "values_found_exact": _ratio(sum(found[1] for found in values.values()), len(values)),
    }


def _precision(rows: list[dict], plants_on: dict) -> dict:
    true = exact = 0
    for row in rows:
        targets = [plant for plant in _on(row, plants_on) if counts_for(row["kind"], plant)]
        true += bool(targets)
        exact += any(_exact(row, plant) for plant in targets)
    return {"rows": len(rows), "precision_overlap": _ratio(true, len(rows)), "precision_exact": _ratio(exact, len(rows))}


def _group(items: list[dict], key) -> dict:
    groups = defaultdict(list)
    for item in items:
        groups[key(item)].append(item)
    return dict(sorted(groups.items(), key=lambda pair: str(pair[0])))


def score_block(plants: list[dict], rows: list[dict], label_spans: int, pages: dict, public: dict, active: list[str]) -> dict:
    index = Index(rows)
    plants_on = _group(plants, lambda plant: (plant["doc"], plant["page"]))
    page_count = sum(meta["pages"] for meta in pages.values())
    right_kinds = lambda plant: {kind for kind in active if counts_for(kind, plant)}  # noqa: E731
    block: dict = {"pages": page_count, "kinds": {}, "types": {}}

    rows_by_kind = _group(rows, lambda row: row["kind"])
    for kind in active:
        targets = [plant for plant in plants if counts_for(kind, plant)]
        kind_rows = rows_by_kind.get(kind, [])
        entry = {**_recall(targets, index, lambda _: {kind}), **_precision(kind_rows, plants_on), "rows_per_page": _ratio(len(kind_rows), page_count)}
        for name, key in (("by_country", "country"), ("by_doc_kind", "doc_kind")):
            entry[name] = {}
            row_groups = _group(kind_rows, lambda row: pages[row["doc"]][key])
            for group, members in _group(targets, lambda plant: plant[key]).items():
                entry[name][group] = {**_recall(members, index, lambda _: {kind}), **_precision(row_groups.get(group, []), plants_on)}
            for group, members in row_groups.items():
                entry[name].setdefault(group, {"n": 0, **_precision(members, plants_on)})
        block["kinds"][kind] = entry

    for plant_type, members in _group(plants, lambda plant: plant["type"]).items():
        entry = {**_recall(members, index, right_kinds), "occurrences": len(members), "kinds": sorted({kind for plant in members for kind in right_kinds(plant)}), "pattern_packs": plant_type in PATTERN_PACKS}
        any_label = _recall(members, index, lambda _: None)
        entry["recall_any_label"] = any_label["recall_overlap"]
        entry["values_found_any_label"] = any_label["values_found"]
        for name, key in (("by_country", "country"), ("by_doc_kind", "doc_kind")):
            entry[name] = {group: _recall(group_members, index, right_kinds) for group, group_members in _group(members, lambda plant: plant[key]).items()}
        spaced = [plant for plant in members if plant["read_spaced"]]
        if spaced:
            entry["read_spaced"] = _recall(spaced, index, right_kinds)
        block["types"][plant_type] = entry

    persons = [plant for plant in plants if plant["type"] == "person"]
    person_kind = (lambda _: {"person"}) if "person" in active else (lambda _: set())
    block["person_by_origin"] = {group: _recall(members, index, person_kind) for group, members in _group(persons, lambda plant: plant["origin"]).items()}
    block["person_by_role"] = {group: _recall(members, index, person_kind) for group, members in _group(persons, lambda plant: plant["role"]).items()}
    block["person_without_narration_cut"] = _recall([plant for plant in persons if plant["role"] != "narration-cut"], index, person_kind)
    orgs = [plant for plant in plants if plant["type"] == "organisation"]
    org_kind = (lambda _: {"organisation"}) if "organisation" in active else (lambda _: set())
    block["organisation_by_kind"] = {group: _recall(members, index, org_kind) for group, members in _group(orgs, lambda plant: plant["org_kind"]).items()}

    addresses = [plant for plant in plants if plant["type"] == "address"]
    address_kind = (lambda _: {"address"}) if "address" in active else (lambda _: set())
    block["address_all"] = _recall(addresses, index, address_kind)
    block["address_without_state_country"] = _recall([plant for plant in addresses if plant["role"] not in ("part:state", "part:country")], index, address_kind)
    block["address_by_role"] = {group: _recall(members, index, address_kind) for group, members in _group(addresses, lambda plant: plant["role"]).items()}
    if "address" in active:
        block["address_in_parts"] = {}
        for group, members in {"all": addresses, **_group(addresses, lambda plant: plant["role"])}.items():
            shares = []
            for plant in members:
                covered = set()
                for row in index.by_page.get((plant["doc"], plant["page"]), ()):
                    if row["kind"] == "address" and _overlaps(row, plant):
                        covered.update(range(max(row["start"], plant["start"]), min(row["end"], plant["end"])))
                shares.append((len(covered & plant["solid"]) / len(plant["solid"])) if plant["solid"] else 0.0)
            block["address_in_parts"][group] = {"n": len(shares), "mean_covered": _ratio(sum(shares), len(shares)) if shares else None, "fully_covered": _ratio(sum(share == 1.0 for share in shares), len(shares))}

    if "organisation" in active:
        org_rows = rows_by_kind.get("organisation", [])
        strict = _precision(org_rows, plants_on)
        kept, ignored = [], 0
        for row in org_rows:
            true = any(counts_for("organisation", plant) for plant in _on(row, plants_on))
            if not true and _on(row, public):
                ignored += 1
            else:
                kept.append(row)
        block["organisation_precision"] = {"strict": strict, "ignoring_public_bodies": {**_precision(kept, plants_on), "ignored": ignored}}

    confusions: dict[str, int] = defaultdict(int)
    true_rows = 0
    for row in rows:
        here = _on(row, plants_on)
        if any(counts_for(row["kind"], plant) for plant in here):
            true_rows += 1
            continue
        if not here:
            confusions[f"{row['kind']} -> nothing planted"] += 1
        for plant_type in sorted({plant["type"] for plant in here}):
            confusions[f"{row['kind']} -> {plant_type}"] += 1
    block["confusions"] = dict(sorted(confusions.items()))
    block["rows"] = {"label_spans": label_spans, "rows": len(rows), "rows_per_page": _ratio(len(rows), page_count), "true": true_rows, "share_true": _ratio(true_rows, len(rows))}
    return block


def score_run(name: str) -> dict:
    folder = data_dir() / "runs" / name
    run = json.loads((folder / "run.json").read_text())
    docs = load_docs(run["documents"])
    plants, pages, public = load_truth(docs)
    for plant in plants:
        text = _page_text(next(doc for doc in docs if doc["doc_id"] == plant["doc"])["text"]["pages"][plant["page"]])
        plant["solid"] = {offset for offset in range(plant["start"], plant["end"]) if text[offset].isalnum()}
    rows_at, spans_at = load_rows(folder)
    active = list(run["labels"])
    subsets = {"all": lambda doc: True}
    if any(meta["glyph_coded"] for meta in pages.values()):
        subsets["without-glyph-coded"] = lambda doc: not pages[doc]["glyph_coded"]
        subsets["glyph-coded"] = lambda doc: pages[doc]["glyph_coded"]
    scores = {"run": name, "thresholds": run["thresholds"], "labels": run["labels"], "untrained_labels": run["untrained_labels"], "subsets": {}}
    for subset, keep in subsets.items():
        sub_plants = [plant for plant in plants if keep(plant["doc"])]
        sub_pages = {doc: meta for doc, meta in pages.items() if keep(doc)}
        scores["subsets"][subset] = {"documents": len(sub_pages), "plants": len(sub_plants), "by_threshold": {}}
        for threshold in run["thresholds"]:
            rows = [row for row in rows_at.get(threshold, []) if keep(row["doc"])]
            spans = spans_at.get(threshold, 0) if subset == "all" else None
            scores["subsets"][subset]["by_threshold"][str(threshold)] = score_block(sub_plants, rows, spans, sub_pages, public, active)
    for plant in plants:
        plant.pop("solid")
    counts = defaultdict(int)
    for plant in plants:
        counts[plant["type"]] += 1
    scores["occurrences_by_type"] = dict(sorted(counts.items()))
    scores["too_rare"] = {plant_type: count for plant_type, count in sorted(counts.items()) if count < MIN_OCCURRENCES}
    return scores


# Tables ---------------------------------------------------------------------------------------

def _cell(value) -> str:
    return "–" if value is None else (f"{value:.2f}" if isinstance(value, float) else str(value))


def _curve(title: str, rows: list[tuple[str, list]], thresholds: list, note: str = "") -> str:
    head = "| | " + " | ".join(str(t) for t in thresholds) + " |\n|---|" + "---:|" * len(thresholds) + "\n"
    body = "".join(f"| {label} | " + " | ".join(_cell(v) for v in values) + " |\n" for label, values in rows)
    return f"**{title}**{(' ' + note) if note else ''}\n\n{head}{body}\n"


def write_tables(scores: dict, run: dict) -> str:
    thresholds = scores["thresholds"]
    keys = [str(t) for t in thresholds]
    untrained = set(scores["untrained_labels"])
    counts = scores["occurrences_by_type"]
    out = [f"# {scores['run']}\n", f"`{run['command']}`, {run['date']}. Device {run['description'].get('device')}, {run['description'].get('dtype')}; "
           f"{run['counts']['documents']} documents, {run['counts']['pages']} pages, {run['counts']['windows']} windows, {run['counts']['text_tokens']} text tokens, "
           f"prompt {run['counts']['prompt_tokens']} tokens. Thresholds are decoded by the model's library; none is picked.\n"]
    out.append("## Labels and what they count for\n\n| Kind | Labels in this run | Trained | Counts for plant types (occurrences in the set) |\n|---|---|---|---|\n")
    for kind, labels in run["labels"].items():
        types, roles = KINDS[kind]
        present = ", ".join(f"{t} ({counts[t]})" for t in sorted(types) if t in counts) or "none in the set"
        trained = "no" if all(label in untrained for label in labels) else ("yes" if not any(label in untrained for label in labels) else "mixed")
        out.append(f"| {kind} | {', '.join(labels)} | {trained} | {present}{' — roles ' + ', '.join(sorted(roles)) if roles else ''} |\n")
    out.append("\n")

    for subset, data in scores["subsets"].items():
        by = data["by_threshold"]
        first = by[keys[0]]
        note = "" if subset == "all" else " (only the scores by kind; the breakdowns are given for all documents)"
        out.append(f"## {subset}: {data['documents']} documents, {data['plants']} plants{note}\n\n")
        for section, want_untrained in (("Trained labels", False), ("Untrained labels", True)):
            kinds = [k for k in run["labels"] if all(label in untrained for label in run["labels"][k]) == want_untrained]
            scored = [k for k in kinds if first["kinds"][k]["n"] >= MIN_OCCURRENCES]
            rare = [f"{k} ({first['kinds'][k]['n']})" for k in kinds if first["kinds"][k]["n"] < MIN_OCCURRENCES]
            if not kinds:
                continue
            out.append(f"### {section}, by kind\n\n")
            if rare:
                out.append(f"Too few plants to score (under {MIN_OCCURRENCES}): {', '.join(rare)}. Their rows still count in precision below.\n\n")
            for metric, title in (("recall_overlap", "Recall, overlap"), ("recall_exact", "Recall, exact"), ("values_found", "Values found at least once, by the right kind"), ("precision_overlap", "Precision, overlap"), ("precision_exact", "Precision, exact"), ("rows_per_page", "Rows per page")):
                if metric.startswith(("precision", "rows")):
                    lines = [(k, [by[t]["kinds"][k][metric] for t in keys]) for k in kinds]
                else:
                    count = "values" if metric == "values_found" else "n"
                    lines = [(f"{k} ({count}={first['kinds'][k][count]})", [by[t]["kinds"][k][metric] for t in keys]) for k in scored]
                out.append(_curve(title, lines, thresholds))
        if subset != "all":
            out.append(_curve("All rows", [("rows per page", [by[t]["rows"]["rows_per_page"] for t in keys]), ("share of rows true", [by[t]["rows"]["share_true"] for t in keys])], thresholds))
            continue

        types = [t for t in first["types"] if first["types"][t]["occurrences"] >= MIN_OCCURRENCES]
        mark = lambda t: f"{t}{' (pattern packs cover this)' if first['types'][t]['pattern_packs'] else ''} n={first['types'][t]['occurrences']}"  # noqa: E731
        out.append("### By plant type (every type with at least 10 occurrences)\n\n")
        for metric, title in (("recall_overlap", "Recall by a label of the right kind, overlap"), ("recall_exact", "Recall by the right kind, exact"), ("recall_any_label", "Recall by any label, overlap"), ("values_found", "Values found at least once, right kind"), ("values_found_any_label", "Values found at least once, any label")):
            out.append(_curve(title, [(mark(t), [by[k]["types"][t][metric] for k in keys]) for t in types], thresholds, "(– : no label in this run counts for the type)"))
        rare = {t: c for t, c in scores["too_rare"].items() if t in first["types"]}
        if rare:
            out.append("Too rare to score: " + ", ".join(f"{t} ({c})" for t, c in rare.items()) + ".\n\n")

        for name, key in (("country", "by_country"), ("document kind", "by_doc_kind")):
            for metric, title in (("recall_overlap", "recall, overlap"), ("precision_overlap", "precision, overlap")):
                lines = []
                for kind in run["labels"]:
                    for group in sorted(first["kinds"][kind][key]):
                        entry = first["kinds"][kind][key][group]
                        if metric.startswith("recall") and entry["n"] < MIN_OCCURRENCES:
                            continue
                        lines.append((f"{kind} / {group} (n={entry['n']})", [by[t]["kinds"][kind][key].get(group, {}).get(metric) for t in keys]))
                out.append(_curve(f"By {name}, {title}", lines, thresholds, "(recall only where n ≥ 10)" if metric.startswith("recall") else ""))
            lines = [(f"{t} / {g} (n={first['types'][t][key][g]['n']})", [by[k]["types"][t][key][g]["recall_overlap"] for k in keys]) for t in types for g in first["types"][t][key] if first["types"][t][key][g]["n"] >= MIN_OCCURRENCES]
            out.append(_curve(f"Plant types by {name}, recall by the right kind, overlap", lines, thresholds))

        def recall_table(title, field, note=""):
            groups = first[field]
            lines = [(f"{g} (n={groups[g]['n']})", [by[t][field][g]["recall_overlap"] for t in keys]) for g in groups]
            out.append(_curve(title, lines, thresholds, note))

        recall_table("Persons by name-origin group, recall overlap", "person_by_origin")
        recall_table("Persons by role (narration-cut apart), recall overlap", "person_by_role")
        out.append(_curve("Persons without narration-cut names, recall", [("overlap", [by[t]["person_without_narration_cut"]["recall_overlap"] for t in keys]), ("exact", [by[t]["person_without_narration_cut"]["recall_exact"] for t in keys])], thresholds))
        recall_table("Organisations by kind, recall overlap", "organisation_by_kind")
        out.append(_curve("Addresses, recall three ways (overlap)", [
            (f"all address plants (n={first['address_all']['n']})", [by[t]["address_all"]["recall_overlap"] for t in keys]),
            (f"without part:state and part:country (n={first['address_without_state_country']['n']})", [by[t]["address_without_state_country"]["recall_overlap"] for t in keys]),
        ] + [(f"role {g} (n={first['address_by_role'][g]['n']})", [by[t]["address_by_role"][g]["recall_overlap"] for t in keys]) for g in first["address_by_role"]], thresholds))
        out.append(_curve("Addresses, whole-occurrence exact match", [(f"role {g}", [by[t]["address_by_role"][g]["recall_exact"] for t in keys]) for g in first["address_by_role"]], thresholds))
        if "address_in_parts" in first:
            parts = first["address_in_parts"]
            out.append(_curve("Addresses found in parts: mean share of each occurrence's characters covered by address rows", [(f"{g} (n={parts[g]['n']})", [by[t]["address_in_parts"][g]["mean_covered"] for t in keys]) for g in parts], thresholds))
            out.append(_curve("Addresses found in parts: share of occurrences fully covered", [(f"{g} (n={parts[g]['n']})", [by[t]["address_in_parts"][g]["fully_covered"] for t in keys]) for g in parts], thresholds))
        if "organisation_precision" in first:
            out.append(_curve("Organisation precision two ways (overlap)", [
                ("strict", [by[t]["organisation_precision"]["strict"]["precision_overlap"] for t in keys]),
                ("ignoring rows on a printed public body", [by[t]["organisation_precision"]["ignoring_public_bodies"]["precision_overlap"] for t in keys]),
                ("rows ignored", [by[t]["organisation_precision"]["ignoring_public_bodies"]["ignored"] for t in keys]),
            ], thresholds))
        spaced = [t for t in first["types"] if "read_spaced" in first["types"][t]]
        if spaced:
            out.append(_curve("Plants read with gaps (one character to a box), recall by the right kind, overlap", [(f"{t} (n={first['types'][t]['read_spaced']['n']})", [by[k]["types"][t]["read_spaced"]["recall_overlap"] for k in keys]) for t in spaced], thresholds))
        pairs = sorted({pair for t in keys for pair in by[t]["confusions"]})
        out.append(_curve("Rows that are not true, by what they fall on (row kind -> plant type)", [(pair, [by[t]["confusions"].get(pair, 0) for t in keys]) for pair in pairs], thresholds))
        out.append(_curve("All rows", [
            ("label spans the model returned", [by[t]["rows"]["label_spans"] for t in keys]),
            ("rows", [by[t]["rows"]["rows"] for t in keys]),
            (f"rows per page ({first['pages']} pages)", [by[t]["rows"]["rows_per_page"] for t in keys]),
            ("share of rows true", [by[t]["rows"]["share_true"] for t in keys]),
        ], thresholds))
    return "".join(out)


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        sys.exit("usage: python -m harness.score <run name>")
    folder = data_dir() / "runs" / argv[0]
    scores = score_run(argv[0])
    run = json.loads((folder / "run.json").read_text())
    (folder / "scores.json").write_text(json.dumps(scores, indent=1, ensure_ascii=False) + "\n")
    (folder / "tables.md").write_text(write_tables(scores, run))
    headline = scores["subsets"]["all"]["by_threshold"]
    for kind in HEADLINE:
        if kind in run["labels"]:
            print(kind, " ".join(f"{t}:R{_cell(headline[str(t)]['kinds'][kind]['recall_overlap'])}/P{_cell(headline[str(t)]['kinds'][kind]['precision_overlap'])}" for t in scores["thresholds"]))
    print(f"wrote {folder / 'scores.json'} and tables.md")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
