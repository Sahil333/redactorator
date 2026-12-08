"""Accuracy of harness runs against a baseline run: person and address recall and precision (overlap) at
0.5, and the largest change in any kind's recall or precision (overlap and exact) at any threshold.

    uv run python -m export.accuracy_diff BASELINE_RUN RUN...      (run folders under runs/, or paths)
"""

import json
import sys
from pathlib import Path

from export.gliner_onnx import DATA

METRICS = ("recall_overlap", "precision_overlap", "recall_exact", "precision_exact")


def load(run):
    p = Path(run) if Path(run).exists() else DATA / "runs" / run
    return json.loads((p / "scores.json").read_text())["subsets"]["all"]["by_threshold"]


def main():
    base = load(sys.argv[1])
    print("| run | person R / P at 0.5 | address R / P at 0.5 | largest change, any kind, any threshold |")
    print("|---|---|---|---|")
    for run in sys.argv[1:]:
        s = load(run)
        worst = (0.0, "")
        for t, b in base.items():
            for kind, bk in b["kinds"].items():
                if bk.get("n", 0) < 10:
                    continue
                for m in METRICS:
                    x, y = s[t]["kinds"].get(kind, {}).get(m), bk.get(m)
                    if x is not None and y is not None and abs(x - y) > abs(worst[0]):
                        worst = (x - y, f"{kind} {m} at {t}")
        k = s["0.5"]["kinds"]
        f = lambda kind: f"{k[kind]['recall_overlap']:.3f} / {k[kind]['precision_overlap']:.3f}"
        print(f"| {Path(run).name} | {f('person')} | {f('address')} | {worst[0]:+.3f} ({worst[1]}) |")


if __name__ == "__main__":
    main()
