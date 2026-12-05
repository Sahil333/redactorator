"""Run one model over the windows at every threshold, then score it.

    uv run python -m harness.run --adapter gliner2_pii --option labels=trained42 --windows gliner2-pii-full-b512

Writes `runs/<run name>/` in the data folder: `predictions.jsonl` (every span the model returned
at every threshold, kept by the window that owns it), `run.json`, and through `harness.score`
`scores.json` and `tables.md`. The run name is the adapter's name unless `--name` gives one.

The adapter decodes each threshold itself. When it offers `predict_thresholds(texts,
thresholds)` that is used (one encoder pass, the library's decoding at each threshold);
otherwise `predict(texts, threshold)` is called once per threshold.

With windows cut with carried lines (`harness.windows --carry-lines N`), a span wholly inside the
carried lines is dropped, and one that starts there and ends on the page is kept with `also`:
its part on the page before, so it counts for a plant on either page.
"""

from __future__ import annotations

import argparse
import json
import platform
import sys
import time

from . import score
from .kinds import KINDS
from .load import data_dir, load_adapter, parse_options
from .windows import read_windows, to_page_offset

THRESHOLDS = [round(0.1 * step, 1) for step in range(1, 10)]


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--adapter", default="gliner2_pii")
    parser.add_argument("--option", action="append", default=[], help="key=value for the adapter's load()")
    parser.add_argument("--windows", required=True, help="a name made by python -m harness.windows")
    parser.add_argument("--name")
    parser.add_argument("--thresholds", type=float, nargs="*", default=THRESHOLDS)
    parser.add_argument("--docs", nargs="*", help="only these documents")
    parser.add_argument("--chunk", type=int, default=64, help="windows handed to the adapter at once")
    args = parser.parse_args(argv)
    began = time.time()
    options = parse_options(args.option)
    adapter = load_adapter(args.adapter, options)
    label_kind = {label: kind for kind, labels in adapter.labels.items() for label in labels}
    unknown = [kind for kind in adapter.labels if kind not in KINDS]
    if unknown:
        sys.exit(f"the adapter maps labels to kinds the harness does not know: {unknown}")

    windows = read_windows(args.windows)
    if args.docs:
        windows = [window for window in windows if window["doc"] in args.docs]
    meta = json.loads((data_dir() / "runs" / "windows" / f"{args.windows}.json").read_text())
    prompt = adapter.prompt_tokens()
    # The windows must be the ones this tokenizer cuts, and must fit this adapter's prompt.
    for window in windows:
        tokens = adapter.count_tokens(window["text"])
        if tokens != window["tokens"]:
            sys.exit(f"{window['doc']} page {window['page']} window {window['window']}: {tokens} tokens here, {window['tokens']} when cut")
        if prompt + tokens > meta["budget"]:
            sys.exit(f"{window['doc']} page {window['page']} window {window['window']}: {prompt} + {tokens} tokens is over the budget {meta['budget']}")

    name = args.name or adapter.name
    folder = data_dir() / "runs" / name
    folder.mkdir(parents=True, exist_ok=True)
    model_files = adapter.hash_files() if hasattr(adapter, "hash_files") else None
    predict_many = getattr(adapter, "predict_thresholds", None)
    rows = 0
    dropped = dropped_carried = crossing = 0
    model_seconds = 0.0
    with (folder / "predictions.jsonl").open("w") as out:
        for start in range(0, len(windows), args.chunk):
            chunk = windows[start : start + args.chunk]
            texts = [window["text"] for window in chunk]
            tick = time.time()
            if predict_many:
                by_threshold = predict_many(texts, args.thresholds)
            else:
                by_threshold = {threshold: adapter.predict(texts, threshold) for threshold in args.thresholds}
            model_seconds += time.time() - tick
            for threshold in args.thresholds:
                for window, spans in zip(chunk, by_threshold[threshold]):
                    carry = window.get("carry_length", 0)
                    for span in spans:
                        start, end = to_page_offset(window, span.start), to_page_offset(window, span.end)
                        if not window["own_start"] <= start < window["own_end"]:
                            dropped += 1
                            continue
                        if end <= carry:
                            dropped_carried += 1
                            continue
                        row = {
                            "threshold": threshold,
                            "doc": window["doc"],
                            "page": window["page"],
                            "window": window["window"],
                            "start": max(start - carry, 0),
                            "end": end - carry,
                            "label": span.label,
                            "kind": label_kind[span.label],
                            "score": round(span.score, 6),
                            "text": window["text"][span.start : span.end],
                        }
                        if start < carry:
                            row["also"] = {"page": window["carry_page"], "start": window["carry_start"] + start, "end": window["carry_start"] + carry}
                            crossing += 1
                        rows += 1
                        out.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(f"{min(start + args.chunk, len(windows))}/{len(windows)} windows, {time.time() - began:.0f} s", file=sys.stderr)

    docs = sorted({window["doc"] for window in windows})
    run = {
        "name": name,
        "command": " ".join(["uv run python -m harness.run", *argv]),
        "date": time.strftime("%Y-%m-%d %H:%M:%S %z"),
        "adapter": args.adapter,
        "options": options,
        "description": adapter.description,
        "labels": adapter.labels,
        "untrained_labels": adapter.description.get("untrained_labels", []),
        "model_files_sha256": model_files,
        "python": platform.python_version(),
        "machine": f"{platform.machine()} {platform.platform()}",
        "thresholds": args.thresholds,
        "decoding": "predict_thresholds (one encoder pass per window, the library's decoding per threshold)" if predict_many else "predict per threshold",
        "windows": {**meta, "used": len(windows)},
        "counts": {
            "documents": len(docs),
            "pages": len({(window["doc"], window["page"]) for window in windows}),
            "windows": len(windows),
            "text_tokens": sum(window["tokens"] for window in windows),
            "prompt_tokens": prompt,
            "rows_written": rows,
            "spans_dropped_outside_own_region": dropped,
            "spans_dropped_inside_carried_lines": dropped_carried,
            "rows_crossing_from_carried_lines": crossing,
        },
        "documents": docs,
        "wall_seconds": round(time.time() - began, 1),
        "model_seconds": round(model_seconds, 1),
        "timing_note": "The machine was shared with other agents during the run; these times are not measurements. Use harness.time_labels on a quiet machine.",
    }
    (folder / "run.json").write_text(json.dumps(run, indent=1) + "\n")
    score.main([name])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
