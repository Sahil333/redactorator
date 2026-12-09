// The one place the tokenizer library is called. It is given the model's parsed files and fetches
// nothing itself.
import { Tokenizer } from "@huggingface/tokenizers";
import { isRecord } from "../../../model/guards";

/** The token ids of one part of the input, as the library's `tokenizer.tokenize` and `convert_tokens_to_ids` give them. */
export type Tokenize = (part: string) => number[];

// The library strips with JavaScript's whitespace, which holds U+FEFF, so a word that ends in it
// loses it; Python's tokenizer strips Unicode's White_Space, which does not. Every White_Space
// character is a space to the word splitter, so no part of the input starts or ends with one, and
// the step changes nothing in Python: without it, the two agree (decided by the owner, 9 Dec).
const isStrip = (step: unknown) => isRecord(step) && step.type === "Strip";

function withoutStrip(tokenizerJson: object): object {
  if (!isRecord(tokenizerJson)) return tokenizerJson;
  const { normalizer } = tokenizerJson;
  if (isStrip(normalizer)) return { ...tokenizerJson, normalizer: null };
  if (!isRecord(normalizer) || !Array.isArray(normalizer.normalizers)) return tokenizerJson;
  const steps: unknown[] = normalizer.normalizers;
  return { ...tokenizerJson, normalizer: { ...normalizer, normalizers: steps.filter((step) => !isStrip(step)) } };
}

export function tokenizer(tokenizerJson: object, tokenizerConfig: object): Tokenize {
  const library = new Tokenizer(withoutStrip(tokenizerJson), tokenizerConfig);
  return (part) => library.encode(part, { add_special_tokens: false }).ids;
}
