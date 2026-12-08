"""The owner's rules for the model stage (D42, D43, D46, D51, D61, D65, D69), measured on stored
predictions. Run through `python -m harness.followup rules`. Fixed in code before any result was
printed; harness/README.md ("Rules of D42 to D71") says the same.

**Label map (D65).** label -> kind below. The secrets labels and `sensitive_date`,
`document_date`, `expiration_date`, `transaction_date` are asked and never make a row.

**Order** (`pipeline`), per document:
 1. kinds on: only the kinds asked for;
 2. threshold: a row (distinct page, start, end, kind; the best score of its labels) is kept when
    that score is at least its kind's threshold; the labels kept on it are those at or above it;
 3. pattern rules: filter A (a row at the same place as a pattern finding, or inside one), then
    "the pattern stage owns the value" (D46): a row whose value has the same key as a value a
    pattern finding holds anywhere in the document is left out at every place;
 4. nested rows (D61): a row inside a longer row of the same kind on the same page is left out;
 5. the address join J1 (followup.py): inside one page only, since rows are grouped by page and a
    page's text never holds another page's characters; a joined row's score is the highest of its
    parts and its labels the union of theirs;
 6. the `country` rule (D43): an address row of one part whose only label is `country` is left out.
 Bands (D69) are read off the rows that remain. Steps 3 and 4 sit between the threshold and the
 join of the brief's order. `order_check` runs other orders and reports any count that changes.

**Same value (D46)** mirrors `engine/model/match.ts`: `key_of` folds case and NFKC, collapses each
run of spaces to one space, drops the joiners (white space, - . U+2010 to U+2015, U+2212) between
two digits on one line, keeps other joiners, trims every character that is not a letter or a digit
from both ends (a bracket at an end stays when its partner is inside); `find_all` finds a key on
word boundaries inside one page. A row's key is the key of its text; the pattern values' keys are
the keys of the findings' texts.

**Bands (D69)**, per kind, on a 0.05 grid from the kind's threshold to 1.0: the strong cut is the
lowest grid score at which at least 95% of the rows at or above it are true, with at least 10 such
rows; the weak cut is the lowest grid score at which at least 80% of the rows at or above it are
true, with at least 10 such rows. Strong: score >= strong cut; weak: score < weak cut; medium:
between. No strong cut: no strong band. Weak cut at the threshold: no weak band. A band with fewer
than 10 rows is reported as too small. A joined address row is banded by its score, the highest of
its parts.

**Off-by-default thresholds:** the lowest of 0.5 ... 0.9 at which at least 70% of the kind's rows
left after every rule are true (a threshold with no row does not reach it); else 0.9, marked.

**Halves:** the 106 ids sorted; 1-based odd positions and even positions, 53 each.
"""

from __future__ import annotations

import json
import re
import statistics
import unicodedata
from collections import defaultdict

from .followup import J1, by_page, first_set, followup_set, kind_name, load_patterns, load_truth_for, out_dir, table
from .kinds import counts_for
from .load import data_dir
from .score import _cell, _on, _overlaps, _ratio

LABEL_MAP = {
    **{label: "person" for label in ("person", "full_name", "first_name", "middle_name", "last_name")},
    **{label: "address" for label in ("address", "street_address", "city", "state_or_region", "postal_code", "country")},
    "company": "organisation",
    "tax_id": "tax-id", "tax_number": "tax-id",
    "government_id": "government-id", "national_id_number": "government-id",
    "passport_number": "passport",
    "drivers_license_number": "licence", "license_number": "licence",
    **{label: "financial-account" for label in ("bank_account", "account_number", "iban", "routing_number")},
    **{label: "payment-card" for label in ("payment_card", "card_number", "card_expiry", "card_cvv")},
    "date_of_birth": "date-of-birth",
    "email": "email",
    "phone_number": "phone",
    "ip_address": "ip-address",
    **{label: "account-id" for label in ("username", "account_id", "sensitive_account_id")},
}
DEFAULT = {"person": 0.5, "address": 0.5, "organisation": 0.7, "tax-id": 0.8}
OFF = ("government-id", "passport", "licence", "financial-account", "payment-card", "date-of-birth", "email", "phone", "ip-address", "account-id")
GRID = [round(0.05 * i, 2) for i in range(1, 21)]


