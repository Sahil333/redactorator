// The probe the model worker starts its runtime with (docs/designs/model-stage.md, Technical Plan,
// section 5, "Loading", step 1): a graph of 68 bytes with one node, `y = x × x` over four floats.
// A session made from it and run once shows that the runtime starts, before any model is read.
//
// The bytes were made once with the `onnx` Python package, which prints them as hex:
//
//   uv run --with onnx==1.19.1 python -c 'import onnx; from onnx import TensorProto as T, helper as h; v = lambda n: h.make_tensor_value_info(n, T.FLOAT, [4]); m = h.make_model(h.make_graph([h.make_node("Mul", ["x", "x"], ["y"])], "probe", [v("x")], [v("y")]), opset_imports=[h.make_opsetid("", 17)], ir_version=8); onnx.checker.check_model(m); print(m.SerializeToString().hex())'
const graphHex =
  "08083a390a0e0a01780a017812017922034d756c120570726f62655a0f0a0178120a0a08080112040a020804620f0a0179120a0a08080112040a02080442040a001011";

export const probe = {
  graph: Uint8Array.from(graphHex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16)),
  input: { name: "x", values: [1, 2, 3, 4] },
  output: "y",
} as const;

/** Whether `values`, what the graph gave for its output, is each input value times itself. */
export const answersProbe = (values: unknown): boolean =>
  values instanceof Float32Array && values.length === probe.input.values.length && probe.input.values.every((value, index) => values[index] === value * value);
