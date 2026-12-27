import { describe, expect, test } from "vitest";
import type { PageChar, PageText, Reading } from "./document";
import { isPageIndex, pointBox, type PageIndex } from "./geometry";
import type { Mark } from "./marks";
import { rangeBoxes } from "./pageText";
import { newDocumentId, type DocumentId, type Project, type ProjectDocument } from "./project";
import { approve, type TextPlace } from "./spread";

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
  id, file, sha256: "00", pages: 1, marks, shown: [], removedSeen: [], rejected: [], visible: [], oneValues: [], versions: [],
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

  test("hides no unticked place of a merge, though its whole text reads there and another place of that text is ticked", () => {
    const a = newDocumentId();
    const text = line("Ann Bo. Bo. Ann Bo");
    const merge = { parts: [{ key: "ann", text: "Ann" }, { key: "bo", text: "Bo" }], type: "person" };
    const visible = [{ ...textMark(1, "person", text, 0, 3), merge }, { ...textMark(2, "person", text, 8, 10), merge }];
    const project = projectOf([{ ...documentOf(a, "a.pdf", [{ ...textMark(3, "person", text, 12, 18), merged: true }]), visible }]);
    const approved = approve(project, a, new Map([[a, { texts: [text], images: [] }]]), [place(a, "ann bo", first, 0, 6), place(a, "ann bo", first, 12, 18)], []);
    expect(approved?.project.documents[0]?.marks.map(({ id }) => id)).toEqual([3]);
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