# The app's value matching (engine/model/match.ts), in Python --------------------------------

JOINER_MARKS = set("-.−") | {chr(c) for c in range(0x2010, 0x2016)}
is_space = lambda c: c.strip() == ""  # noqa: E731
is_joiner = lambda c: is_space(c) or c in JOINER_MARKS  # noqa: E731
is_digit = lambda c: c is not None and unicodedata.category(c) == "Nd"  # noqa: E731
is_word_unit = lambda c: c is not None and unicodedata.category(c)[0] in "LNM"  # noqa: E731
letter_or_digit = lambda c: unicodedata.category(c)[0] in "LN"  # noqa: E731
CLOSER = {"(": ")", "[": "]", "{": "}"}


def normalise(chars: list[str]) -> tuple[str, list[int]]:
    text, origin, index = [], [], 0
    while index < len(chars):
        end = index
        while end < len(chars) and is_joiner(chars[end]):
            end += 1
        if end == index:
            for unit in unicodedata.normalize("NFKC", chars[index]).lower():
                text.append(unit)
                origin.append(index)
            index += 1
            continue
        before = chars[index - 1] if index else None
        after = chars[end] if end < len(chars) else None
        if not (is_digit(before) and is_digit(after) and "\n" not in chars[index:end]):
            for at in range(index, end):
                c = chars[at]
                if not is_space(c):
                    text.append(c)
                    origin.append(at)
                elif not text or text[-1] != " " or origin[-1] < index:
                    text.append(" ")
                    origin.append(at)
        index = end
    return "".join(text), origin


def _partners(points: list[str]) -> dict[int, int]:
    pairs, open_ = {}, []
    for at, c in enumerate(points):
        form = unicodedata.normalize("NFKC", c)
        if form in CLOSER:
            open_.append(at)
        if form not in CLOSER.values():
            continue
        if open_ and CLOSER.get(unicodedata.normalize("NFKC", points[open_[-1]])) == form:
            opener = open_.pop()
            pairs[opener], pairs[at] = at, opener
    return pairs


def key_of(value: str) -> str:
    points = list(normalise(list(value))[0])
    kept = [i for i, c in enumerate(points) if letter_or_digit(c)]
    if not kept:
        return ""
    start, end = kept[0], kept[-1] + 1
    pairs = _partners(points)
    while True:
        inside = [partner for at, partner in pairs.items() if start <= at < end]
        grown = (min([start, *inside]), max([end, *[p + 1 for p in inside]]))
        if grown == (start, end):
            break
        start, end = grown
    return "".join(points[start:end])


def find_all(chars: list[str], key: str) -> list[tuple[int, int]]:
    if not key:
        return []
    text, origin = normalise(chars)
    starts_word, ends_word = is_word_unit(key[0]), is_word_unit(key[-1])
    found, at = [], text.find(key)
    while at != -1:
        end = at + len(key)
        ok = not (starts_word and at > 0 and is_word_unit(text[at - 1])) and not (ends_word and end < len(text) and is_word_unit(text[end]))
        if ok:
            found.append((origin[at], origin[end - 1] + 1))
        at = text.find(key, end if ok else at + 1)
    return found


# Rows -----------------------------------------------------------------------------------------

def label_rows(run: str, keep: set[str]) -> list[dict]:
    """Every label's row decoded at 0.1 (the check found rows at t = rows at 0.1 with score >= t)."""
    best: dict[tuple, dict] = {}
    with (data_dir() / "runs" / run / "predictions.jsonl").open() as handle:
        for line in handle:
            row = json.loads(line)
            if row["threshold"] != 0.1 or row["doc"] not in keep or row["label"] not in LABEL_MAP:
                continue
            key = (row["doc"], row["page"], row["start"], row["end"], row["label"])
            if key not in best or best[key]["score"] < row["score"]:
                best[key] = {k: row[k] for k in ("doc", "page", "start", "end", "label", "score")}
    return list(best.values())


