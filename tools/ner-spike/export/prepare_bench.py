"""Write the exact ONNX graph inputs for N windows, and Python ONNX Runtime's outputs for them, so a
browser bench can feed ONNX Runtime Web the same tensors and compare, with no pre- or
post-processing in TypeScript. Format: export/README.md, "Bench inputs".

    uv run python -m export.prepare_bench WINDOWS.jsonl... [-n 40] [--label-sets small,trained42]
                                          [--files fp32,fp16,int8] [--max-width 8] [--out DIR]
"""

from __future__ import annotations

import argparse
import gc
import json
from pathlib import Path

import numpy as np

from export.compare import read_windows
from export.gliner_onnx import (
    DATA, FILES, INPUTS, LABEL_SETS, ONNX_DIR, OUTPUTS, collate, graph_feed, load_processor, ort_runner, ort_session,
)


def pick(windows, token_counts, n):
    """n windows spread evenly over the token-count range, from the shortest to the longest."""
    order = sorted(range(len(windows)), key=lambda i: (token_counts[i], i))
    if n >= len(order):
        return order
    return sorted({order[round(k * (len(order) - 1) / (n - 1))] for k in range(n)}, key=lambda i: (token_counts[i], i))


class Blob:
    def __init__(self, path):
        self.f, self.offset = open(path, "wb"), 0

    def put(self, array):
        a = np.ascontiguousarray(array)
        a = a.astype(a.dtype.newbyteorder("<"), copy=False)
        entry = {"dtype": str(a.dtype), "shape": list(a.shape), "offset": self.offset, "bytes": a.nbytes}
        self.f.write(a.tobytes())
        self.offset += a.nbytes
        return entry


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("windows", nargs="+")
    ap.add_argument("-n", type=int, default=40)
    ap.add_argument("--label-sets", default="small,trained42")
    ap.add_argument("--files", default="fp32,fp16,int8")
    ap.add_argument("--max-width", type=int, default=8)
    ap.add_argument("--out", default=str(DATA / "runs" / "bench-inputs"))
    a = ap.parse_args()
    windows = read_windows(a.windows)
    processor = load_processor()
    count_schema_tokens = len(collate(processor, ["x"], ["x"]).input_ids[0])
    text_tokens = [len(collate(processor, [w["text"]], ["x"]).input_ids[0]) - count_schema_tokens + 1 for w in windows]
    chosen = pick(windows, text_tokens, a.n)
    out_root = Path(a.out)
    for set_name in a.label_sets.split(","):
        labels = LABEL_SETS[set_name]
        out = out_root / set_name
        out.mkdir(parents=True, exist_ok=True)
        blob = Blob(out / "inputs.bin")
        rows, feeds = [], []
        for i in chosen:
            w = windows[i]
            batch = collate(processor, [w["text"]], labels)
            feed = graph_feed(batch, a.max_width)
            feeds.append(feed)
            tokens = int(feed["input_ids"].shape[1])
            prompt = int(batch.text_word_indices[0, 0])
            rows.append({
                "id": len(rows), "doc": w.get("doc"), "page": w.get("page"), "window": w.get("window"),
                "tokens": tokens, "prompt_tokens": prompt, "text_tokens": tokens - prompt,
                "words": int(feed["word_count"][0]), "labels": len(labels),
                "inputs": {name: blob.put(feed[name]) for name in INPUTS}, "outputs": {},
            })
        blob.f.close()
        for precision in a.files.split(","):
            path = ONNX_DIR / FILES[precision]
            session = ort_session(path)
            run = ort_runner(session)
            oblob = Blob(out / f"outputs.{precision}.bin")
            for row, feed in zip(rows, feeds):
                outputs = run(feed)
                row["outputs"][precision] = {name: oblob.put(value) for name, value in zip(OUTPUTS, outputs)}
            oblob.f.close()
            del session, run
            gc.collect()
        index = {
            "format": "export/README.md, Bench inputs", "label_set": set_name, "labels": labels,
            "max_width": a.max_width, "input_order": list(INPUTS), "output_order": list(OUTPUTS),
            "files": {p: FILES[p] for p in a.files.split(",")}, "window_files": a.windows,
            "prompt_tokens": rows[0]["prompt_tokens"] if rows else None, "windows": rows,
        }
        (out / "index.json").write_text(json.dumps(index, indent=1) + "\n")
        toks = [r["tokens"] for r in rows]
        print(f"{set_name}: {len(rows)} windows, prompt {index['prompt_tokens']} tokens, total tokens {min(toks)}..{max(toks)} -> {out}")


if __name__ == "__main__":
    main()
