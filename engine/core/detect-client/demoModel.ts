import type { DemoPage } from "../../api/facade";
import type { Hit } from "../../model/findings";
import { modelSpec } from "../../model/modelSpec";
import type { ModelClient } from "./modelClient";
import type { Page } from "./pageLoop";

const isSpace = (char: string | undefined) => char === " " || char === "\n";

/** Whether the page reads `text` from its character `at`. */
const readsAt = (chars: Page["chars"], at: number, text: string) => chars.slice(at, at + text.length).join("") === text;

/** Where the page reads the value: right after its label. */
function hitsOf({ index, chars }: Page, { label, text, kind }: DemoPage["values"][number]): Hit[] {
  return chars.flatMap((_, at) => {
    if (!readsAt(chars, at, label)) return [];
    let start = at + label.length;
    while (isSpace(chars[start])) start++;
    if (!readsAt(chars, start, text)) return [];
    return [{ page: index, start, end: start + text.length, text, identifier: kind, evidence: [{ kind: "model", level: "labelled" }], rule: "demo", recognizer: `model:${modelSpec.id}` }];
  });
}

/**
 * The model of the tour's demo project (docs/designs/walkthrough.md, section 8): it answers from
 * `known` and starts no worker, so a first-time user sees what the model finds with no download.
 * A document with any other page ends the stage as a missing model does: it is never said to be read.
 */
export function demoModel(known: readonly DemoPage[]): ModelClient {
  return {
    run({ kinds, pages, onReady, onPage }) {
      const read = pages.map((page) => ({ page, known: known.find(({ title }) => page.chars.join("").includes(title)) }));
      if (read.some((each) => each.known === undefined)) return Promise.resolve({ ended: "model-missing" });
      onReady(modelSpec.id, 1);
      for (const { page, known } of read) {
        const asked = known?.values.filter(({ kind }) => kinds.includes(kind)) ?? [];
        onPage(page.index, asked.flatMap((value) => hitsOf(page, value)), 0);
      }
      return Promise.resolve({ ended: "finished" });
    },
    // A run has ended by the time anything could stop it.
    stop: () => undefined,
  };
}