class Context:
    def __init__(self, run: str, doc_ids: list[str]):
        self.doc_ids = doc_ids
        docs, self.plants, pages, _, self.texts = load_truth_for(doc_ids)
        self.pages_of = {doc: meta["pages"] for doc, meta in pages.items()}
        self.page_count = sum(self.pages_of.values())
        self.plants_on = by_page(self.plants)
        self.findings = load_patterns(doc_ids, docs)
        self.chars = {(doc["doc_id"], i): (page.get("chars") or list(page["text"])) for doc in docs for i, page in enumerate(doc["text"]["pages"])}
        self.labels = label_rows(run, set(doc_ids))
        # D46: the keys of every value a pattern finding holds, per document, and where each key sits.
        self.pack_keys: dict[str, set[str]] = defaultdict(set)
        for (doc, page), found in self.findings.items():
            for f in found:
                self.pack_keys[doc].add(key_of("".join(self.chars[(doc, page)][f["start"] : f["end"]])))
        self.pack_keys = {doc: keys - {""} for doc, keys in self.pack_keys.items()}
        self._places: dict[tuple, list] = {}

    def places(self, doc: str, key: str) -> list[tuple[int, int, int]]:
        if (doc, key) not in self._places:
            self._places[(doc, key)] = [(page, *span) for page in range(self.pages_of[doc]) for span in find_all(self.chars[(doc, page)], key)]
        return self._places[(doc, key)]

    def subset(self, doc_ids: list[str]) -> "Context":
        part = object.__new__(Context)
        keep = set(doc_ids)
        part.__dict__.update(self.__dict__)
        part.doc_ids = doc_ids
        part.plants = [p for p in self.plants if p["doc"] in keep]
        part.plants_on = by_page(part.plants)
        part.labels = [r for r in self.labels if r["doc"] in keep]
        part.pages_of = {d: n for d, n in self.pages_of.items() if d in keep}
        part.page_count = sum(part.pages_of.values())
        return part


def kind_rows(ctx: Context, thresholds: dict) -> list[dict]:
    rows: dict[tuple, dict] = {}
    for r in ctx.labels:
        kind = LABEL_MAP[r["label"]]
        if kind not in thresholds or r["score"] < thresholds[kind] - 1e-9:
            continue
        key = (r["doc"], r["page"], r["start"], r["end"], kind)
        row = rows.setdefault(key, {"doc": r["doc"], "page": r["page"], "start": r["start"], "end": r["end"], "kind": kind, "score": 0.0, "labels": set(), "parts": 1})
        row["score"] = max(row["score"], r["score"])
        row["labels"].add(r["label"])
    return list(rows.values())


def filter_a(ctx, rows):
    return [r for r in rows if not any(f["start"] <= r["start"] and r["end"] <= f["end"] for f in ctx.findings.get((r["doc"], r["page"]), ()))]


def owned_value(ctx, rows):
    return [r for r in rows if key_of("".join(ctx.chars[(r["doc"], r["page"])][r["start"] : r["end"]])) not in ctx.pack_keys.get(r["doc"], ())]


def nested(rows, keep_higher=False, stats=None):
    out = []
    groups = by_page(rows)
    for (doc, page), members in groups.items():
        for kind in {r["kind"] for r in members}:
            same = [r for r in members if r["kind"] == kind]
            dropped = set()
            for i, inner in enumerate(same):
                for j, outer in enumerate(same):
                    if i != j and outer["start"] <= inner["start"] and inner["end"] <= outer["end"] and (outer["end"] - outer["start"]) > (inner["end"] - inner["start"]):
                        if stats is not None:
                            stats[kind]["pairs"] += 1
                            stats[kind]["inner_higher"] += inner["score"] > outer["score"]
                        if keep_higher and inner["score"] > outer["score"]:
                            dropped.add(j)
                        else:
                            dropped.add(i)
            out += [r for k, r in enumerate(same) if k not in dropped]
    return out


