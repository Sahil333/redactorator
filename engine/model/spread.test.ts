import { describe, expect, test } from "vitest";
import type { PageChar, PageText, Reading } from "./document";
import { isPageIndex, pointBox, type PageIndex } from "./geometry";
import { movedTarget, withMovedMark } from "./markEdges";
import { itemKey, type Mark, type MarkTarget } from "./marks";
import { findAll } from "./match";
import { rangeBoxes, searchChars } from "./pageText";
import type { Places } from "./places";
import { newDocumentId, type DocumentId, type Project, type ProjectDocument } from "./project";
import { approve, keysOfTargets, spreadHere, type MovedFrom, type TextPlace } from "./spread";

function pageIndex(n: number): PageIndex {
  if (!isPageIndex(n)) throw new Error("Not a page index");
  return n;
}

const first = pageIndex(0);

/** One line of 6 pt letters from x 72. */
function line(text: string): PageText {
  return {
    chars: [...text].map((c, at): PageChar => {
      const box = pointBox(72 + at * 6, 80, 78 + at * 6, 96);
      if (box === undefined) throw new Error("Not a box");
      return { c, box };
    }),
  };
}

/** A text mark over [start, end) of `text`'s first page. */
function textMark(id: number, type: string, text: PageText, start: number, end: number): Mark {
  const letters = text.chars.slice(start, end).map(({ c }) => c).join("");
  const piece = { page: first, start, end, boxes: rangeBoxes(text, start, end), text: letters };
  return { id, type, linkId: "", isNew: false, target: { kind: "text", text: letters, pieces: [piece] } };
}

const documentOf = (id: DocumentId, file: string, marks: Mark[]): ProjectDocument => ({
  id, file, sha256: "00", pages: 1, marks, shown: [], removedSeen: [], rejected: [], visible: [], versions: [],
});

const place = (document: DocumentId, key: string, page: PageIndex, start: number, end: number): TextPlace => ({ document, key, page, start, end });

const projectOf = (documents: ProjectDocument[], hidden: Project["hidden"] = []): Project => ({ id: "p", name: "Letters", created: "2026-11-21T00:00:00.000Z", archived: false, hidden, documents });

describe("approve", () => {
  test("never removes a mark, takes the document off each value it no longer hides, and drops a value only when it took the last document off", () => {
    const [a, b] = [newDocumentId(), newDocumentId()];
    const value = (key: string, hiddenBy: DocumentId[]) => ({ key, text: key, type: "person", hiddenBy });
    const text = line("Jane Roe");
    const jane = textMark(1, "person", text, 0, 8);
    const project = projectOf(
      [documentOf(a, "a.pdf", [jane]), documentOf(b, "b.pdf", [])],
      [value("jane roe", [b]), value("sam", [a, b]), value("ines", [a]), value("ana", [])],
    );
    const approved = approve(project, a, new Map([[a, { texts: [text], images: [] }]]), [], []);
    expect(approved?.project.hidden).toEqual([{ ...value("jane roe", [b, a]), text: "Jane Roe" }, value("sam", [b]), value("ana", [])]);
    expect(approved?.project.documents.find((document) => document.id === a)?.marks).toEqual([jane]);
  });

  test("changes no other document, and joins a value in the type it marks it with", () => {
    const [a, b] = [newDocumentId(), newDocumentId()];
    const text = line("Jane Roe");
    const other = documentOf(b, "b.pdf", [textMark(1, "person", text, 0, 8)]);
    const project = projectOf([documentOf(a, "a.pdf", [textMark(1, "other", text, 0, 8)]), other], [{ key: "jane roe", text: "Jane Roe", type: "person", hiddenBy: [b] }]);
    const approved = approve(project, a, new Map([[a, { texts: [text], images: [] }]]), [], []);
    expect(approved?.project.documents.find((document) => document.id === b)).toBe(other);
    expect(approved?.project.hidden).toEqual([{ key: "jane roe", text: "Jane Roe", type: "other", hiddenBy: [b, a] }]);
    // Its version comes as the approval lands (engine/model/versions.ts:withVersion).
    expect(approved?.project.documents.find((document) => document.id === a)?.versions).toEqual([]);
  });

  test("hides its own value at every other place in it, inside a wider mark of another value too", () => {
    const a = newDocumentId();
    const text = line("1234 5678 and Account 1234 5678");
    const wider = textMark(2, "other", text, 14, 31);
    const project = projectOf([documentOf(a, "a.pdf", [textMark(1, "financial-account", text, 0, 9), wider])]);
    const readings = new Map<DocumentId, Reading>([[a, { texts: [text], images: [] }]]);
    const account = [place(a, "12345678", first, 0, 9), place(a, "12345678", first, 22, 31)];
    const approved = approve(project, a, readings, account, []);
    expect(approved?.hidden).toBe(1);
    expect(approved?.project.documents[0]?.marks).toMatchObject([
      { type: "financial-account", target: { text: "1234 5678" } },
      { type: "other", target: { text: "Account 1234 5678" } },
      { type: "financial-account", isNew: false, target: { text: "1234 5678", pieces: [{ start: 22, end: 31 }] } },
    ]);
  });
});

