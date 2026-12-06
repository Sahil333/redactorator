// The prepared bench inputs, as export/prepare_bench.py writes them (export/README.md, "Bench inputs"):
//
//   <inputs>/<label set>/index.json              labels, prompt_tokens, windows: [{ id, tokens, words,
//                                                  inputs: { name: { dtype, shape, offset, bytes } },
//                                                  outputs: { precision: { name: {...} } } }]
//   <inputs>/<label set>/inputs.bin              every window's graph inputs, little-endian, back to back
//   <inputs>/<label set>/outputs.<precision>.bin Python ONNX Runtime's outputs (CPU provider)
//
// The page fetches the same files through the server's /inputs/ root.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function labelSets(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((d) => existsSync(join(dir, d, "index.json"))).sort();
}

export function readIndex(dir, labelSet) {
  return JSON.parse(readFileSync(join(dir, labelSet, "index.json"), "utf8"));
}

const blobs = new Map();
export function readFloat32(dir, labelSet, precision, spec) {
  if (spec.dtype !== "float32") throw new Error(`expected float32, got ${spec.dtype}`);
  const path = join(dir, labelSet, `outputs.${precision}.bin`);
  if (!blobs.has(path)) blobs.set(path, readFileSync(path));
  const b = blobs.get(path).subarray(spec.offset, spec.offset + spec.bytes);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
export const forgetBlobs = () => blobs.clear();

export function fromB64(b64) {
  const b = Buffer.from(b64, "base64");
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
}
