// The input as `gliner2` 2.2.0 lays it out for one entity task: `_transform_schema` and
// `_format_input_with_mapping` in processor.py. The library adds no `[CLS]` and no `[SEP]`, and
// tokenizes each part on its own.

/**
 * The parts of the input, in order: `(`, `[P]`, `entities`, `(`, each label after an `[E]`,
 * `)`, `)`, `[SEP_TEXT]`, then the words.
 */
export function layout(labels: readonly string[], words: readonly string[]): string[] {
  return ["(", "[P]", "entities", "(", ...labels.flatMap((label) => ["[E]", label]), ")", ")", "[SEP_TEXT]", ...words];
}
