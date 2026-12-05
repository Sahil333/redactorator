"""Resident memory of the PyTorch model and of each ONNX file in ONNX Runtime (CPU), each in a fresh
process. This machine only; other agents were running.

    uv run python -m export.memory WINDOWS.jsonl [--labels small] [--runs torch,fp32,fp16,int8] [-n 20]

Per run, a child process: RSS after imports, RSS after loading the model, and the peak RSS while
running the first n windows one at a time (batch 1) through the full path (`batch_extract`,
threshold 0.5). RSS is sampled with psutil every 5 ms from a thread; the kernel's own peak
(`resource.getrusage(RUSAGE_SELF).ru_maxrss`, bytes on macOS) is recorded beside it.
Results: ~/redactorator-data/phase-6/runs/export-memory.json
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import threading
import time

from export.gliner_onnx import DATA

MB = 1 << 20


def child(run, windows_path, labels_name, n):
    import resource

    import psutil

    proc = psutil.Process()
    from export.compare import read_windows
    from export.gliner_onnx import (
        FILES, LABEL_SETS, ONNX_DIR, OnnxExtractor, entity_schema, load_processor, load_torch_model, ort_runner,
        ort_session,
    )

    texts = [w["text"] for w in read_windows([windows_path])][:n]
    labels = LABEL_SETS[labels_name]
    after_imports = proc.memory_info().rss
    t0 = time.time()
    if run == "torch":
        extractor = load_torch_model()
    else:
        extractor = OnnxExtractor(load_processor(), ort_runner(ort_session(ONNX_DIR / FILES[run])), 8)
    load_seconds = time.time() - t0
    after_load = proc.memory_info().rss
    peak, stop = [after_load], threading.Event()

    def poll():
        while not stop.is_set():
            peak[0] = max(peak[0], proc.memory_info().rss)
            time.sleep(0.005)

    thread = threading.Thread(target=poll, daemon=True)
    thread.start()
    schema = entity_schema(labels)
    t0 = time.time()
    for text in texts:
        extractor.batch_extract([text], schema, batch_size=1, threshold=0.5)
    run_seconds = time.time() - t0
    stop.set()
    thread.join()
    print(json.dumps({
        "rss_after_imports_mb": round(after_imports / MB), "rss_after_load_mb": round(after_load / MB),
        "peak_rss_running_mb": round(peak[0] / MB), "ru_maxrss_mb": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / MB),
        "windows": len(texts), "load_seconds": round(load_seconds, 1), "run_seconds": round(run_seconds, 1),
    }))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("windows")
    ap.add_argument("--labels", default="small")
    ap.add_argument("--runs", default="torch,fp32,fp16,int8")
    ap.add_argument("-n", type=int, default=20)
    ap.add_argument("--child")
    a = ap.parse_args()
    if a.child:
        return child(a.child, a.windows, a.labels, a.n)
    result = {"note": "this machine only (Apple M3 Pro, 18 GB); other agents were running", "windows_file": a.windows,
              "labels": a.labels, "sampling": "psutil RSS polled every 5 ms from a thread; ru_maxrss is the kernel's peak for the process",
              "runs": {}}
    for run in a.runs.split(","):
        out = subprocess.run([sys.executable, "-m", "export.memory", a.windows, "--labels", a.labels, "-n", str(a.n), "--child", run],
                             capture_output=True, text=True)
        line = [l for l in out.stdout.splitlines() if l.startswith("{")]
        result["runs"][run] = json.loads(line[-1]) if line else {"error": out.stderr[-2000:]}
        print(run, result["runs"][run])
    path = DATA / "runs" / "export-memory.json"
    path.write_text(json.dumps(result, indent=1) + "\n")
    print("wrote", path)


if __name__ == "__main__":
    main()
