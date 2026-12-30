import { describe, expect, test } from "vitest";
import type { Hit } from "../../model/findings";
import { isPageIndex, type PageIndex } from "../../model/geometry";
import { isRecord } from "../../model/guards";
import { searchedPages } from "../../model/edges";
import { modelSpec } from "../../model/modelSpec";
import { layOut } from "../../text/layout";
import { readSource } from "../../text/source";
import { modelClient } from "./modelClient";

describe("a page the model reads twice", () => {
  test("has one answer, with what either reading found, and the spans dropped in one of them", async () => {
    let say: (data: unknown) => void = () => undefined;
    const client = modelClient(() => ({
      post(message) {
        if (!isRecord(message)) return;
        const { type, run, page, chars } = message;
        const text = Array.isArray(chars) ? chars.join("") : "";
        const hit = (letters: string) => ({ page, start: text.indexOf(letters), end: text.indexOf(letters) + letters.length, text: letters, identifier: "person", evidence: [{ kind: "model", level: "labelled" }], rule: "person", recognizer: "model" });
        const found = text.includes("Sharma Director") ? { hits: [hit("Rajesh Sharma")], dropped: 2 } : { hits: [hit("Meera")], dropped: 1 };
        const reply = type === "load" ? { type: "ready", run, specId: modelSpec.id, threads: 1 } : { type: "hits", run, page, ...found };
        queueMicrotask(() => say(reply));
      },
      onMessage: (listener) => (say = listener),
      onMessageError: () => undefined,
      onError: () => undefined,
      terminate: () => undefined,
    }));
    const source = "Rajesh Sharma\u200bDirector, Meera";
    const pages = searchedPages([layOut(readSource(source), (text) => text.length)]);
    const answers: { readonly page: PageIndex; readonly hits: readonly Hit[]; readonly dropped: number }[] = [];
    const ended = await client.run({ kinds: [], pages, onReady: () => undefined, onPage: (page, hits, dropped) => answers.push({ page, hits, dropped }) });
    expect(ended.ended).toBe("finished");
    expect(answers).toMatchObject([{ page: 0, dropped: 2, hits: [{ text: "Meera", start: 23, end: 28 }, { text: "Rajesh Sharma", start: 0, end: 13 }] }]);
    expect(answers.every(({ page }) => isPageIndex(page))).toBe(true);
  });
});