describe("a mark's edges moved", () => {
  const id = newDocumentId();
  /** `places` once the mark `mark` stands over [start, end) of `text`, and once its spread landed, the one before it (`pending`) still under way as it moved. */
  function moved(text: PageText, places: Places, mark: number, [start, end]: readonly [number, number], pending?: MovedFrom["pending"]) {
    const was = places.marks.find((each) => each.id === mark);
    const target = was && movedTarget(new Map([[first, text]]), was, start, end);
    if (was === undefined || target === undefined) throw new Error("Not moved");
    const at = withMovedMark(places, mark, target, undefined);
    const now: MovedFrom = { target: was.target, key: itemKey(was), ...(pending && { pending }) };
    const keys = keysOfTargets([target, ...(pending?.made ?? [])]);
    const found = findAll([searchChars(text)], keys).map((each): TextPlace => place(id, keys[each.key] ?? "", first, each.start, each.end));
    const landed = spreadHere(at, { document: id, made: [target], reading: { texts: [text], images: [] }, places: found, firstId: 100, moved: now }) ?? at;
    return { landed, now, target };
  }
  const said = (list: readonly Mark[]) => list.flatMap(({ target }) => (target.kind === "text" ? [`${target.pieces[0].start} ${target.text}`] : [])).toSorted((a, b) => Number.parseInt(a) - Number.parseInt(b));
  const manual = (each: number, text: PageText, start: number, end: number): Mark => ({ ...textMark(each, "person", text, start, end), source: "manual" });

  test("moves the row's other places that can read as the new value, and leaves the rest hidden as they were", () => {
    const text = line("Shams Hasan, Shams Rizvi, Shams Hasan");
    const { landed } = moved(text, { marks: [manual(1, text, 0, 5), manual(2, text, 13, 18), manual(3, text, 26, 31)], visible: [] }, 1, [0, 11]);
    expect(said(landed.marks)).toEqual(["0 Shams Hasan", "13 Shams", "26 Shams Hasan"]);
  });

  test("a move made before the spread of the one before it landed leaves nothing out", () => {
    const text = line("Shams Hasan, and Shams Rizvi, and Shams Hasan");
    const one = manual(1, text, 0, 5);
    const { landed } = moved(text, { marks: [one], visible: [] }, 1, [0, 11], { made: [one.target] });
    expect(said(landed.marks)).toEqual(["0 Shams Hasan", "17 Shams", "34 Shams Hasan"]);

    const titled = line("Mr Shams Hasan, and Dr Shams Hasan");
    const shams = [manual(1, titled, 3, 8), manual(2, titled, 23, 28)];
    const end = moved(titled, { marks: shams, visible: [] }, 1, [3, 14]);
    // As it was before that spread landed: the first alone moved.
    const early = withMovedMark({ marks: shams, visible: [] }, 1, end.target, undefined);
    const start = moved(titled, early, 1, [0, 14], { made: [end.target], moved: end.now });
    expect(said(start.landed.marks)).toEqual(["0 Mr Shams Hasan", "23 Shams Hasan"]);
  });

  test("an edge can stop at a comma, which changes no value", () => {
    const text = line("Rizvi, of 14. Rizvi");
    const { landed } = moved(text, { marks: [manual(1, text, 0, 5), manual(2, text, 14, 19)], visible: [] }, 1, [0, 6]);
    expect(said(landed.marks)).toEqual(["0 Rizvi,", "14 Rizvi"]);
  });

  test("where the new value is hidden already the row's place goes into it, and where the user left it visible both stay as they are", () => {
    const text = line("Shams Hasan, and Shams Hasan");
    const [whole, one, two] = [manual(1, text, 17, 28), manual(2, text, 0, 5), manual(3, text, 17, 22)];
    expect(said(moved(text, { marks: [whole, one, two], visible: [] }, 2, [0, 11]).landed.marks)).toEqual(["0 Shams Hasan", "17 Shams Hasan"]);
    const left = moved(text, { marks: [one, two], visible: [whole] }, 2, [0, 11]).landed;
    expect([said(left.marks), said(left.visible)]).toEqual([["0 Shams Hasan", "17 Shams"], ["17 Shams Hasan"]]);
    const twice = line("Kumar Kumar and Kumar");
    const kumar: MarkTarget[] = moved(twice, { marks: [manual(1, twice, 0, 5), manual(2, twice, 6, 11), manual(3, twice, 16, 21)], visible: [] }, 1, [0, 11]).landed.marks.map(({ target }) => target);
    expect(kumar.map((target) => (target.kind === "text" ? target.text : ""))).toEqual(["Kumar Kumar", "Kumar"]);
  });
});