def join(ctx, rows):
    out = [r for r in rows if r["kind"] != "address"]
    for (doc, page), members in by_page([r for r in rows if r["kind"] == "address"]).items():
        text = ctx.texts[(doc, page)]
        current = None
        for r in sorted(members, key=lambda r: (r["start"], r["end"])):
            if current and (r["start"] <= current["end"] or J1.fullmatch(text[current["end"] : r["start"]])):
                current["end"] = max(current["end"], r["end"])
                current["score"] = max(current["score"], r["score"])
                current["labels"] = current["labels"] | r["labels"]
                current["parts"] += 1
            else:
                if current:
                    out.append(current)
                current = {**r, "labels": set(r["labels"])}
        if current:
            out.append(current)
    return out


def country(rows):
    return [r for r in rows if not (r["kind"] == "address" and r["parts"] == 1 and r["labels"] == {"country"})]


STEPS = {"pattern-A": lambda ctx, rows: filter_a(ctx, rows), "pattern-owned": owned_value, "nested": lambda ctx, rows: nested(rows), "join": join, "country": lambda ctx, rows: country(rows)}
ORDER = ("pattern-A", "pattern-owned", "nested", "join", "country")


def pipeline(ctx, thresholds, steps=ORDER):
    rows = kind_rows(ctx, thresholds)
    for step in steps:
        rows = STEPS[step](ctx, rows)
    return rows


def metrics(ctx, rows, kind) -> dict:
    mine = [r for r in rows if r["kind"] == kind]
    targets = [p for p in ctx.plants if counts_for(kind, p)]
    index = by_page(mine)
    true = sum(any(counts_for(kind, p) for p in _on(r, ctx.plants_on)) for r in mine)
    model = packs = either = 0
    for p in targets:
        m = any(_overlaps(r, p) for r in index.get((p["doc"], p["page"]), ()))
        k = any(f["type"] == p["type"] and _overlaps(f, p) for f in ctx.findings.get((p["doc"], p["page"]), ()))
        model, packs, either = model + m, packs + k, either + (m or k)
    return {"planted": len(targets), "rows": len(mine), "true": true, "rows_per_page": _ratio(len(mine), ctx.page_count), "share_true": _ratio(true, len(mine)),
            "recall": _ratio(model, len(targets)), "packs": _ratio(packs, len(targets)), "packs_or_model": _ratio(either, len(targets))}


def four(ctx, rows) -> list:
    m = {k: metrics(ctx, rows, k) for k in DEFAULT}
    n, true = sum(v["rows"] for v in m.values()), sum(v["true"] for v in m.values())
    return [_ratio(n, ctx.page_count), _ratio(true, n), *[m[k]["recall"] for k in DEFAULT], m["tax-id"]["packs_or_model"]]


FOUR_COLS = ["rows/page", "share true", "person R", "address R", "company R", "tax id R", "tax id R (packs or model)"]


def kind_lines(ctx, rows, label) -> list:
    lines = []
    for k in DEFAULT:
        m = metrics(ctx, rows, k)
        lines.append((f"{label}: {kind_name(k)}", m["rows_per_page"], m["share_true"], m["recall"], m["packs_or_model"] if k == "tax-id" else None))
    lines.append((f"{label}: the four together", *four(ctx, rows)[:2], None, None))
    return lines


def whole_covered(ctx, rows) -> float:
    index = by_page([r for r in rows if r["kind"] == "address"])
    whole = [p for p in ctx.plants if p["type"] == "address" and p["role"] == "full"]
    one = sum(any(p["solid"] <= set(range(r["start"], r["end"])) for r in index.get((p["doc"], p["page"]), ())) for p in whole)
    return _ratio(one, len(whole)), len(whole)


def bands(rows, kind, plants_on, threshold) -> dict:
    mine = sorted((r for r in rows if r["kind"] == kind), key=lambda r: r["score"])
    truth = [any(counts_for(kind, p) for p in _on(r, plants_on)) for r in mine]
    scored = list(zip([r["score"] for r in mine], truth))

    def above(s):
        part = [t for score, t in scored if score >= s - 1e-9]
        return len(part), (sum(part) / len(part) if part else None)

    grid = [g for g in GRID if g >= threshold - 1e-9]
    strong = next((g for g in grid if above(g)[0] >= 10 and above(g)[1] >= 0.95), None)
    weak = next((g for g in grid if above(g)[0] >= 10 and above(g)[1] >= 0.80), None)
    return {"strong_cut": strong, "weak_cut": weak, "rows": len(scored)}


