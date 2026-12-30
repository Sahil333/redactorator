// The graph's answer for one window turned into spans, as `gliner2` 2.2.0 decodes an entity task:
// `_extract_span_result`, `_extract_entities` and `_find_spans` in inference/runtime.py, and
// `finalize_spans` in inference/candidate_decoder.py with no overlap policy, the span model's
// default.
import type { PartsRead } from "../../../model/detection";
import { maxWidth } from "./tensors";
import type { Word } from "./words";

/** The lowest threshold any kind has: the adapter returns every span that scores at least this. */
export const floor = 0.5;

/** The graph's outputs, by their names in the graph, each row by row. */
export interface GraphOutputs {
  /** [1, labels, words, widths]: a span's logit by its label, its first word and its width less one. */
  readonly span_logits: Float32Array;
  /** [1, 20]: the model's count of entities; 0 when it says the text has none. */
  readonly count_logits: Float32Array;
}

/** A span the model found, with its start and end in UTF-16 units of the window's text. */
export interface Span {
  readonly label: string;
  readonly score: number;
  readonly start: number;
  readonly end: number;
}

/** How far a page has been read, in windows, and every span found in those read. */
export interface ReadSoFar extends PartsRead {
  readonly spans: readonly Span[];
}

/** Whether the model's count is 0, read as NumPy's `argmax` reads it: the first index of the largest value. */
const countsNone = (logits: Float32Array) => logits.indexOf(Math.max(...logits)) === 0;

// The library takes the sigmoid in 32 bits and compares that with the floor.
const probability = (logit: number) => Math.fround(1 / (1 + Math.exp(-logit)));

/** Every span of one label at or above the floor, in the library's order: by first word, then by width. */
function candidates(label: string, logits: Float32Array, words: readonly Word[]): Span[] {
  const found: Span[] = [];
  words.forEach((first, at) => {
    for (const [width, last] of words.slice(at, at + maxWidth).entries()) {
      const score = probability(logits[at * maxWidth + width] ?? Number.NaN);
      // The library drops a span whose text is empty once stripped. A word holds no space, so
      // only the full stop it adds, whose word is empty, makes one.
      if (score >= floor && last.end > first.start) found.push({ label, score, start: first.start, end: last.end });
    }
  });
  return found;
}

/** Highest score first, keeping the scan order on a tie; a span that overlaps one kept is dropped. */
function withoutOverlaps(spans: readonly Span[]): Span[] {
  const kept: Span[] = [];
  for (const span of [...spans].sort((a, b) => b.score - a.score)) {
    if (!kept.some((other) => span.start < other.end && other.start < span.end)) kept.push(span);
  }
  return kept;
}

/**
 * The spans the graph's `outputs` give for `words`, asked `labels`. Overlaps are removed within a
 * label only: the same text can come back under two labels. Throws when the answer is not of the
 * size the window asked or holds a value that is not a number.
 */
export function decode(labels: readonly string[], words: readonly Word[], outputs: GraphOutputs): Span[] {
  const { span_logits: spanLogits, count_logits: countLogits } = outputs;
  const perLabel = words.length * maxWidth;
  if (spanLogits.length !== labels.length * perLabel || countLogits.length === 0) throw new Error("The model's answer is not the size the window asked");
  if (spanLogits.some(Number.isNaN) || countLogits.some(Number.isNaN)) throw new Error("The model's answer holds a value that is not a number");
  if (countsNone(countLogits)) return [];
  return labels.flatMap((label, at) => withoutOverlaps(candidates(label, spanLogits.subarray(at * perLabel, (at + 1) * perLabel), words)));
}
