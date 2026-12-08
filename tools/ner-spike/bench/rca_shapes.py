"""WebGPU memory RCA, step 1: every intermediate tensor of an ONNX file for real inputs.

    uv run python bench/rca_shapes.py <model.onnx> <bench-inputs dir>... [--labels trained42org] [--out out.json]

For each bench-inputs folder (export/prepare_bench.py layout), takes its longest window, fixes the
graph's input shapes to that window's, runs ONNX Runtime's symbolic shape inference, and lists each
node output's shape, type and bytes. Then two totals:
  - all intermediates of one run (what a runtime that frees nothing until the run ends would hold);
  - the largest set alive at once under eager freeing (a liveness pass over the stored node order:
    a tensor is alive from the node that makes it to the last node that reads it).
This is the exported graph, before the runtime's own graph optimisations, which can fuse nodes.
Subgraphs of If nodes are not walked; their outputs are counted at the If node.
"""

from __future__ import annotations

import argparse
import json
import re
from collections import defaultdict
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper
from onnxruntime.tools.symbolic_shape_infer import SymbolicShapeInference

SIZE = {TensorProto.FLOAT: 4, TensorProto.FLOAT16: 2, TensorProto.INT64: 8, TensorProto.INT32: 4, TensorProto.BOOL: 1,
        TensorProto.INT8: 1, TensorProto.UINT8: 1, TensorProto.DOUBLE: 8}
NAME = {v: k for k, v in TensorProto.DataType.items()}
# Ops whose output ONNX Runtime may alias to the input buffer (no new memory). Counted apart.
VIEWS = {"Reshape", "Squeeze", "Unsqueeze", "Identity", "Flatten"}


def longest_window(folder: Path, labels: str):
    index = json.loads((folder / labels / "index.json").read_text())
    w = max(index["windows"], key=lambda w: w["tokens"])
    return {name: spec["shape"] for name, spec in w["inputs"].items()}, w["tokens"], w["words"]


def layer_of(name: str) -> str:
    m = re.search(r"layer\.(\d+)", name)
    return f"layer {int(m.group(1)):02d}" if m else "outside the layers"


