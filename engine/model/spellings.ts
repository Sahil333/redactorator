// Whether texts read alike, so that they are likely one value spelled in several ways, and which
// spelling to offer as the main one (docs/designs/phased-workbench.md, section 5). Pure functions.
import type { MarkType } from "./markTypes";

const isLetterOrDigit = /[\p{L}\p{N}]/u;
const isDigit = /\p{N}/u;

const lettersOf = (text: string): string[] => [...text.normalize("NFKC").toUpperCase()].filter((c) => isLetterOrDigit.test(c));

/** The digits a scan reads for a letter, and the letters it reads for one another. */
const mixedUp: ReadonlyMap<string, string> = new Map([["0", "O"], ["1", "I"], ["5", "S"]]);

/** From this share of digits on, one character more, less or other is another number. */
const NUMBER_SHARE = 1 / 3;
const isNumber = (letters: readonly string[]) => letters.filter((c) => isDigit.test(c)).length >= letters.length * NUMBER_SHARE;

/** The shortest text in which one letter other may be the same name. */
const SHORTEST = 6;

/** What is left of `a` and of `b` between what they begin and what they end alike. */
function between(a: readonly string[], b: readonly string[]): readonly [readonly string[], readonly string[]] {
  const shorter = Math.min(a.length, b.length);
  let start = 0;
  while (start < shorter && a[start] === b[start]) start++;
  let end = 0;
  while (end < shorter - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [a.slice(start, a.length - end), b.slice(start, b.length - end)];
}

/**
 * Whether two texts read alike: the same but for spaces, punctuation and case; or, in a text that is not mostly a number, but
 * for one letter, or for letters and digits that scans mix up. A digit more, less or other never reads alike.
 */
export function readsAlike(one: string, other: string): boolean {
  const [a, b] = [lettersOf(one), lettersOf(other)];
  if (a.length === 0 || b.length === 0) return false;
  if (a.join("") === b.join("")) return true;
  if (isNumber(a) || isNumber(b)) return false;
  const folded = (letters: readonly string[]) => letters.map((c) => mixedUp.get(c) ?? c);
  const [left, right] = between(folded(a), folded(b));
  if (left.length === 0 && right.length === 0) return true;
  // The characters as written, so that a digit in the place of another is told from a letter.
  const [ownLeft, ownRight] = between(a, b);
  return Math.min(a.length, b.length) >= SHORTEST && left.length <= 1 && right.length <= 1 && ![...ownLeft, ...ownRight].some((c) => isDigit.test(c));
}

/** Whether every text of `texts`, two at least, reads like the first. */
export const allAlike = ([first, ...rest]: readonly string[]): boolean => first !== undefined && rest.length > 0 && rest.every((text) => readsAlike(first, text));

/** The words of a text that can tell it from others, in capitals: an initial, or the M and the S of "M/S", can't. */
const wordsOf = (text: string): ReadonlySet<string> => new Set(text.normalize("NFKC").toUpperCase().match(/[\p{L}\p{N}]{2,}/gu));

/** How alike two texts are, to put a list of them in order: most where they read alike, else by the words they share, in any order; 0 for none. */
export function likeness(one: string, other: string): number {
  if (readsAlike(one, other)) return Number.POSITIVE_INFINITY;
  const words = wordsOf(other);
  return [...wordsOf(one)].filter((word) => words.has(word)).length;
}

/** Whether a text is spaced out, letter by letter, as a form with a letter to a box gives it. */
const isSpacedOut = (text: string): boolean => {
  const words = text.split(/\s+/u).filter((word) => word !== "");
  const letters = words.filter((word) => [...word].length === 1).length;
  return words.length > 1 && (letters === words.length || letters > 2);
};

/** Which of `texts`, in the order they were picked, to offer as the main spelling: the first not spaced out, of texts that read alike one with no digit before others; else the first. */
export function mainOffered(texts: readonly string[]): number {
  const alike = allAlike(texts);
  const clean = texts.findIndex((text) => !isSpacedOut(text) && !(alike && isDigit.test(text)));
  return Math.max(0, clean === -1 ? texts.findIndex((text) => !isSpacedOut(text)) : clean);
}

/** The types among the values picked, the one offered first: Person, as a name listed as something else is the likelier mistake, else that of the first picked. */
export const typesOffered = (types: readonly MarkType[]): readonly MarkType[] => [...new Set(types.includes("person") ? ["person", ...types] : types)];
