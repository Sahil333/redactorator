// Step 1 of the GLiNER2 adapter (docs/designs/model-stage.md, Technical Plan, section 6): a page's
// string cut into the windows the model reads, each within a number of tokens counted as steps 3
// to 5 count them, the label list included.
//
// Every character that is not a space to the word splitter is inside one of its words, so a cut
// between two words splits none, and the words of a window are the page's words between its
// edges. A window ends at a line end where a line fits; else at a space; else between two words
// with nothing between them; and inside a word only when that word alone passes the limit.
import { layout } from "./prompt";
import type { Tokenize } from "./tokens";
import { words, type Word } from "./words";

/** A window: its start and end in the page's string, in UTF-16 units. */
export interface Window {
  readonly start: number;
  readonly end: number;
}

/** What counting a window's tokens needs of the model. */
export interface Counted {
  readonly labels: readonly string[];
  readonly tokenize: Tokenize;
}

/** The tokens of a text's words as the window reads them, the full stop the library adds included. */
const wordTokens = (text: string, tokenize: Tokenize) => words(text).reduce((sum, word) => sum + tokenize(word.text).length, 0);

/** The words of `text` from `at` on, at their places in `text`, without the full stop the library adds. */
const wordsFrom = (text: string, at: number): Word[] =>
  words(text.slice(at))
    .filter(({ start }) => start < text.length - at)
    .map((word) => ({ ...word, start: word.start + at, end: word.end + at }));

/** How a window may end after `words[end - 1]`: 2 at a line end or the page's end, 1 at a space, 0 between words with nothing between them. */
function cutAt(text: string, words: readonly Word[], end: number): number {
  const next = words[end];
  if (next === undefined) return 2;
  const between = text.slice(words[end - 1]?.end, next.start);
  return between.includes("\n") ? 2 : Number(between !== "");
}

/**
 * The end of the window that starts at `words[0]`: at the last cut of the best kind before the
 * first of that kind that passes `budget`, the tokens left once the label list is counted.
 * Undefined when the first word alone passes it.
 */
function windowEnd(text: string, words: readonly Word[], budget: number, tokenize: Tokenize): number | undefined {
  for (const kind of [2, 1, 0]) {
    let fitting: number | undefined;
    // The tokens of the words before the last one; the last is counted with the full stop the
    // library adds after it when it does not end a sentence.
    let before = 0;
    for (const [at, word] of words.entries()) {
      if (before > budget) break;
      if (cutAt(text, words, at + 1) >= kind) {
        if (before + wordTokens(text.slice(word.start, word.end), tokenize) > budget) break;
        fitting = word.end;
      }
      before += tokenize(word.text).length;
    }
    if (fitting !== undefined) return fitting;
  }
  return undefined;
}

/** The end of the longest start of `word`, whole characters, that fits `budget`; one character when none does, so the cutting moves on. */
function insideWord(text: string, word: Word, budget: number, tokenize: Tokenize): number {
  const ends: number[] = [];
  let end = word.start;
  for (const character of text.slice(word.start, word.end)) ends.push((end += character.length));
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (wordTokens(text.slice(word.start, ends[middle]), tokenize) <= budget) low = middle;
    else high = middle - 1;
  }
  return ends[low] ?? word.end;
}

/** The windows of a page's string, in order, none overlapping. A page with no word has none. */
export function windows(text: string, model: Counted, limit: number): Window[] {
  const budget = limit - layout(model.labels, []).reduce((sum, part) => sum + model.tokenize(part).length, 0);
  const found: Window[] = [];
  for (let at = 0; ; ) {
    const rest = wordsFrom(text, at);
    const [first] = rest;
    if (first === undefined) return found;
    at = windowEnd(text, rest, budget, model.tokenize) ?? insideWord(text, first, budget, model.tokenize);
    found.push({ start: first.start, end: at });
  }
}
