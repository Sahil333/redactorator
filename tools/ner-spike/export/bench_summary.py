"""One row per (file, backend, label set, session options) from bench results.json files: footprint at
load peak and while running, output check against Python (same file), time per window.

    uv run python -m export.bench_summary RUN_DIR... > table.md

Footprint is macOS `footprint` over Chrome's process tree (bench/README.md): load peak = max during
load, running = median during the timed runs. This machine only.
"""

import json
import statistics
import sys
from pathlib import Path

MB = 1 << 20


def rows(run_dir):
    r = json.loads((Path(run_dir) / "results.json").read_text())
    for m in r["matrix"]:
        fp = m.get("memory", {}).get("footprint", {})
        c = m.get("check") or {}
        sl = c.get("outputs", {}).get("span_logits", {})
        th = sl.get("thresholds", {})
        flips = "/".join(str(th.get(t, {}).get("browserOnly", 0) + th.get(t, {}).get("pythonOnly", 0)) for t in ("0.3", "0.5", "0.7"))
        wins = (m.get("run") or {}).get("windows") or []
        med = statistics.median(w["medianMs"] for w in wins if "medianMs" in w) if wins else None
        # ONNX Runtime Web adds extra.session.use_ort_model_bytes_directly=1 always and
        # enableMemPattern=false on WebGPU (lib/wasm/session-options.ts appendDefaultOptions) into the
        # same object the page records; those are left out here.
        opts = {k: v for k, v in ((m.get("load") or {}).get("sessionOptions") or {}).items() if k not in ("executionProviders", "graphOptimizationLevel")}
        session = {k: v for k, v in ((opts.pop("extra", None) or {}).get("session") or {}).items() if k != "use_ort_model_bytes_directly"}
        if session:
            opts["session"] = session
        if m["backendKey"] == "webgpu" and opts.get("enableMemPattern") is False:
            opts.pop("enableMemPattern")
        level = ((m.get("load") or {}).get("sessionOptions") or {}).get("graphOptimizationLevel")
        yield [Path(run_dir).name, m["precision"], m["backendKey"], m["labelSet"], (json.dumps(opts) if opts else "") + ("" if level == "all" else f" opt={level}"),
               round(fp.get("load", {}).get("max", 0) / MB), round(fp.get("run", {}).get("median", 0) / MB),
               "yes" if c.get("passed") else "**no**", f"{sl.get('maxAbs', float('nan')):.3g}", flips,
               c.get("countArgmaxDiffer"), f"{med:.0f}" if med else "-", len(wins)]


def main():
    head = ["run", "file", "backend", "labels", "options", "fp load peak MB", "fp running MB", "right (vs Python same file)",
            "span logit max abs", "cells flipped 0.3/0.5/0.7", "count differs", "median ms/window", "windows"]
    print("| " + " | ".join(head) + " |")
    print("|" + "---|" * len(head))
    for d in sys.argv[1:]:
        for row in rows(d):
            print("| " + " | ".join(str(x) for x in row) + " |")


if __name__ == "__main__":
    main()
