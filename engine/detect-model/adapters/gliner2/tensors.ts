// The graph's inputs for one window, as `gliner2` 2.2.0 builds them: `_format_input_with_mapping`
// and `_pad_batch` in processor.py, read off its batch by `graph_feed` in tools/model/library.py.
// A batch of one, so nothing is padded.
import { layout, slots } from "./prompt";
import type { Tokenize } from "./tokens";

/** The graph's longest span, in words, as the model was trained (`MAX_WIDTH` in tools/model/library.py). */
export const maxWidth = 8;

/** One of the graph's int64 inputs: its values, row by row, and its shape. */
export interface Int64Tensor {
  readonly data: BigInt64Array;
  readonly dims: readonly number[];
}

/** The graph's inputs, by their names in the graph. */
export interface GraphInputs {
  readonly input_ids: Int64Tensor;
  readonly attention_mask: Int64Tensor;
  /** The position of each word's first token. */
  readonly word_index: Int64Tensor;
  readonly word_count: Int64Tensor;
  /** The position of each label's `[E]` marker. */
  readonly label_index: Int64Tensor;
  /** The position of the `[P]` marker. */
  readonly prompt_index: Int64Tensor;
  readonly span_widths: Int64Tensor;
}

const row = (values: readonly number[]): Int64Tensor => ({ data: BigInt64Array.from(values, BigInt), dims: [1, values.length] });
const column = (values: readonly number[]): Int64Tensor => ({ data: BigInt64Array.from(values, BigInt), dims: [values.length] });

/** The inputs that ask `labels` of `words`, the words' texts as `words` gives them. */
export function graphInputs(labels: readonly string[], words: readonly string[], tokenize: Tokenize): GraphInputs {
  const ids: number[] = [];
  // A part's position is where its first token goes. A part with no tokens keeps the position of
  // the next token, as the library's placeholder does.
  const firsts = layout(labels, words).map((part) => {
    const first = ids.length;
    ids.push(...tokenize(part));
    return first;
  });
  const at = slots(labels.length);
  const wordFirsts = firsts.slice(at.firstWord);
  return {
    input_ids: row(ids),
    attention_mask: row(ids.map(() => 1)),
    word_index: row(wordFirsts),
    word_count: column([wordFirsts.length]),
    label_index: row(at.labels.map((slot) => firsts[slot] ?? 0)),
    prompt_index: column([firsts[at.prompt] ?? 0]),
    span_widths: column(Array.from({ length: maxWidth }, (_, width) => width)),
  };
}
