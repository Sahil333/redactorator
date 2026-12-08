"""Smaller files than fp32 that keep the browser right: built from the fp32 file, one entry each in
models/onnx/manifest.json.

    uv run python -m export.variants [--only fp16w,int8w,fp16mix,fp16mixln]

- fp16w     weights stored as float16, a Cast to float32 after each; every operator computes in fp32.
- int8w     MatMul/Gemm/Gather weights stored as int8, symmetric, one scale per output channel (per
            row for the embedding table), DequantizeLinear to float32; activations untouched.
- fp16mix   float16 conversion with the shape-only subgraph (DeBERTa's relative-position buckets:
            Range, Log, Div, Ceil, Sign ... computed from sequence length) kept in fp32.
- fp16mixln fp16mix plus every LayerNormalization kept in fp32.
- fp16head  fp16mix plus every node outside the encoder (gathers, count head, label queries, span
            scorer) kept in fp32: the encoder alone computes in float16.
- fp16emb   only the word-embedding table (192 M of the 307 M parameters) stored as float16; the Gather
            reads float16 rows and a Cast widens them; everything else as fp32. Nothing computes in fp16.
- int8emb   the same table as int8, one scale per row; Gather the int8 rows and their scales, widen and
            multiply. Everything else as fp32.
"""

from __future__ import annotations

import argparse
import json
import time

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

from export.export import describe
from export.gliner_onnx import FILES, ONNX_DIR

VARIANTS = {k: FILES[k] for k in ("fp16w", "int8w", "fp16mix", "fp16mixln", "fp16head", "fp16emb", "int8emb")}
BIG = 1024  # initializers with fewer elements stay fp32


def load_fp32():
    return onnx.load(str(ONNX_DIR / FILES["fp32"]))


def fp16_weights(m):
    casts, inits = [], []
    for t in m.graph.initializer:
        a = numpy_helper.to_array(t)
        if a.dtype == np.float32 and a.size >= BIG:
            inits.append(numpy_helper.from_array(a.astype(np.float16), t.name + "__f16"))
            casts.append(helper.make_node("Cast", [t.name + "__f16"], [t.name], to=TensorProto.FLOAT, name=t.name + "__cast"))
        else:
            inits.append(t)
    return replace(m, inits, casts)


def replace(m, inits, new_nodes):
    del m.graph.initializer[:]
    m.graph.initializer.extend(inits)
    nodes = list(m.graph.node)
    del m.graph.node[:]
    m.graph.node.extend(new_nodes + nodes)
    return m


def int8_weights(m):
    """Per-channel symmetric int8 for weights of MatMul (B, axis 1), Gemm (B, axis 0 if transB) and
    Gather (data, axis 0). Returns the model and what was left wide and why."""
    axes, wide = {}, []
    for n in m.graph.node:
        if n.op_type == "MatMul":
            axes.setdefault(n.input[1], set()).add(1)
        elif n.op_type == "Gemm":
            tb = next((a.i for a in n.attribute if a.name == "transB"), 0)
            axes.setdefault(n.input[1], set()).add(0 if tb else 1)
        elif n.op_type == "Gather":
            axes.setdefault(n.input[0], set()).add(0)
    dqs, inits = [], []
    for t in m.graph.initializer:
        a = numpy_helper.to_array(t)
        ax = axes.get(t.name)
        if a.dtype != np.float32 or a.size < BIG or not ax or len(ax) != 1 or a.ndim != 2:
            if a.dtype == np.float32 and a.size >= BIG and a.ndim > 1:
                wide.append({"name": t.name, "shape": list(a.shape), "why": "not read directly by MatMul/Gemm/Gather (sliced or normalised first)"})
            inits.append(t)
            continue
        axis = ax.pop()
        amax = np.abs(a).max(axis=1 - axis)
        scale = np.where(amax > 0, amax / 127.0, 1.0).astype(np.float32)
        q = np.clip(np.rint(a / (scale[None, :] if axis == 1 else scale[:, None])), -127, 127).astype(np.int8)
        inits += [numpy_helper.from_array(q, t.name + "__q"), numpy_helper.from_array(scale, t.name + "__scale"),
                  numpy_helper.from_array(np.zeros_like(scale, dtype=np.int8), t.name + "__zp")]
        dqs.append(helper.make_node("DequantizeLinear", [t.name + "__q", t.name + "__scale", t.name + "__zp"], [t.name],
                                    axis=axis, name=t.name + "__dq"))
    return replace(m, inits, dqs), wide


EMB = "encoder.embeddings.word_embeddings.weight"