def band_shares(rows, kind, plants_on, cuts) -> dict:
    mine = [r for r in rows if r["kind"] == kind]
    out = {}
    for name in ("strong", "medium", "weak"):
        def inside(score, name=name):
            s, w = cuts["strong_cut"], cuts["weak_cut"]
            if name == "strong":
                return s is not None and score >= s - 1e-9
            if name == "weak":
                return w is None or score < w - 1e-9
            return (w is not None and score >= w - 1e-9) and (s is None or score < s - 1e-9)
        part = [r for r in mine if inside(r["score"])]
        true = sum(any(counts_for(kind, p) for p in _on(r, plants_on)) for r in part)
        out[name] = {"rows": len(part), "share_rows": _ratio(len(part), len(mine)), "share_true": _ratio(true, len(part))}
    return out


def off_threshold(ctx, kind) -> tuple:
    for t in (0.5, 0.6, 0.7, 0.8, 0.9):
        m = metrics(ctx, pipeline(ctx, {kind: t}), kind)
        if m["rows"] and m["share_true"] >= 0.7:
            return t, False, m
    return 0.9, True, metrics(ctx, pipeline(ctx, {kind: 0.9}), kind)


def run(argv: list[str]) -> int:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--run", default="followup-company-b2048")
    parser.add_argument("--identity", default="followup-identity-orgco-b2048")
    args = parser.parse_args(argv)
    head = f"Made by `uv run python -m harness.followup rules {' '.join(argv)}` from `{json.loads((data_dir() / 'runs' / args.run / 'run.json').read_text())['command']}` and the stored pattern findings."
    out = [f"# The owner's rules on the stored predictions\n\n{head}\n\n"]
    ctx = Context(args.run, sorted(first_set()))

    # Order check: the same final rows whatever the order of the movable steps?
    final = pipeline(ctx, DEFAULT)
    base_four = four(ctx, final)
    lines = [("the order fixed: " + " > ".join(ORDER), *base_four)]
    for other in (("pattern-A", "pattern-owned", "join", "nested", "country"), ("nested", "pattern-A", "pattern-owned", "join", "country"), ("join", "pattern-A", "pattern-owned", "nested", "country"), ("pattern-A", "pattern-owned", "nested", "country", "join")):
        lines.append((" > ".join(other), *four(ctx, pipeline(ctx, DEFAULT, other))))
    out.append(table("Order check: the four default kinds after every rule, in other orders", FOUR_COLS, lines))

    # 1. Baseline, then each rule added.
    stages = [("1. baseline: thresholds, filter A, join", ("pattern-A", "join")),
              ("2. + country rule", ("pattern-A", "join", "country")),
              ("3. + nested rule", ("pattern-A", "nested", "join", "country")),
              ("4. + pattern owns the value", ORDER)]
    lines = []
    for label, steps in stages:
        lines += kind_lines(ctx, pipeline(ctx, DEFAULT, steps), label)
    out.append(table("Items 1 to 4: person 0.5, address 0.5, company 0.7, tax id 0.8; each rule added in turn", ["rows/page", "share true", "recall", "packs or model"], lines))

    # 2. Country rule on address.
    lines = []
    for label, steps in (("without the country rule", ("pattern-A", "join")), ("with the country rule", ("pattern-A", "join", "country"))):
        rows = pipeline(ctx, DEFAULT, steps)
        m = metrics(ctx, rows, "address")
        covered, n = whole_covered(ctx, rows)
        lines.append((label, m["rows"], m["rows_per_page"], m["share_true"], m["recall"], covered))
    out.append(table(f"Item 2: the country rule on address ({n} whole addresses)", ["address rows", "rows/page", "share true", "recall", "whole addresses covered by one row"], lines))

    # 3. Nested rows.
    before = pipeline(ctx, DEFAULT, ("pattern-A",))
    stats = defaultdict(lambda: {"pairs": 0, "inner_higher": 0})
    after = nested(before, stats=stats)
    alt = nested(before, keep_higher=True)
    lines = []
    for k in DEFAULT:
        b, a, h = (metrics(ctx, x, k) for x in (before, after, alt))
        lost = sum(1 for p in ctx.plants if counts_for(k, p) and any(_overlaps(r, p) for r in before if r["kind"] == k and (r["doc"], r["page"]) == (p["doc"], p["page"]))
                   and not any(_overlaps(r, p) for r in after if r["kind"] == k and (r["doc"], r["page"]) == (p["doc"], p["page"])))
        lost_alt = sum(1 for p in ctx.plants if counts_for(k, p) and any(_overlaps(r, p) for r in before if r["kind"] == k and (r["doc"], r["page"]) == (p["doc"], p["page"]))
                       and not any(_overlaps(r, p) for r in alt if r["kind"] == k and (r["doc"], r["page"]) == (p["doc"], p["page"])))
        lines.append((kind_name(k), b["rows_per_page"], round(b["rows_per_page"] - a["rows_per_page"], 2), lost, stats[k]["pairs"], stats[k]["inner_higher"],
                      a["share_true"], a["recall"], h["rows_per_page"], h["share_true"], h["recall"], lost_alt))
    out.append(table("Item 3: the nested-row rule (after the thresholds and filter A, before the join)",
                     ["rows/page before", "rows/page removed", "plant occurrences that lose their only row", "nested pairs", "pairs where the inner row scores higher",
                      "share true (keep longer)", "recall (keep longer)", "rows/page (keep higher)", "share true (keep higher)", "recall (keep higher)", "occurrences losing their only row (keep higher)"], lines))

    # 4. The pattern stage owns the value.
    a_only = pipeline(ctx, DEFAULT, ("pattern-A",))
    kept_ids = {id(r) for r in owned_value(ctx, a_only)}
    removed = [r for r in a_only if id(r) not in kept_ids]
    lines = []
    for k in DEFAULT:
        mine = [r for r in removed if r["kind"] == k]
        true_new = covered = lost = 0
        for r in mine:
            here = [p for p in _on(r, ctx.plants_on) if counts_for(k, p)]
            unfound = [p for p in here if not any(_overlaps(f, p) for f in ctx.findings.get((p["doc"], p["page"]), ()))]
            if not unfound:
                continue
            true_new += 1
            key = key_of("".join(ctx.chars[(r["doc"], r["page"])][r["start"] : r["end"]]))
            spots = [(s, e) for page, s, e in ctx.places(r["doc"], key) if page == r["page"]]
            ok = all(any(set(range(s, e)) >= p["solid"] for s, e in spots) for p in unfound)
            covered += ok
            lost += not ok
        lines.append((kind_name(k), len(mine), _ratio(len(mine), ctx.page_count), true_new, covered, lost))
    out.append(table("Item 4: rows the wider rule removes beyond filter A", ["rows removed", "per page", "true finds at places the packs did not find", "of those, covered by marking the value's repeats at approval", "of those, not covered (the user loses them)"], lines))

    # 5. All rules: the final table, and per document.
    lines = kind_lines(ctx, final, "all rules")
    out.append(table("Item 5: all rules (thresholds, filter A, pattern owns the value, nested rule, join, country rule)", ["rows/page", "share true", "recall", "packs or model"], lines))
    per_doc = defaultdict(int)
    for r in final:
        if r["kind"] in DEFAULT:
            per_doc[r["doc"]] += 1
    docs = sorted(ctx.pages_of)
    rows_doc = [per_doc[d] for d in docs]
    rows_page = [per_doc[d] / ctx.pages_of[d] for d in docs]
    pages = [ctx.pages_of[d] for d in docs]
    out.append(table("Item 5b: rows of the four default kinds per document", ["median", "lowest", "highest"],
                     [("rows per document", statistics.median(rows_doc), min(rows_doc), max(rows_doc)), ("rows per page, per document", round(statistics.median(rows_page), 2), round(min(rows_page), 2), round(max(rows_page), 2)), ("pages per document", statistics.median(pages), min(pages), max(pages))]))

    # 6. Evidence bands.
    lines = []
    for k in DEFAULT:
        mine = [r for r in final if r["kind"] == k]
        for lo in [x / 10 for x in range(int(DEFAULT[k] * 10), 10)]:
            part = [r for r in mine if lo - 1e-9 <= r["score"] < lo + 0.1 - 1e-9 or (lo >= 0.9 and r["score"] >= lo - 1e-9)]
            true = sum(any(counts_for(k, p) for p in _on(r, ctx.plants_on)) for r in part)
            lines.append((f"{kind_name(k)} {lo:.1f}–{lo + 0.1:.1f}", len(part), _ratio(true, len(part))))
    out.append(table("Item 6: share true by score, after all rules", ["rows", "share true"], lines))
    cuts = {k: bands(final, k, ctx.plants_on, DEFAULT[k]) for k in DEFAULT}
    lines = []
    for k in DEFAULT:
        s = band_shares(final, k, ctx.plants_on, cuts[k])
        notes = []
        if cuts[k]["strong_cut"] is None:
            notes.append("no strong cut")
        if cuts[k]["weak_cut"] is None:
            notes.append("no weak cut")
        notes += [f"{b} too small" for b in s if 0 < s[b]["rows"] < 10]
        notes += [f"{b} empty" for b in s if s[b]["rows"] == 0]
        lines.append((kind_name(k), cuts[k]["strong_cut"], cuts[k]["weak_cut"], *[v for b in ("strong", "medium", "weak") for v in (s[b]["share_rows"], s[b]["share_true"])], "; ".join(notes) or "–"))
    out.append(table("Item 6b: evidence bands (strong >= strong cut; weak < weak cut)", ["strong cut", "weak cut", "strong: rows", "strong: true", "medium: rows", "medium: true", "weak: rows", "weak: true", "note"], lines))

    # 7. Off-by-default kinds.
    lines = []
    for k in OFF:
        t, unreached, m = off_threshold(ctx, k)
        lines.append((f"{kind_name(k)}{' *' if unreached else ''}", t, m["planted"], m["rows_per_page"], m["share_true"], m["recall"], m["packs_or_model"]))
    out.append(table("Item 7: off-by-default kinds, under every rule (* : 70% never reached; 0.9)", ["threshold", "planted", "rows/page", "share true", "recall (model)", "recall (packs or model)"], lines))
    ident = Context(args.identity, followup_set())
    lines = []
    for k in ("passport", "licence"):
        t, unreached, m = off_threshold(ident, k)
        lines.append((f"{k}{' *' if unreached else ''}", t, m["planted"], m["rows_per_page"], m["share_true"], m["recall"], m["packs_or_model"]))
    out.append(table(f"Item 7b: passport and licence on the six identity documents, from `{args.identity}` (asked with organization AND company)", ["threshold", "planted", "rows/page", "share true", "recall (model)", "recall (packs or model)"], lines))

    # 8. Band cut points on halves.
    docs = sorted(ctx.doc_ids)
    halves = {"odd": ctx.subset(docs[0::2]), "even": ctx.subset(docs[1::2])}
    finals = {h: pipeline(c, DEFAULT) for h, c in halves.items()}
    lines = []
    for k in DEFAULT:
        chosen = {h: bands(finals[h], k, halves[h].plants_on, DEFAULT[k]) for h in halves}
        lines.append((f"{kind_name(k)}: cuts full / odd / even", f"{cuts[k]['strong_cut']} / {chosen['odd']['strong_cut']} / {chosen['even']['strong_cut']}", f"{cuts[k]['weak_cut']} / {chosen['odd']['weak_cut']} / {chosen['even']['weak_cut']}", *[None] * 6))
        for pick, report in (("odd", "even"), ("even", "odd")):
            s = band_shares(finals[report], k, halves[report].plants_on, chosen[pick])
            lines.append((f"{kind_name(k)}: cut on {pick}, read on {report}", None, None, *[v for b in ("strong", "medium", "weak") for v in (s[b]["share_rows"], s[b]["share_true"])]))
    out.append(table("Item 8: band cut points on one half read on the other (53 documents each; not a test split: same kinds of document from the same generator)", ["strong cut", "weak cut", "strong: rows", "strong: true", "medium: rows", "medium: true", "weak: rows", "weak: true"], lines))

    (out_dir() / "rules.md").write_text("".join(out))
    print("".join(out))
    return 0
