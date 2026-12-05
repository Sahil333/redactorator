"""Export GLiNER2-PII to one ONNX graph at fp32, fp16 and 8-bit, and write the manifest.

    uv run python -m export.export [--only fp32,fp16,int8,int8pc]

Files go to ~/redactorator-data/phase-6/models/onnx/ with manifest.json beside them.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
import sys
import time
from importlib.metadata import version

import numpy as np
import onnx
import torch

from export.gliner_onnx import (
    FILES, INPUTS, LABEL_SETS, MODEL_DIR, ONNX_DIR, OUTPUTS, REVISION, SpanGraph, collate, graph_feed,
    library_logits, load_torch_model, ort_runner, ort_session,
)

OPSET = 17
SAMPLE = "Employee: Jane Q. Doe, 1200 Main St, Springfield, IL 62701. Employer: Acme Tools LLC"
DYNAMIC = {
    "input_ids": {0: "batch", 1: "tokens"},
    "attention_mask": {0: "batch", 1: "tokens"},
    "word_index": {0: "batch", 1: "words"},
    "word_count": {0: "batch"},
    "label_index": {0: "batch", 1: "labels"},
    "prompt_index": {0: "batch"},
    "span_widths": {0: "widths"},
    "span_logits": {0: "batch", 1: "labels", 2: "words", 3: "widths"},
    "count_logits": {0: "batch"},
}
CHECK_TEXTS = [  # different lengths, so a shape baked in at trace time would show
    "Ravi Kumar Sharma, Flat 4B, Shanti Apartments, MG Road, Pune 411001",
    "Pay to the order of Maria Lopez. Account 1234. Signed: Thomas Reed, Partner, Reed & Lake CPAs, "
    "88 Elm Street, Suite 210, Hartford, CT 06103. Date of birth 04/12/1979.",
]


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def export_fp32(model, path):
    processor = model.processor
    batch = collate(processor, [SAMPLE], LABEL_SETS["small"][:3])
    feed = graph_feed(batch, 8)
    args = tuple(torch.from_numpy(feed[name]) for name in INPUTS)
    graph = SpanGraph(model).eval()
    with torch.inference_mode():
        torch.onnx.export(
            graph, args, str(path), dynamo=False, opset_version=OPSET, input_names=list(INPUTS),
            output_names=list(OUTPUTS), dynamic_axes=DYNAMIC, do_constant_folding=True,
        )
    onnx.checker.check_model(str(path), full_check=True)


def check_against_library(model, path, label_set="small"):
    """Largest |logit| difference on valid spans, ONNX vs the library, for texts of other lengths."""
    run = ort_runner(ort_session(path))
    worst = 0.0
    for text in CHECK_TEXTS:
        for width in (8, 12):
            from export.gliner_onnx import set_torch_max_width

            set_torch_max_width(model, width)
            batch = collate(model.processor, [text], LABEL_SETS[label_set])
            ref, _ = library_logits(model, batch)
            span, _ = run(graph_feed(batch, width))
            if ref is None:
                continue
            n = batch.text_word_counts[0]
            ok = np.isfinite(ref)
            assert (np.isfinite(span[0, :, :n]) == ok).all(), "valid-span masks differ"
            worst = max(worst, float(np.abs(span[0, :, :n][ok] - ref[ok]).max()))
    set_torch_max_width(model, 8)
    return worst


def make_fp16(src, dst):
    from onnxruntime.transformers.float16 import convert_float_to_float16

    model = convert_float_to_float16(onnx.load(str(src)), keep_io_types=True)
    onnx.save(model, str(dst))


# Per-channel quantisation cannot take a 1-D weight: /MatMul_4 is queries @ out_project.3.bias
# (768 values), and ONNX Runtime refuses its zero point at run time. It stays fp32.
PER_CHANNEL_EXCLUDE = ["/MatMul_4"]


def make_int8(src, dst, per_channel):
    from onnxruntime.quantization import QuantType, quantize_dynamic

    quantize_dynamic(str(src), str(dst), weight_type=QuantType.QInt8, per_channel=per_channel,
                     nodes_to_exclude=PER_CHANNEL_EXCLUDE if per_channel else None)


def describe(path):
    m = onnx.load(str(path), load_external_data=False)
    external = any(
        t.data_location == onnx.TensorProto.EXTERNAL for t in m.graph.initializer
    )
    ops = sorted({(n.domain or "ai.onnx", n.op_type) for n in m.graph.node})
    return {
        "bytes": path.stat().st_size,
        "sha256": sha256(path),
        "external_data": external,
        "opsets": {(o.domain or "ai.onnx"): o.version for o in m.opset_import},
        "operators": [f"{d}:{o}" for d, o in ops],
        "non_default_domain_operators": [f"{d}:{o}" for d, o in ops if d != "ai.onnx"],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="fp32,fp16,int8")
    a = ap.parse_args()
    ONNX_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = ONNX_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {"files": {}}
    manifest.update({
        "what": "GLiNER2-PII entity path as one ONNX graph; see tools/ner-spike/export/README.md",
        "source": {"repository": "fastino/gliner2-privacy-filter-PII-multi", "revision": REVISION,
                   "weights_sha256": sha256(MODEL_DIR / "model.safetensors")},
        "inputs": list(INPUTS), "outputs": list(OUTPUTS),
        "versions": {p: version(p) for p in ("gliner2", "torch", "transformers", "onnx", "onnxruntime")}
        | {"python": sys.version.split()[0], "platform": platform.platform()},
    })
    only = a.only.split(",")
    model = load_torch_model() if "fp32" in only else None
    fp32 = ONNX_DIR / FILES["fp32"]
    for precision in only:
        path = ONNX_DIR / FILES[precision]
        t0 = time.time()
        if precision == "fp32":
            export_fp32(model, path)
            how = (f"torch.onnx.export(dynamo=False, opset_version={OPSET}) of export.gliner_onnx.SpanGraph, "
                   "dynamic batch/tokens/words/labels/widths; onnx.checker full_check passed")
        elif precision == "fp16":
            make_fp16(fp32, path)
            how = "onnxruntime.transformers.float16.convert_float_to_float16(keep_io_types=True) of the fp32 file"
        else:
            per_channel = precision == "int8pc"
            make_int8(fp32, path, per_channel)
            how = (f"onnxruntime.quantization.quantize_dynamic(weight_type=QInt8, per_channel={per_channel}, nodes_to_exclude={PER_CHANNEL_EXCLUDE if per_channel else None}) "
                   "of the fp32 file; activations quantised at run time")
        entry = describe(path) | {"file": path.name, "precision": precision, "how": how,
                                  "seconds": round(time.time() - t0, 1)}
        if model is not None:
            entry["max_abs_logit_diff_vs_library_check_texts"] = check_against_library(model, path)
        manifest["files"][precision] = entry
        print(json.dumps({k: v for k, v in entry.items() if k != "operators"}, indent=1))
        manifest_path.write_text(json.dumps(manifest, indent=1) + "\n")


if __name__ == "__main__":
    main()