def narrow_embedding(m, kind):
    """Store the word-embedding table narrow and widen only the gathered rows."""
    table = next(t for t in m.graph.initializer if t.name == EMB)
    a = numpy_helper.to_array(table)
    gather = next(n for n in m.graph.node if n.op_type == "Gather" and n.input[0] == EMB)
    out, ids = gather.output[0], gather.input[1]
    inits = [t for t in m.graph.initializer if t.name != EMB]
    if kind == "fp16":
        inits.append(numpy_helper.from_array(a.astype(np.float16), EMB + "__f16"))
        new = [helper.make_node("Gather", [EMB + "__f16", ids], [out + "__f16"], axis=0, name=gather.name + "__f16"),
               helper.make_node("Cast", [out + "__f16"], [out], to=TensorProto.FLOAT, name=gather.name + "__cast")]
    else:
        amax = np.abs(a).max(axis=1)
        scale = np.where(amax > 0, amax / 127.0, 1.0).astype(np.float32)
        q = np.clip(np.rint(a / scale[:, None]), -127, 127).astype(np.int8)
        inits += [numpy_helper.from_array(q, EMB + "__q"), numpy_helper.from_array(scale, EMB + "__scale"),
                  numpy_helper.from_array(np.array([-1], np.int64), EMB + "__axis")]
        new = [helper.make_node("Gather", [EMB + "__q", ids], [out + "__q"], axis=0, name=gather.name + "__q"),
               helper.make_node("Gather", [EMB + "__scale", ids], [out + "__s"], axis=0, name=gather.name + "__s"),
               helper.make_node("Cast", [out + "__q"], [out + "__qf"], to=TensorProto.FLOAT, name=gather.name + "__cast"),
               helper.make_node("Unsqueeze", [out + "__s", EMB + "__axis"], [out + "__s1"], name=gather.name + "__unsq"),
               helper.make_node("Mul", [out + "__qf", out + "__s1"], [out], name=gather.name + "__mul")]
    nodes = []
    for n in m.graph.node:
        nodes += new if n is gather else [n]
    del m.graph.initializer[:]
    m.graph.initializer.extend(inits)
    del m.graph.node[:]
    m.graph.node.extend(nodes)
    return m


def shape_only_nodes(m):
    """Nodes whose every input comes from shapes, constants or initializers, never from data."""
    data = {i.name for i in m.graph.input}
    names = []
    for n in m.graph.node:  # the exporter writes nodes in topological order
        if n.op_type != "Shape" and any(i in data for i in n.input):
            data.update(n.output)
        elif n.op_type == "If":
            data.update(n.output)
        else:
            names.append(n.name)
    return names


def fp16_mixed(m, layernorm, head=False):
    from onnxruntime.transformers.float16 import DEFAULT_OP_BLOCK_LIST, convert_float_to_float16

    ops = list(DEFAULT_OP_BLOCK_LIST) + (["LayerNormalization"] if layernorm else [])
    m = convert_float_to_float16(m, keep_io_types=True, op_block_list=ops, node_block_list=shape_only_nodes(m)
                                 + (head_nodes(m.graph) if head else []))
    return toposort(m)  # the converter appends its Cast nodes after their users when nodes are blocked


def head_nodes(graph):
    """Names of nodes outside the encoder. The one If (a Squeeze of the prompt vector, exact in any
    precision) is left to the converter: blocking it or its branch makes a graph ORT rejects."""
    return [n.name for n in graph.node if not n.name.startswith("/encoder/") and n.op_type != "If"]


def toposort(m):
    have = {i.name for i in m.graph.input} | {t.name for t in m.graph.initializer} | {""}
    pending, ordered = list(m.graph.node), []
    while pending:
        rest = []
        for n in pending:
            (ordered if all(i in have for i in n.input) else rest).append(n)
            if ordered and ordered[-1] is n:
                have.update(n.output)
        if len(rest) == len(pending):
            raise ValueError(f"cannot order {len(rest)} nodes, e.g. {rest[0].name}")
        pending = rest
    del m.graph.node[:]
    m.graph.node.extend(ordered)
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default=",".join(VARIANTS))
    a = ap.parse_args()
    manifest_path = ONNX_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    for name in a.only.split(","):
        t0, path, extra = time.time(), ONNX_DIR / VARIANTS[name], {}
        if name == "fp16w":
            m, how = fp16_weights(load_fp32()), "float initializers >= 1024 elements stored as float16, Cast to float32 after each; all compute in fp32"
        elif name == "int8w":
            m, wide = int8_weights(load_fp32())
            how = "MatMul/Gemm/Gather weights int8, symmetric per output channel (per row for Gather), DequantizeLinear to float32; activations and other tensors fp32"
            extra["left_fp32"] = wide
        elif name in ("fp16emb", "int8emb"):
            m = narrow_embedding(load_fp32(), name[:-3])
            how = (f"word-embedding table stored as {'float16' if name == 'fp16emb' else 'int8 with one fp32 scale per row'}; "
                   "the Gather reads narrow rows that are then widened to fp32; every other tensor and operator as the fp32 file")
        else:
            m = fp16_mixed(load_fp32(), name == "fp16mixln", name == "fp16head")
            how = ("onnxruntime float16 converter, keep_io_types, node_block_list = the shape-only subgraph (relative-position buckets)"
                   + (", op_block_list adds LayerNormalization" if name == "fp16mixln" else "")
                   + (", and every node outside /encoder/ (the head) kept in fp32" if name == "fp16head" else ""))
        onnx.save(m, str(path))
        onnx.checker.check_model(str(path))
        entry = describe(path) | {"file": path.name, "precision": name, "how": how, "seconds": round(time.time() - t0, 1)} | extra
        manifest["files"][name] = entry
        manifest_path.write_text(json.dumps(manifest, indent=1) + "\n")
        print(name, entry["bytes"], entry["sha256"][:12], entry["non_default_domain_operators"], extra or "")


if __name__ == "__main__":
    main()