def account(model, shapes):
    m = onnx.ModelProto()
    m.CopyFrom(model)
    for i in m.graph.input:
        dims = i.type.tensor_type.shape.dim
        for d, v in zip(dims, shapes[i.name]):
            d.Clear()
            d.dim_value = int(v)
    inferred = SymbolicShapeInference.infer_shapes(m, auto_merge=True, guess_output_rank=False)
    info = {}
    for vi in list(inferred.graph.value_info) + list(inferred.graph.output):
        t = vi.type.tensor_type
        dims = [d.dim_value if d.HasField("dim_value") else None for d in t.shape.dim]
        info[vi.name] = (t.elem_type, dims)
    initializers = {i.name for i in inferred.graph.initializer}
    nodes = list(inferred.graph.node)
    made_at, last_use = {}, {}
    rows, unresolved = [], []
    for k, node in enumerate(nodes):
        for x in node.input:
            if x:
                last_use[x] = k
        for y in node.output:
            if not y:
                continue
            made_at[y] = k
            et, dims = info.get(y, (None, None))
            if dims is None or any(d is None for d in dims) or et not in SIZE:
                unresolved.append({"tensor": y, "node": node.name, "op": node.op_type, "dims": dims, "type": NAME.get(et)})
                continue
            n = int(np.prod(dims)) if dims else 1
            rows.append({"tensor": y, "node": node.name, "op": node.op_type, "shape": dims, "type": NAME[et], "bytes": n * SIZE[et],
                         "layer": layer_of(node.name)})
    for o in inferred.graph.output:
        last_use[o.name] = len(nodes)
    size = {r["tensor"]: r["bytes"] for r in rows if r["op"] not in VIEWS}
    # Eager liveness over the stored order.
    delta = defaultdict(int)
    for t, b in size.items():
        delta[made_at[t]] += b
        delta[last_use.get(t, made_at[t]) + 1] -= b
    live, peak, peak_at = 0, 0, 0
    for k in range(len(nodes) + 2):
        live += delta[k]
        if live > peak:
            peak, peak_at = live, k
    alive_at_peak = sorted((r for r in rows if made_at[r["tensor"]] <= peak_at <= last_use.get(r["tensor"], made_at[r["tensor"]])),
                           key=lambda r: -r["bytes"])
    per_layer = defaultdict(int)
    for r in rows:
        if r["op"] not in VIEWS:
            per_layer[r["layer"]] += r["bytes"]
    return {
        "nodes": len(nodes), "intermediates": len(rows), "unresolved": unresolved,
        "total_bytes": sum(size.values()), "view_bytes": sum(r["bytes"] for r in rows if r["op"] in VIEWS), "eager_peak_bytes": peak, "eager_peak_node": nodes[peak_at].name if peak_at < len(nodes) else "end",
        "alive_at_peak": [{k: r[k] for k in ("tensor", "op", "shape", "type", "bytes")} for r in alive_at_peak[:15]],
        "largest": sorted(rows, key=lambda r: -r["bytes"])[:40],
        "over_160mb": sum(1 for r in rows if r["bytes"] > 160 * 2**20 and r["op"] not in VIEWS),
        "over_160mb_bytes": sum(r["bytes"] for r in rows if r["bytes"] > 160 * 2**20 and r["op"] not in VIEWS),
        "by_op": dict(sorted(((op, sum(r["bytes"] for r in rows if r["op"] == op)) for op in {r["op"] for r in rows}), key=lambda x: -x[1])[:15]),
        "by_type": {t: sum(r["bytes"] for r in rows if r["type"] == t) for t in {r["type"] for r in rows}},
        "per_layer": dict(sorted(per_layer.items())),
        "initializer_bytes": sum(int(np.prod(i.dims)) * SIZE.get(i.data_type, 1) for i in inferred.graph.initializer),
        "rows": rows,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model")
    ap.add_argument("inputs", nargs="+")
    ap.add_argument("--labels", default="trained42org")
    ap.add_argument("--out")
    a = ap.parse_args()
    model = onnx.load(a.model)
    out = {}
    for folder in a.inputs:
        shapes, tokens, words = longest_window(Path(folder), a.labels)
        r = account(model, shapes)
        r.update(tokens=tokens, words=words, shapes=shapes)
        out[str(tokens)] = r
        gb = lambda b: f"{b / 2**30:.2f} GiB"
        print(f"\n== {tokens} tokens, {words} words, {shapes['label_index'][1]} labels: {r['nodes']} nodes, {r['intermediates']} sized, "
              f"{len(r['unresolved'])} unresolved")
        print(f"all intermediates {gb(r['total_bytes'])} (plus {gb(r['view_bytes'])} of Reshape/Squeeze/Unsqueeze/Identity outputs, counted as views); eager-liveness peak {gb(r['eager_peak_bytes'])} at {r['eager_peak_node']}; "
              f"{r['over_160mb']} tensors over 160 MiB ({gb(r['over_160mb_bytes'])}); weights {gb(r['initializer_bytes'])}")
        print("by type:", {k: gb(v) for k, v in r["by_type"].items()})
        print("by op:", {k: gb(v) for k, v in r["by_op"].items()})
        for row in r["largest"][:12]:
            print(f"  {row['bytes'] / 2**20:8.1f} MiB {row['type']:6} {str(row['shape']):24} {row['op']:16} {row['node']}")
        layers = [v for k, v in r["per_layer"].items() if k.startswith("layer")]
        if layers:
            print(f"per encoder layer: {len(layers)} layers, {gb(min(layers))}..{gb(max(layers))}; outside layers {gb(r['per_layer'].get('outside the layers', 0))}")
        if r["unresolved"]:
            print("unresolved (first 5):", r["unresolved"][:5])
    if a.out:
        Path(a.out).write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
