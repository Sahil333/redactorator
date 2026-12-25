// What a confirmed findings review marks (docs/designs/auto-mode.md, Technical Plan, section 4):
// each place of a ticked finding gets one mark of its own over the finding's span there, built as
// a hand mark over the same range is, so marks may overlap.
import type { Finding } from "./findings";
import { nextId, type Mark, type MarkSource } from "./marks";
import { textTarget, type Texts } from "./selection";

/**
 * One mark for each place of each ticked finding, over the finding's span there, typed with the
 * finding's type, with ids after `marks` and the `source` of the stage that found it; undefined
 * when one of them can't be built from `texts`.
 */
export function findingMarks(texts: Texts, findings: readonly Finding[], marks: readonly Mark[], source: MarkSource): Mark[] | undefined {
  let id = nextId(marks);
  const made: Mark[] = [];
  for (const finding of findings) {
    if (!finding.ticked) continue;
    for (const span of finding.spans) {
      const target = textTarget(texts, [span]);
      if (typeof target === "string") return undefined;
      made.push({ id: id++, type: finding.type, linkId: "", target, isNew: false, source });
    }
  }
  return made;
}
