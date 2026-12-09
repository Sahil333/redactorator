// The one place the tokenizer library is called. It is given the model's parsed files and fetches
// nothing itself.
import { Tokenizer } from "@huggingface/tokenizers";

export interface Token {
  readonly id: number;
  /** The vocabulary's piece for `id`: `[UNK]` for a piece the vocabulary lacks. */
  readonly piece: string;
}

/** The tokens of one part of the input, as the library's `tokenizer.tokenize` and `convert_tokens_to_ids` give them. */
export type Tokenize = (part: string) => Token[];

export function tokenizer(tokenizerJson: object, tokenizerConfig: object): Tokenize {
  const library = new Tokenizer(tokenizerJson, tokenizerConfig);
  return (part) =>
    library.encode(part, { add_special_tokens: false }).ids.map((id) => ({ id, piece: library.id_to_token(id) ?? "" }));
}
