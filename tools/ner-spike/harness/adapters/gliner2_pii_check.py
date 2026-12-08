"""Checks behind the GLiNER2-PII runs, on a sample of the windows.

    uv run python -m harness.adapters.gliner2_pii_check --windows <name> [--sample 40] [--labels full]

1. The two library paths agree: `batch_extract` per threshold against one encoder pass with
   `batch_extract(hidden_states=...)` per threshold. Same spans, same labels, scores compared.
2. Batch size does not change results: batch 1 against batch 8.
3. CPU against MPS: the same spans at every threshold, and the largest score difference. One copy
   of the model is moved between devices; no second copy is loaded.
4. Width 12 loads every weight strictly, with the same parameter names and shapes as width 8.

With `--onnx <manifest name> --org <variant>` it instead compares that ONNX file (through
`gliner2_pii_onnx`) with PyTorch fp32 on CPU, both asked the 42 trained labels and the
organisation variant (descriptions included): same spans, and the largest score difference.

Prints a JSON report and writes it to runs/checks/gliner2-pii-<windows>.json in the data folder.
"""

from __future__ import annotations

import argparse
import gc
import json
import random
import sys

import torch

from ..load import data_dir
from ..run import THRESHOLDS
from ..windows import read_windows
from .gliner2_pii import Gliner2Pii


def _key(spans):
    return [[(s.start, s.end, s.label) for s in row] for row in spans]


def _compare(a: dict, b: dict) -> dict:
    same = all(_key(a[t]) == _key(b[t]) for t in a)
    diff = 0.0
    for t in a:
        for row_a, row_b in zip(a[t], b[t]):
            scores_b = {(s.start, s.end, s.label): s.score for s in row_b}
            for s in row_a:
                if (s.start, s.end, s.label) in scores_b:
                    diff = max(diff, abs(s.score - scores_b[(s.start, s.end, s.label)]))
    differing = {str(t): sum(_key([x]) != _key([y]) for x, y in zip(a[t], b[t])) for t in a}
    return {"same_spans": same, "windows_differing_by_threshold": differing, "max_score_difference": diff}


def onnx_check(args, texts: list[str]) -> int:
    from .gliner2_pii_onnx import Gliner2PiiOnnx

    torch_adapter = Gliner2Pii(org=args.org, device="cpu", batch_size=4)
    reference = torch_adapter.predict_thresholds(texts, THRESHOLDS)
    prompt = torch_adapter.prompt_tokens()
    del torch_adapter
    gc.collect()
    onnx_adapter = Gliner2PiiOnnx(file=args.onnx, org=args.org, batch_size=4)
    candidate = onnx_adapter.predict_thresholds(texts, THRESHOLDS)
    report = {"windows": args.windows, "sample": len(texts), "org": args.org, "onnx": args.onnx, "prompt_tokens": [prompt, onnx_adapter.prompt_tokens()],
              "pytorch_fp32_vs_onnx": _compare(reference, candidate), "spans_pytorch_by_threshold": {str(t): sum(map(len, reference[t])) for t in THRESHOLDS},
              "spans_onnx_by_threshold": {str(t): sum(map(len, candidate[t])) for t in THRESHOLDS}}
    only = {}
    for t in THRESHOLDS:
        a = {(i, s.start, s.end, s.label) for i, row in enumerate(reference[t]) for s in row}
        b = {(i, s.start, s.end, s.label) for i, row in enumerate(candidate[t]) for s in row}
        only[str(t)] = {"pytorch_only": len(a - b), "onnx_only": len(b - a)}
    report["differences"] = only
    out = data_dir() / "runs" / "checks" / f"onnx-{args.onnx}-{args.org}-{args.windows}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=1) + "\n")
    print(json.dumps(report, indent=1))
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--windows", required=True)
    parser.add_argument("--sample", type=int, default=40)
    parser.add_argument("--labels", default="full")
    parser.add_argument("--onnx", help="compare this ONNX file with PyTorch fp32 instead")
    parser.add_argument("--org", help="the organisation variant for --onnx")
    parser.add_argument("--docs", nargs="*", help="sample only windows of these documents")
    args = parser.parse_args(argv)
    windows = read_windows(args.windows)
    if args.docs:
        windows = [window for window in windows if window["doc"] in args.docs]
    sample = random.Random(20261205).sample(windows, min(args.sample, len(windows)))
    texts = [window["text"] for window in sample]
    if args.onnx:
        return onnx_check(args, texts)
    report: dict = {"windows": args.windows, "sample": len(texts), "labels": args.labels, "thresholds": THRESHOLDS}

    adapter = Gliner2Pii(labels=args.labels, device="cpu", batch_size=8)
    plain = {t: adapter.predict(texts, t) for t in THRESHOLDS}
    shared = adapter.predict_thresholds(texts, THRESHOLDS)
    report["batch_extract_vs_hidden_states_cpu"] = _compare(plain, shared)
    adapter.batch_size = 1
    single = adapter.predict_thresholds(texts, THRESHOLDS)
    adapter.batch_size = 8
    report["batch_1_vs_batch_8_cpu"] = _compare(single, shared)
    report["spans_cpu_by_threshold"] = {str(t): sum(map(len, shared[t])) for t in THRESHOLDS}
    if torch.backends.mps.is_available():
        adapter.model.to("mps")
        adapter.device = torch.device("mps")
        on_mps = adapter.predict_thresholds(texts, THRESHOLDS)
        report["cpu_vs_mps"] = _compare(shared, on_mps)
        report["mps_batch_extract_vs_hidden_states"] = _compare({t: adapter.predict(texts, t) for t in THRESHOLDS}, on_mps)
    else:
        report["cpu_vs_mps"] = "MPS not available"
    shapes8 = {name: tuple(p.shape) for name, p in adapter.model.state_dict().items()}
    del adapter
    gc.collect()

    wide = Gliner2Pii(labels="trained42", max_width=12, device="cpu")
    shapes12 = {name: tuple(p.shape) for name, p in wide.model.state_dict().items()}
    report["width_12"] = {
        "loaded_strictly": True,
        "span_head_max_width": wide.model.span_rep.span_rep_layer.max_width,
        "same_parameter_names_and_shapes_as_width_8": shapes8 == shapes12,
        "parameters": len(shapes12),
    }
    del wide
    out = data_dir() / "runs" / "checks" / f"gliner2-pii-{args.windows}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=1) + "\n")
    print(json.dumps(report, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
