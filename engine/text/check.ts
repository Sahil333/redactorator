// The check on a written text (docs/designs/text-documents.md, section 7): the output read back and
// walked beside the source. It warns, and never refuses (docs/designs/warn-never-refuse.md).
import type { CheckFinding } from "../model/check";
import { decodeSource } from "./source";
import type { SourceCut } from "./write";

const hidden: CheckFinding = { code: "check-failed" };
const changed: CheckFinding = { code: "text-differs" };

/**
 * What is wrong with `bytes`, the text written from `source` with `cuts`: `check-failed` when a hidden range holds
 * anything but what its cut puts there, or the text can't be read, and `text-differs` when the text outside them changed.
 *
 * Where the text between two cuts is not what the source has there, it is read up to what the next cut puts. When all of the
 * source's text is in it at one end, what is left over stands where something was hidden; else the text itself changed.
 */
export function checkText(source: string, cuts: readonly SourceCut[], bytes: Uint8Array): CheckFinding[] {
  const output = decodeSource(bytes);
  if (output === undefined) return [hidden];
  let isHidden = true;
  let isSame = true;
  let from = 0;
  let at = 0;
  /** Judges what stands between two cuts, `text`, against `own`, the source's. */
  const judge = (text: string, own: string) => {
    if (text === own) return;
    if (cuts.length > 0 && (text.startsWith(own) || text.endsWith(own))) isHidden = false;
    else isSame = false;
    // Changed and longer, it may hold what was hidden too.
    if (cuts.length > 0 && text.length > own.length) isHidden = false;
  };
  for (const cut of cuts) {
    const own = source.slice(from, cut.from);
    const isNext = output.startsWith(own, at) && output.startsWith(cut.put, at + own.length);
    const put = isNext ? at + own.length : output.indexOf(cut.put, at);
    if (put === -1) return [hidden, ...(isSame && output.startsWith(own, at) ? [] : [changed])];
    if (!isNext) judge(output.slice(at, put), own);
    at = put + cut.put.length;
    from = cut.to;
  }
  judge(output.slice(at), source.slice(from));
  return [...(isHidden ? [] : [hidden]), ...(isSame ? [] : [changed])];
}
