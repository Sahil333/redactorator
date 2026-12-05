"""Pages read with carried lines: 0, 3 and 10 lines of the page before, on multi-page documents.

    uv run python -m harness.carry --runs gliner2-pii-full gliner2-pii-full-carry3 gliner2-pii-full-carry10

Each run is a `harness.run` over windows cut with `--carry-lines` 0, 3 or 10 (read from its
windows file). Only documents of two pages or more are scored. Writes runs/carry-<first run>.md:

- recall and precision (overlap) per headline kind at every threshold, per run;
- what the carried lines were. A carried line is judged a footer or page number when (a) its
  letters, once the words "page" and "of" are taken out, are none (so "Page 2 of 7", "- 3 -",
  "2/7"), or (b) the same line, with every digit read as one digit, is among the last 10 lines of
  every page of the document (a running footer). Both are reported, and the share of pages whose
  carried lines were all such lines;
- values planted across a page break (two plants with roles `split:page-end` and
  `split:page-start` and one `link_id`): how many are found whole, by one row overlapping both
  parts, per run and threshold. If the set holds none, the report says so.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict

from .kinds import HEADLINE
from .load import data_dir, load_docs
from .score import _cell, _curve, _on, load_rows, load_truth, score_block
from .windows import _lines, carried, page_chars

NOT_TEXT = re.compile(r"\b(page|of)\b", re.IGNORECASE)


def _content_lines(chars: list[str]) -> list[str]:
    return ["".join(chars[a:b]).strip() for a, b in _lines(chars) if "".join(chars[a:b]).strip()]


def footer_report(docs: list[dict], lines: int) -> dict:
    total = page_number = repeated = either = pages = pages_all = 0
    for doc in docs:
        page_list = [page_chars(page) for page in doc["text"]["pages"]]
        tails = [{re.sub(r"\d", "0", line) for line in _content_lines(chars)[-10:]} for chars in page_list]
        for index in range(1, len(page_list)):
            previous = page_list[index - 1]
            block = _content_lines(previous[carried(previous, lines) :])
            pages += 1
            flags = []
            for line in block:
                a = not any(char.isalpha() for char in NOT_TEXT.sub("", line))
                b = all(re.sub(r"\d", "0", line) in tail for tail in tails)
                total += 1
                page_number += a
                repeated += b
                either += a or b
                flags.append(a or b)
            pages_all += bool(flags) and all(flags)
    return {"carried_lines": total, "page_number_like": page_number, "repeated_on_every_page": repeated, "footer_either_way": either, "pages": pages, "pages_with_only_footer_lines_carried": pages_all}


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", nargs="+", required=True)
    args = parser.parse_args(argv)
    runs = data_dir() / "runs"
    infos = [json.loads((runs / name / "run.json").read_text()) for name in args.runs]
    doc_ids = sorted(set.intersection(*(set(info["documents"]) for info in infos)))
    docs = [doc for doc in load_docs(doc_ids) if len(doc["text"]["pages"]) > 1]
    if not docs:
        sys.exit("no document of two pages or more in these runs")
    keep = {doc["doc_id"] for doc in docs}
    plants, pages, public = load_truth(docs)
    for plant in plants:
        plant["solid"] = set()
    thresholds = infos[0]["thresholds"]
    keys = [str(t) for t in thresholds]
    out = [f"# Carried lines: {', '.join(args.runs)}\n\n{len(docs)} documents of two pages or more, {sum(p['pages'] for p in pages.values())} pages, {len(plants)} plants.\n\n"]

    split_parts = defaultdict(dict)
    for plant in plants:
        if plant["role"] in ("split:page-end", "split:page-start"):
            split_parts[(plant["doc"], plant["link_id"])][plant["role"]] = plant
    splits = [parts for parts in split_parts.values() if len(parts) == 2]

    headline, split_lines, report = [], [], {"documents": len(docs), "runs": {}}
    for name, info in zip(args.runs, infos):
        carry = info["windows"].get("carry_lines", 0)
        rows_at, spans_at = load_rows(runs / name)
        report["runs"][name] = {"carry_lines": carry, "by_threshold": {}}
        whole = []
        for t in thresholds:
            rows = [row for row in rows_at.get(t, []) if row["doc"] in keep]
            block = score_block(plants, rows, 0, pages, public, list(info["labels"]))
            found = 0
            for parts in splits:
                end, start = parts["split:page-end"], parts["split:page-start"]
                found += any(end in _on(row, {(end["doc"], end["page"]): [end]}) and start in _on(row, {(start["doc"], start["page"]): [start]}) for row in rows if row["doc"] == end["doc"])
            whole.append(found)
            report["runs"][name]["by_threshold"][str(t)] = {"kinds": {k: {m: block["kinds"][k][m] for m in ("n", "recall_overlap", "precision_overlap", "recall_exact", "precision_exact")} for k in HEADLINE if k in block["kinds"]}, "split_values_found_whole": found}
        for kind in HEADLINE:
            if kind in info["labels"]:
                by = report["runs"][name]["by_threshold"]
                headline.append((f"{kind}, carry {carry}: recall / precision", [f"{_cell(by[t]['kinds'][kind]['recall_overlap'])} / {_cell(by[t]['kinds'][kind]['precision_overlap'])}" for t in keys]))
        split_lines.append((f"carry {carry}: found whole, of {len(splits)}", whole))
    out.append(_curve("Headline kinds, overlap, multi-page documents only", sorted(headline), thresholds))
    if splits:
        out.append(_curve("Values planted across a page break, found whole by one row", split_lines, thresholds))
    else:
        out.append("The set holds no value planted across a page break (roles `split:page-end` and `split:page-start`).\n\n")
    out.append("## What the carried lines were\n\nA line is a footer or page number when its letters, without the words \"page\" and \"of\", are none, or when the same line (any digit read as any digit) is among the last 10 lines of every page of its document.\n\n| Lines carried | Carried lines | Page-number-like | Repeated on every page | Footer either way | Pages | Pages carrying only footer lines |\n|---:|---:|---:|---:|---:|---:|---:|\n")
    for lines in sorted({info["windows"].get("carry_lines", 0) for info in infos} - {0}):
        f = footer_report(docs, lines)
        report[f"footer_carry{lines}"] = f
        out.append(f"| {lines} | {f['carried_lines']} | {f['page_number_like']} | {f['repeated_on_every_page']} | {f['footer_either_way']} | {f['pages']} | {f['pages_with_only_footer_lines_carried']} |\n")
    path = runs / f"carry-{args.runs[0]}.md"
    path.write_text("".join(out))
    path.with_suffix(".json").write_text(json.dumps(report, indent=1) + "\n")
    print("".join(out))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
