// Digests that tell whether bytes or a stream stayed the same. Both sides of a comparison are
// taken by this code in one run, so a digest is never stored.
import type * as mupdf from "mupdf";

const OFFSET = 0x811c9dc5;
const PRIME = 0x01000193;

/** A 32-bit FNV-1a digest of `bytes`, four at a time, from `hash`, so parts can follow one another. */
export function digest(bytes: Uint8Array | Uint8ClampedArray, hash = OFFSET): number {
  const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  for (; at + 4 <= bytes.length; at += 4) hash = Math.imul(hash ^ words.getUint32(at, true), PRIME) >>> 0;
  for (; at < bytes.length; at++) hash = Math.imul(hash ^ (bytes[at] ?? 0), PRIME) >>> 0;
  return hash;
}

/** A digest of an indirect object as written: its dictionary or value, and a stream's bytes as stored. */
export function objectDigest(reference: mupdf.PDFObject, hash = OFFSET): number {
  const text = reference.resolve().toString();
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), PRIME) >>> 0;
  if (!reference.isStream()) return hash;
  const buffer = reference.readRawStream();
  try {
    return digest(buffer.asUint8Array(), hash);
  } finally {
    buffer.destroy();
  }
}
