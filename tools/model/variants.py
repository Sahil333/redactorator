"""Makes the file the app ships from the 32-bit export: the word-embedding table stored at 8 bits,
everything else unchanged. models/export/full.onnx in, models/export/model.onnx out.

    uv run --project tools/model --group export python tools/model/variants.py

The table holds most of the model's weights. It is stored as int8 with one float32 scale
per row (the row's largest magnitude over 127). The graph gathers the int8 rows and their scales
for the window's tokens and multiplies them back to float32, so no operator computes at 8 bits.
On the spike's 888 windows this moved a probability by at most 0.15, and person and address recall
and precision by at most 0.003 (phase-6-research/gliner2-spike.md, on the spike's branch).
"""

import sys

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

from datafolder import FULL, MODEL, sha256

TABLE = "encoder.embeddings.word_embeddings.weight"


def narrow_table(model: onnx.ModelProto) -> onnx.ModelProto:
    """Replaces the table with int8 rows and a scale per row, and its one Gather with a gather of
    each, a cast and a multiply. The new names are the spike's, so the bytes can be compared."""
    graph = model.graph
    table = next((tensor for tensor in graph.initializer if tensor.name == TABLE), None)
    gather = next((node for node in graph.node if node.op_type == "Gather" and node.input[0] == TABLE), None)
    if table is None or gather is None:
        raise ValueError(f"the graph has no table {TABLE} read by one Gather: it is not export.py's graph; "
                         "run export.py again")
    rows, ids, out = numpy_helper.to_array(table), gather.input[1], gather.output[0]

    largest = np.abs(rows).max(axis=1)
    scale = np.where(largest > 0, largest / 127.0, 1.0).astype(np.float32)
    narrow = np.clip(np.rint(rows / scale[:, None]), -127, 127).astype(np.int8)
    initializers = [tensor for tensor in graph.initializer if tensor.name != TABLE] + [
        numpy_helper.from_array(narrow, TABLE + "__q"),
        numpy_helper.from_array(scale, TABLE + "__scale"),
        numpy_helper.from_array(np.array([-1], np.int64), TABLE + "__axis"),
    ]
    widen = [
        helper.make_node("Gather", [TABLE + "__q", ids], [out + "__q"], axis=0, name=gather.name + "__q"),
        helper.make_node("Gather", [TABLE + "__scale", ids], [out + "__s"], axis=0, name=gather.name + "__s"),
        helper.make_node("Cast", [out + "__q"], [out + "__qf"], to=TensorProto.FLOAT, name=gather.name + "__cast"),
        helper.make_node("Unsqueeze", [out + "__s", TABLE + "__axis"], [out + "__s1"], name=gather.name + "__unsq"),
        helper.make_node("Mul", [out + "__qf", out + "__s1"], [out], name=gather.name + "__mul"),
    ]
    nodes = [new for node in graph.node for new in (widen if node is gather else [node])]
    del graph.initializer[:]
    graph.initializer.extend(initializers)
    del graph.node[:]
    graph.node.extend(nodes)
    return model


def main() -> None:
    if not FULL.exists():
        sys.exit(f"{FULL} is missing: run export.py first")
    unchecked = MODEL.with_name(MODEL.name + ".part")  # takes MODEL's name only once it is checked
    onnx.save(narrow_table(onnx.load(str(FULL))), str(unchecked))
    onnx.checker.check_model(str(unchecked))
    unchecked.rename(MODEL)
    print(f"{MODEL}: {MODEL.stat().st_size} bytes, SHA-256 {sha256(MODEL)}")


if __name__ == "__main__":
    main()
