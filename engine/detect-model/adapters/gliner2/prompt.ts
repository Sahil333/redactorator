// The input as `gliner2` 2.2.0 lays it out for one entity task: `_transform_schema` and
// `_format_input_with_mapping` in processor.py. The library adds no `[CLS]` and no `[SEP]`, and
// tokenizes each part on its own.

const head = ["(", "[P]", "entities", "("];
const tail = [")", ")", "[SEP_TEXT]"];

export function layout(labels: readonly string[], words: readonly string[]): string[] {
  return [...head, ...labels.flatMap((label) => ["[E]", label]), ...tail, ...words];
}

/**
 * The parts of `layout` the library reads positions at: the `[P]` marker, each label's `[E]`
 * marker, and the first word. It finds the markers by their place in the layout, never by their
 * token, so a label that holds `[E]` adds no label.
 */
export function slots(labels: number): { readonly prompt: number; readonly labels: number[]; readonly firstWord: number } {
  return {
    prompt: head.indexOf("[P]"),
    labels: Array.from({ length: labels }, (_, label) => head.length + 2 * label),
    firstWord: head.length + 2 * labels + tail.length,
  };
}
