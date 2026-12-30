import { describe, expect, test } from "vitest";
import type { PageChar } from "../../model/document";
import type { Hit } from "../../model/findings";
import { isPageIndex, pointBox, type PageIndex } from "../../model/geometry";
import { searchedPages } from "../../model/edges";
import { pageLoop, type Page } from "./pageLoop";

const pageAt = (index: number): PageIndex => {
  if (!isPageIndex(index)) throw new Error("A bad page");
  return index;
};
const box = pointBox(0, 0, 1, 1);

/** A page of `text`, with `gaps`. */
function textOf(text: string, gaps: readonly number[] = []) {
  if (box === undefined) throw new Error("A bad box");
  return { chars: [...text].map((c): PageChar => ({ c, box })), gaps };
}

interface Reply {
  readonly page: PageIndex;
  readonly hits: readonly Hit[];
}

/** The answers of a loop over `pages` whose worker finds each of `values` in the characters it is sent. */
function searched(pages: readonly Page[], values: readonly string[]) {
  const sent: string[] = [];
  const answers: { readonly page: number; readonly hits: readonly (readonly [string, number, number])[] }[] = [];
  const waiting: Reply[] = [];
  const loop = pageLoop<Reply, Reply>({
    pages,
    send({ index, chars }) {
      const text = chars.join("");
      sent.push(text);
      const hits = values.flatMap((value): Hit[] => {
        const start = text.indexOf(value);
        return start === -1 ? [] : [{ page: index, start, end: start + value.length, text: value, identifier: "person", evidence: [], rule: "name", recognizer: "pattern" }];
      });
      waiting.push({ page: index, hits });
    },
    answerOf: (reply, page) => (reply.page === page.index ? reply : undefined),
    both: (first, second) => ({ ...first, hits: [...first.hits, ...second.hits] }),
    onPage: ({ index }, { hits }) => answers.push({ page: index, hits: hits.map(({ text, start, end }) => [text, start, end] as const) }),
  });
  for (let reply = waiting.shift(); reply !== undefined; reply = waiting.shift()) loop.reply(reply);
  return { sent, answers, done: loop.done };
}

describe("pageLoop", () => {
  test("sends each page once when none has a second reading", async () => {
    const { sent, answers, done } = searched(searchedPages([textOf("Rajesh"), textOf("Meera")]), ["Meera"]);
    expect(sent).toEqual(["Rajesh", "Meera"]);
    expect(answers).toEqual([{ page: 0, hits: [] }, { page: 1, hits: [["Meera", 0, 5]] }]);
    expect(await done).toBe("finished");
  });

  test("sends a page with gaps twice, and answers once with what either reading found, on the page's own entries", async () => {
    const { sent, answers, done } = searched(searchedPages([textOf("a@b.cSharmaDirector", [5, 11]), textOf("Meera")]), ["Sharma ", "a@b.cSharma", "Meera"]);
    expect(sent).toEqual(["a@b.cSharmaDirector", "a@b.c Sharma Director", "Meera"]);
    expect(answers).toEqual([
      { page: 0, hits: [["a@b.cSharma", 0, 11], ["Sharma ", 5, 11]] },
      { page: 1, hits: [["Meera", 0, 5]] },
    ]);
    expect(await done).toBe("finished");
  });

  test("lists a value both readings find once", () => {
    const { answers } = searched(searchedPages([textOf("Meera co-op", [9])]), ["Meera"]);
    expect(answers).toEqual([{ page: pageAt(0), hits: [["Meera", 0, 5]] }]);
  });

  test("tells what is found so far in a page read in parts, those of its second reading counted after the first's, and answers once", () => {
    const [page] = searchedPages([textOf("MeeraSharma", [5])]);
    if (page === undefined) throw new Error("No page");
    const hit = (start: number, end: number): Hit => ({ page: page.index, start, end, text: "x", identifier: "person", evidence: [], rule: "name", recognizer: "model" });
    const told: unknown[] = [];
    const loop = pageLoop<Reply & { readonly read?: number; readonly of?: number }, Reply>({
      pages: [page],
      send: () => undefined,
      answerOf: (reply) => reply,
      partOf: ({ read, of, ...reply }) => (read === undefined || of === undefined ? undefined : { ...reply, read, of }),
      both: (first, second) => ({ ...first, hits: [...first.hits, ...second.hits] }),
      onPart: (_page, { hits }, parts) => told.push([hits.map(({ start, end }) => [start, end]), parts]),
      onPage: (_page, { hits }) => told.push(hits.map(({ start, end }) => [start, end])),
    });
    const of = 2;
    loop.reply({ page: page.index, hits: [hit(0, 5)], read: 1, of });
    loop.reply({ page: page.index, hits: [hit(0, 5)] });
    // In the second reading a space stands before the sixth letter.
    loop.reply({ page: page.index, hits: [hit(6, 12)], read: 1, of });
    loop.reply({ page: page.index, hits: [hit(6, 12)] });
    expect(told).toEqual([[[[0, 5]], { read: 1, of: 4 }], [[[0, 5], [5, 11]], { read: 3, of: 4 }], [[0, 5], [5, 11]]]);
  });
});
