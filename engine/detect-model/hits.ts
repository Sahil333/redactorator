// A shown span made into an ordinary `Hit` (docs/designs/model-stage.md, Technical Plan, section 5,
// "The hit" and "Its evidence"). Its text is read from the page, never taken from the model.
import type { PageChar, PageText } from "../model/document";
import type { Hit } from "../model/findings";
import { pointBox, type PageIndex } from "../model/geometry";
import type { ModelSpec } from "../model/modelSpec";
import { rangeText } from "../model/pageText";
import type { Shown } from "./rules";

/**
 * The page's characters as a page text, so a hit's text is read by `rangeText`, as a mark's is. A
 * page message's entry is "\n" exactly where the stored character has no box, and `rangeText` reads
 * a box only to tell those apart, so every other entry gets an empty box.
 */
function pageTextOf(chars: readonly string[]): PageText {
  const box = pointBox(0, 0, 0, 0);
  if (box === undefined) throw new Error("An empty box could not be made");
  return { chars: chars.map((c): PageChar => (c === "\n" ? { c, box: undefined } : { c, box })) };
}

/** The hits of page `page`, whose characters are `chars`: each with its kind's mark type, its label as its rule, and `labelled` evidence when it is strong. */
export function hitsOf(spec: ModelSpec, page: PageIndex, chars: readonly string[], shown: readonly Shown[]): Hit[] {
  const text = pageTextOf(chars);
  return shown.map(({ label, kind, start, end, strong }) => ({
    page,
    start,
    end,
    text: rangeText(text, start, end),
    identifier: kind,
    evidence: [{ kind: "model", level: strong ? "labelled" : "format" }],
    rule: label,
    recognizer: `model:${spec.id}`,
  }));
}
