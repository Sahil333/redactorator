"""WebGPU memory RCA, graph change: replace DeBERTa's expanded int64 gather index with a flat Gather.

    uv run python bench/rca_graph.py [--src int8emb] [--name int8embgather] [--check DIR...]

In every attention layer the exported graph computes c2p and p2c scores with
GatherElements(data [heads, n, 2s], indices Expand([1, n, n] -> [heads, n, n])), so it materialises a
[heads, n, n] int64 index twice per layer (384 MiB each at 2,048 tokens). The same values come from

    flat = data.reshape(heads, n * 2s)
    index = (position [n, n] + row * 2s).reshape(n * n)        # int64, [n * n], shared by every head
    out = Gather(flat, index, axis=1).reshape(heads, n, n)

which is exact (the same elements are picked), so outputs must be identical. Writes
models/onnx/gliner2-pii.<name>.onnx and a manifest entry, then checks the outputs against the source
file with Python ONNX Runtime on every window of the given bench-inputs folders.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
import onnx
from onnx import helper, numpy_helper

ONNX_DIR = Path.home() / "redactorator-data" / "phase-6" / "models" / "onnx"


def rewrite(m):
    g = m.graph
    nodes = list(g.node)
    by_out = {o: n for n in nodes for o in n.output}
    drop, add = set(), {}
    consts = [numpy_helper.from_array(np.array(v, dtype=np.int64), f"__rca_{k}") for k, v in
              {"zero": 0, "one": 1, "i0": [0], "i1": [1], "i2": [2], "m1": [-1], "ax0": [0], "ax1": [1]}.items()]
    count = 0
    for n in nodes:
        if n.op_type != "GatherElements" or "/attention/self/" not in n.name:
            continue
        ex = by_out.get(n.input[1])
        if ex is None or ex.op_type != "Expand":
            continue
        data, pos, target = n.input[0], ex.input[0], ex.input[1]
        p = f"{n.name}__flat"
        new = [
            helper.make_node("Shape", [data], [f"{p}/shape"], name=f"{p}/Shape"),
            helper.make_node("Gather", [f"{p}/shape", "__rca_one"], [f"{p}/n"], axis=0, name=f"{p}/n"),
            helper.make_node("Gather", [f"{p}/shape", "__rca_i2"], [f"{p}/w1"], axis=0, name=f"{p}/w"),
            helper.make_node("Gather", [f"{p}/shape", "__rca_i0"], [f"{p}/h1"], axis=0, name=f"{p}/h"),
            helper.make_node("Range", ["__rca_zero", f"{p}/n", "__rca_one"], [f"{p}/rows"], name=f"{p}/Range"),
            helper.make_node("Unsqueeze", [f"{p}/rows", "__rca_ax1"], [f"{p}/rows2"], name=f"{p}/Unsqueeze"),
            helper.make_node("Mul", [f"{p}/rows2", f"{p}/w1"], [f"{p}/offset"], name=f"{p}/Mul"),
            helper.make_node("Squeeze", [pos, "__rca_ax0"], [f"{p}/pos2"], name=f"{p}/Squeeze"),
            helper.make_node("Add", [f"{p}/pos2", f"{p}/offset"], [f"{p}/index2"], name=f"{p}/Add"),
            helper.make_node("Reshape", [f"{p}/index2", "__rca_m1"], [f"{p}/index"], name=f"{p}/ReshapeIndex"),
            helper.make_node("Concat", [f"{p}/h1", "__rca_m1"], [f"{p}/flatshape"], axis=0, name=f"{p}/Concat"),
            helper.make_node("Reshape", [data, f"{p}/flatshape"], [f"{p}/data"], name=f"{p}/ReshapeData"),
            helper.make_node("Gather", [f"{p}/data", f"{p}/index"], [f"{p}/picked"], axis=1, name=f"{p}/Gather"),
            helper.make_node("Reshape", [f"{p}/picked", target], [n.output[0]], name=f"{p}/ReshapeOut"),
        ]
        add[n.name] = new
        drop.update({n.name, ex.name})
        count += 1
    out = []
    for n in nodes:
        if n.name in add:
            out.extend(add[n.name])
        elif n.name not in drop:
            out.append(n)
    del g.node[:]
    g.node.extend(out)
    g.initializer.extend(consts)
    return count


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def check(src, dst, folders, labels="trained42org"):
    import onnxruntime as ort
    a = ort.InferenceSession(str(src), providers=["CPUExecutionProvider"])
    b = ort.InferenceSession(str(dst), providers=["CPUExecutionProvider"])
    worst = 0.0
    n = 0
    for folder in folders:
        d = Path(folder) / labels
        index = json.loads((d / "index.json").read_text())
        blob = (d / "inputs.bin").read_bytes()
        for w in index["windows"]:
            feed = {k: np.frombuffer(blob, dtype=np.int64, count=s["bytes"] // 8, offset=s["offset"]).reshape(s["shape"]) for k, s in w["inputs"].items()}
            for x, y in zip(a.run(None, feed), b.run(None, feed)):
                fin = np.isfinite(x)
                assert (fin == np.isfinite(y)).all(), "-inf cells differ"
                worst = max(worst, float(np.abs(x[fin] - y[fin]).max()) if fin.any() else 0.0)
            n += 1
    return {"windows": n, "max_abs_diff": worst}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="int8emb")
    ap.add_argument("--name", default="int8embgather")
    ap.add_argument("--check", nargs="*", default=[])
    a = ap.parse_args()
    manifest_path = ONNX_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    src = ONNX_DIR / manifest["files"][a.src]["file"]
    dst = ONNX_DIR / f"gliner2-pii.{a.name}.onnx"
    t0 = time.time()
    m = onnx.load(str(src))
    count = rewrite(m)
    onnx.checker.check_model(m)
    onnx.save(m, str(dst))
    print(f"rewrote {count} GatherElements; wrote {dst} ({dst.stat().st_size} bytes) in {time.time() - t0:.1f} s")
    result = check(src, dst, a.check) if a.check else None
    print("check against", a.src, result)
    manifest = json.loads(manifest_path.read_text())  # re-read: another agent may have written it meanwhile
    manifest["files"][a.name] = {
        "file": dst.name, "bytes": dst.stat().st_size, "sha256": sha256(dst), "precision": a.name,
        "how": (f"{a.src} with each attention layer's GatherElements over an Expand-ed [heads, n, n] int64 index replaced by "
                "Reshape + Gather(axis=1) over a flat [n*n] index (bench/rca_graph.py, WebGPU memory RCA); exact"),
        "rewritten_nodes": count, "check_vs_source": result,
    }
    manifest_path.write_text(json.dumps(manifest, indent=1) + "\n")


if __name__ == "__main__":
    main()
