"""Parity: the PyTorch model (CPU, fp32) against each ONNX file in ONNX Runtime, on the same windows.

    uv run python -m export.compare WINDOWS.jsonl... [--labels small|trained42|a,b,c] [--files fp32,fp16,int8]
                                    [--max-width 8] [--limit N] [--out result.json]

For each file: the largest and the mean absolute difference of span probabilities (over valid
spans of every label and window), whether the count head agrees, and at thresholds 0.3, 0.5 and
0.7 whether the decoded spans are the same: windows with any difference, spans added (in ONNX,
not in PyTorch) and spans lost. A span is (start, end, label); scores are not compared there.

Both sides are decoded by the same library code (`OnnxExtractor`, which calls the library's
`_extract_sample`). The PyTorch side feeds it the library's own logits; `--check-decoder N` also
runs the library's own `batch_extract` on the first N windows and fails if the spans differ.
"""

from __future__ import annotations

import argparse
import gc
import json
import time
from pathlib import Path

import numpy as np

from export.gliner_onnx import (
    DATA, FILES, LABEL_SETS, ONNX_DIR, OnnxExtractor, collate, entity_schema, graph_feed, library_logits,
    load_torch_model, ort_runner, ort_session, set_torch_max_width, spans_from_result,
)

THRESHOLDS = (0.3, 0.5, 0.7)


def read_windows(paths, limit=None):
    out = []
    for p in paths:
        for line in Path(p).read_text().splitlines():
            if line.strip():
                out.append(json.loads(line))
    return out[:limit] if limit else out


def resolve_labels(spec):
    return LABEL_SETS.get(spec) or [s.strip() for s in spec.split(",") if s.strip()]


def replay(span, count):
    """A runner that returns arrays already computed (one row)."""
    return lambda feed: (span[None], count[None])


def decode(processor, text, labels, span, count, max_width):
    ex = OnnxExtractor(processor, replay(span, count), max_width)
    schema = entity_schema(labels)
    return {t: set((s, e, l) for s, e, l, _ in spans_from_result(
        ex.batch_extract([text], schema, batch_size=1, threshold=t, include_confidence=True, include_spans=True)[0]))
        for t in THRESHOLDS}


def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x.astype(np.float64)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("windows", nargs="+")
    ap.add_argument("--labels", default="small")
    ap.add_argument("--files", default="fp32,fp16,int8", help="precisions from the manifest, or .onnx paths")
    ap.add_argument("--max-width", type=int, default=8)
    ap.add_argument("--limit", type=int)
    ap.add_argument("--check-decoder", type=int, default=3)
    ap.add_argument("--out")
    a = ap.parse_args()
    labels = resolve_labels(a.labels)
    windows = read_windows(a.windows, a.limit)

    model = load_torch_model()
    set_torch_max_width(model, a.max_width)
    processor = model.processor
    ref = []
    t0 = time.time()
    for i, w in enumerate(windows):
        batch = collate(processor, [w["text"]], labels)
        n, q = batch.text_word_counts[0], len(labels)
        span, count = library_logits(model, batch)
        if span is None:  # the count head said 0: the library computes no span logits
            span = np.full((q, n, a.max_width), -np.inf, np.float32)
        spans = decode(processor, w["text"], labels, span, count, a.max_width)
        if i < a.check_decoder:
            lib = model.batch_extract([w["text"]], entity_schema(labels), batch_size=1, threshold=0.5,
                                      include_confidence=True, include_spans=True)[0]
            own = set((s, e, l) for s, e, l, _ in spans_from_result(lib))
            assert own == spans[0.5], f"decoder check failed on window {i}"
        ref.append({"batch": batch, "span": span, "count": count, "spans": spans, "zero": int(np.argmax(count)) == 0})
    torch_seconds = time.time() - t0
    del model
    gc.collect()

    result = {"windows": len(windows), "window_files": a.windows, "labels": labels, "max_width": a.max_width,
              "torch_count_zero_windows": sum(r["zero"] for r in ref), "torch_seconds": round(torch_seconds, 1),
              "files": {}}
    for spec in a.files.split(","):
        path = Path(spec) if spec.endswith(".onnx") else ONNX_DIR / FILES[spec]
        session = ort_session(path)
        run = ort_runner(session)
        diffs, count_disagree = [], 0
        per_t = {t: {"windows_differing": 0, "spans_added": 0, "spans_lost": 0, "spans_torch": 0} for t in THRESHOLDS}
        t0 = time.time()
        for w, r in zip(windows, ref):
            span, count = run(graph_feed(r["batch"], a.max_width))
            n = r["batch"].text_word_counts[0]
            span, count = span[0, :, :n], count[0]
            count_disagree += int(np.argmax(count)) != int(np.argmax(r["count"]))
            valid = np.isfinite(r["span"])
            if not r["zero"]:
                assert (np.isfinite(span) == valid).all(), "valid-span masks differ"
                diffs.append(np.abs(sigmoid(span[valid]) - sigmoid(r["span"][valid])))
            got = decode(processor, w["text"], labels, span, count, a.max_width)
            for t in THRESHOLDS:
                added, lost = got[t] - r["spans"][t], r["spans"][t] - got[t]
                per_t[t]["windows_differing"] += bool(added or lost)
                per_t[t]["spans_added"] += len(added)
                per_t[t]["spans_lost"] += len(lost)
                per_t[t]["spans_torch"] += len(r["spans"][t])
        d = np.concatenate(diffs) if diffs else np.zeros(1)
        result["files"][path.name] = {
            "max_abs_prob_diff": float(d.max()), "mean_abs_prob_diff": float(d.mean()),
            "p99_abs_prob_diff": float(np.quantile(d, 0.99)), "spans_compared": int(d.size),
            "count_head_disagreements": count_disagree, "seconds": round(time.time() - t0, 1),
            "thresholds": {str(t): v for t, v in per_t.items()},
        }
        print(path.name, json.dumps(result["files"][path.name]))
        del session, run
        gc.collect()
    out = Path(a.out) if a.out else DATA / "runs" / "export-parity" / f"parity-{a.labels if a.labels in LABEL_SETS else 'custom'}-w{a.max_width}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=1) + "\n")
    print("wrote", out)


if __name__ == "__main__":
    main()
