// The OCR engine's self-test (docs/designs/ocr-and-images.md, slice S5): one made-up picture, read
// when the engine loads, before any page. It shows that the models and the steps around them read
// on this computer as they did when tools/ocr/reference.py made the picture and its words.
import selfTest from "./assets/self-test.json";
import type { EnginePixels, EngineWord } from "./ocrEngine";

/** How far, in pixels, a word's corner may lie from where the reference read it: a pixel, as parity's, and one more for the runtime's own sums on another machine. */
const TOLERANCE = 2;

/** The picture's grey levels, stored deflated in base64, as red, green, blue and opaque alpha. */
async function picture(): Promise<EnginePixels> {
  const stored = new Blob([Uint8Array.from(atob(selfTest.grey), (char) => char.charCodeAt(0))]);
  const grey = new Uint8Array(await new Response(stored.stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const rgba = new Uint8ClampedArray(selfTest.width * selfTest.height * 4);
  for (const [at, level] of grey.entries()) rgba.set([level, level, level, 255], at * 4);
  return { width: selfTest.width, height: selfTest.height, rgba };
}

type Expected = (typeof selfTest.words)[number];

const cornerNear = ([x, y]: readonly [number, number], [ex = Infinity, ey = Infinity]: readonly number[] = []) => Math.hypot(x - ex, y - ey) <= TOLERANCE;

/** Whether `word` is the expected one: its text, its line, and each corner in its place. */
const isExpected = (word: EngineWord | undefined, expected: Expected) =>
  word?.text === expected.text && word.line === expected.line && word.quad.every((corner, at) => cornerNear(corner, expected.quad[at]));

/** Whether `read` gives the picture's words, in order, each in its place. Throws when `read` does. */
export async function passesSelfTest(read: (pixels: EnginePixels) => Promise<readonly EngineWord[]>): Promise<boolean> {
  const words = await read(await picture());
  return words.length === selfTest.words.length && selfTest.words.every((expected, at) => isExpected(words[at], expected));
}
