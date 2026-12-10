// The guards (docs/designs/model-stage.md, Technical Plan, section 5): the adapter's spans moved
// from the page's string to the page's characters, and a span dropped, and counted, when the
// adapter cut a word where the page has none to cut, or when it holds no letter or digit.
import { charRange, type TextView } from "../model/textView";
import type { Span } from "./adapters/gliner2/decode";

const letterOrDigit = /^[\p{L}\p{N}]$/u;

const isLetterOrDigit = (codePoint: string | undefined) => codePoint !== undefined && letterOrDigit.test(codePoint);

/** Whether the edge before `chars[edge]` splits a word: the character on each side of it is a letter or a digit. */
const splitsWord = (chars: readonly string[], edge: number) => isLetterOrDigit([...(chars[edge - 1] ?? "")].at(-1)) && isLetterOrDigit([...(chars[edge] ?? "")][0]);

const holdsLetterOrDigit = (chars: readonly string[]) => chars.some((char) => /[\p{L}\p{N}]/u.test(char));

/**
 * The spans of `view`, a view of the page's `chars`, with their start and end as indexes of
 * `chars`; and how many were dropped. A span the view cannot map is dropped too.
 */
export function guarded(view: TextView, chars: readonly string[], spans: readonly Span[]): { readonly kept: Span[]; readonly dropped: number } {
  const kept = spans.flatMap((span) => {
    const range = charRange(view, span.start, span.end);
    if (range === undefined || splitsWord(chars, range.start) || splitsWord(chars, range.end) || !holdsLetterOrDigit(chars.slice(range.start, range.end))) return [];
    return [{ ...span, ...range }];
  });
  return { kept, dropped: spans.length - kept.length };
}
