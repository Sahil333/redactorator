"""Time per window for each label set, in Python. Run it when the machine is quiet.

    uv run python -m harness.time_labels --windows <name> [--sets small trained42 full] [--devices cpu mps] [--sample 20] [--repeats 5]

The same windows (a fixed sample of the windows file) for every label set and device. One pass
runs every sampled window alone (batch 1) through the adapter's `predict` at threshold 0.5:
encoder, span head and the library's decoding, as a product would run one window. After one
warm-up pass, each of `--repeats` passes gives the mean time per window; the report gives the
median of those, the lowest and the highest, and the prompt and text tokens. One model is held
in memory at a time.

Writes runs/timing/<windows>-<date>.json and .md in the data folder.
"""

from __future__ import annotations

import argparse
import gc
import json
import random
import statistics
import sys
import time

from .load import data_dir, load_adapter
from .windows import read_windows


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--adapter", default="gliner2_pii")
    parser.add_argument("--windows", required=True)
    parser.add_argument("--sets", nargs="*", default=["small", "trained42", "full"])
    parser.add_argument("--devices", nargs="*", default=["cpu", "mps"])
    parser.add_argument("--sample", type=int, default=20)
    parser.add_argument("--repeats", type=int, default=5)
    args = parser.parse_args(argv)
    windows = read_windows(args.windows)
    sample = random.Random(20261205).sample(windows, min(args.sample, len(windows)))
    texts = [window["text"] for window in sample]
    results = []
    for device in args.devices:
        for label_set in args.sets:
            adapter = load_adapter(args.adapter, {"labels": label_set, "device": device, "batch_size": 1})
            adapter.predict(texts, 0.5)  # warm-up
            per_window = []
            for _ in range(args.repeats):
                tick = time.perf_counter()
                for text in texts:
                    adapter.predict([text], 0.5)
                per_window.append((time.perf_counter() - tick) / len(texts) * 1000)
            results.append(
                {
                    "device": device,
                    "labels": label_set,
                    "prompt_tokens": adapter.prompt_tokens(),
                    "mean_text_tokens": round(sum(w["tokens"] for w in sample) / len(sample), 1),
                    "ms_per_window_median": round(statistics.median(per_window), 1),
                    "ms_per_window_min": round(min(per_window), 1),
                    "ms_per_window_max": round(max(per_window), 1),
                    "repeats_ms": [round(value, 1) for value in per_window],
                }
            )
            print(json.dumps(results[-1]), file=sys.stderr)
            del adapter
            gc.collect()
    stamp = time.strftime("%Y%m%d-%H%M%S")
    folder = data_dir() / "runs" / "timing"
    folder.mkdir(parents=True, exist_ok=True)
    report = {"command": " ".join(["uv run python -m harness.time_labels", *argv]), "date": time.strftime("%Y-%m-%d %H:%M:%S %z"), "windows": args.windows, "sample": len(texts), "repeats": args.repeats, "results": results,
              "note": "One machine (Apple M3 Pro, 18 GB). Batch 1, threshold 0.5, fp32. Times are only as quiet as the machine was."}
    (folder / f"{args.windows}-{stamp}.json").write_text(json.dumps(report, indent=1) + "\n")
    table = "| Device | Label set | Prompt tokens | ms per window, median | lowest | highest |\n|---|---|---:|---:|---:|---:|\n" + "".join(
        f"| {r['device']} | {r['labels']} | {r['prompt_tokens']} | {r['ms_per_window_median']} | {r['ms_per_window_min']} | {r['ms_per_window_max']} |\n" for r in results
    )
    (folder / f"{args.windows}-{stamp}.md").write_text(f"`{report['command']}`, {report['date']}: {len(texts)} windows, {args.repeats} repeats after one warm-up.\n\n{table}")
    print(table)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
