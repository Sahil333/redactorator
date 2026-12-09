// The words of a window as `gliner2` 2.2.0 reads them: `SchemaTransformer._normalize_text` and
// `_transform_record` in processor.py, with `WhitespaceTokenSplitter` of
// processing/word_splitter.py. The library matches its pattern on code points and counts them;
// JavaScript's `u` flag matches on code points too, and its positions are in UTF-16 units.

export interface Word {
  /** The word lower-cased, as the model is given it. */
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

// Python's `\s`: JavaScript's `\s` takes U+FEFF and not U+001C to U+001F or U+0085.
const space = String.raw`\t\n\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000`;
// The library's pattern is case-insensitive, and Python then also matches `[a-z]` to İ, ı, ſ and
// the Kelvin sign, and `s` to ſ. JavaScript's `i` flag does not match İ or ı, so the pattern spells
// each case out and takes no flag for it.
const latin = String.raw`a-zA-Z\u0130\u0131\u017f\u212a`;
// Python's `\w`, every combining mark, and the two joiners. Python's `\w` is the letters, the
// numbers and `_`: the same set as `\p{L}\p{N}_` wherever Python's Unicode tables assign a
// character.
const wordCharacter = String.raw`[\p{L}\p{N}\p{M}_\u200c\u200d]`;

const pattern = new RegExp(
  [
    String.raw`(?:[hH][tT][tT][pP][sS\u017f]?://|[wW][wW][wW]\.)[^${space}]+`,
    String.raw`[${latin}0-9._%+\-]+@[${latin}0-9.\-]+\.[${latin}]{2,}`,
    String.raw`@[${latin}0-9_]+`,
    String.raw`${wordCharacter}+(?:[\-_]${wordCharacter}+)*`,
    String.raw`[^${space}]`,
  ].join("|"),
  "gu",
);

/** The text's words, after the full stop the library adds to a text that does not end a sentence. That stop's word ends at the text's end. */
export function words(text: string): Word[] {
  const read = /[.!?]$/u.test(text) ? text : `${text}.`;
  return Array.from(read.matchAll(pattern), (match) => ({
    text: match[0].toLowerCase(),
    start: match.index,
    end: Math.min(match.index + match[0].length, text.length),
  }));
}
