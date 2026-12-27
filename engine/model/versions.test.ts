import { describe, expect, test } from "vitest";
import { isPageIndex, pointBox } from "./geometry";
import type { PageText } from "./document";
import type { Mark } from "./marks";
import { newDocumentId, phaseOf, withDraft, withoutDraft, type Project, type ProjectDocument, type Version } from "./project";
import { changesSince, namesVersion, nextNumber, withVersion } from "./versions";

const page = 0;
const box = pointBox(72, 100, 80, 110);
if (!isPageIndex(page) || box === undefined) throw new Error("A bad page");

const textMark = (id: number, text: string): Mark => ({ id, type: "person", linkId: "", isNew: false, target: { kind: "text", text, pieces: [{ page, start: 0, end: text.length, boxes: [box], text }] } });
const boxMark = (id: number): Mark => ({ id, type: "other", linkId: "", isNew: false, target: { kind: "box", page, box } });

const documentOf = (marks: readonly Mark[], more: Partial<ProjectDocument> = {}): ProjectDocument => ({
  id: newDocumentId(),
  file: "a.pdf",
  sha256: "00",
  pages: 1,
  marks,
  visible: [],
  oneValues: [],
  shown: [],
  removedSeen: [],
  rejected: [],
  versions: [],
  ...more,
});

const version = (number: number, folder = `v${number}`): Version => ({ number, folder, approved: "2026-12-25T10:00:00.000Z", files: [{ kind: "redacted", name: "redacted.pdf", size: 3, sha256: "aa" }] });

describe("a document's phase and drafts", () => {
  test("is in review with a draft, approved with a version and none, and not started with neither", () => {
    expect(phaseOf(documentOf([]))).toBe("auto");
    expect(phaseOf(withDraft(documentOf([])))).toBe("review");
    expect(phaseOf(documentOf([], { versions: [version(1)] }))).toBe("approved");
  });

  test("a first draft begins with nothing; one of a later version with what the last version holds; Discard goes back to it", () => {
    expect(withDraft(documentOf([textMark(1, "Jane")])).draft).toEqual({ start: { marks: [], visible: [], shown: [], oneValues: [] }, runs: [] });
    const approved = documentOf([textMark(1, "Jane")], { shown: ["x"], versions: [version(1), version(2)] });
    const draft = withDraft(approved);
    expect(draft.draft).toEqual({ from: 2, start: { marks: approved.marks, visible: [], shown: ["x"], oneValues: [] }, runs: [] });
    const edited = { ...draft, marks: [...draft.marks, boxMark(2)], shown: [] };
    expect(withoutDraft(edited)).toEqual(approved);
  });
});

describe("version numbers", () => {
  test("follow the last version, or the one a removed file's entry handed back", () => {
    expect(nextNumber(documentOf([]))).toBe(1);
    expect(nextNumber(documentOf([], { versions: [version(1), version(2)] }))).toBe(3);
    expect(nextNumber(documentOf([], { lastVersion: 4 }))).toBe(5);
  });
});

describe("what an approval changes", () => {
  const text = (letters: string): PageText => ({ chars: [...letters].map((c) => ({ c, box })) });
  const page1 = [text("Jane Roe met Sam Okafor, and Jane.")];
  const mark = (id: number, start: number, end: number, more: Partial<Mark> = {}): Mark => {
    const letters = "Jane Roe met Sam Okafor, and Jane.".slice(start, end);
    return { id, type: "person", linkId: "", isNew: false, target: { kind: "text", text: letters, pieces: [{ page, start, end, boxes: [box], text: letters }] }, ...more };
  };
  const [jane, sam, alone] = [mark(1, 0, 8), mark(2, 13, 23), mark(4, 29, 33)];
  const from = (marks: readonly Mark[], oneValues: ProjectDocument["oneValues"] = []) => ({ marks, oneValues });
  const since = (start: ReturnType<typeof from>, now: ReturnType<typeof from>) => changesSince(start, now, page1, false);

  test("counts a first version's rows, and later those with a letter newly hidden and those with one no longer hidden", () => {
    expect(changesSince(from([]), from([jane, sam, boxMark(3)]), page1, true)).toEqual({ first: true, hidden: 3, shown: 0 });
    expect(since(from([jane]), from([jane, sam]))).toEqual({ first: false, hidden: 1, shown: 0 });
    expect(since(from([jane, sam]), from([sam]))).toEqual({ first: false, hidden: 0, shown: 1 });
    expect(since(from([jane]), from([jane, alone]))).toEqual({ first: false, hidden: 1, shown: 0 });
    expect(since(from([jane]), from([jane, boxMark(3)]))).toEqual({ first: false, hidden: 1, shown: 0 });
    // Punctuation taken in at an edge hides no letter.
    expect(since(from([sam]), from([mark(2, 13, 24)]))).toEqual({ first: false, hidden: 0, shown: 0 });
  });

  test("a merge of values alone, or taking it apart, changes nothing; one with the text between hides that text", () => {
    const parts = [{ key: "jane roe", text: "Jane Roe" }, { key: "sam okafor", text: "Sam Okafor" }];
    const merged = [jane, sam].map((mark) => ({ ...mark, merge: { parts, type: "person" } }));
    expect(since(from([jane, sam]), from(merged))).toEqual({ first: false, hidden: 0, shown: 0 });
    expect(since(from(merged), from([jane, sam]))).toEqual({ first: false, hidden: 0, shown: 0 });
    expect(changesSince(from([]), from(merged), page1, true).hidden).toBe(1);
    const stretch = mark(5, 0, 23, { merged: true });
    expect(since(from([jane, sam]), from([jane, sam, stretch]))).toEqual({ first: false, hidden: 1, shown: 0 });
    expect(changesSince(from([]), from([jane, { ...sam, type: "company" }, stretch]), page1, true).hidden).toBe(1);
  });

  test("rows that a one value merge shows as one are one value, and the merge alone changes nothing", () => {
    const rows = [{ key: "jane roe", text: "Jane Roe", type: "person" }, { key: "sam okafor", text: "Sam Okafor", type: "person" }];
    const merged = from([jane, sam], [{ main: "jane roe", type: "person", rows }]);
    expect(changesSince(from([]), merged, page1, true).hidden).toBe(1);
    expect(since(from([jane, sam]), merged)).toEqual({ first: false, hidden: 0, shown: 0 });
    expect(since(from([]), merged)).toEqual({ first: false, hidden: 1, shown: 0 });
  });
});

describe("an approval landing", () => {
  const planned = withDraft(documentOf([textMark(1, "Jane")]));
  const other = documentOf([]);
  const from: Project = { id: "p", name: "Letters", created: "2026-12-25T00:00:00.000Z", archived: false, documents: [planned, other], hidden: [] };
  const hidden = [{ key: "jane", text: "Jane", type: "person", hiddenBy: [planned.id] }];

  test("gives the document its version and no draft, takes the plan's hidden values, and keeps what another document recorded meanwhile", () => {
    const changed = { ...other, rejected: ["123"] };
    const current: Project = { ...from, documents: [planned, changed] };
    const landed = withVersion(current, from, planned, hidden, version(1));
    expect(landed?.documents[0]).toEqual({ ...documentOf(planned.marks), id: planned.id, versions: [version(1)] });
    expect(landed?.documents[1]).toBe(changed);
    expect(landed?.hidden).toBe(hidden);
    expect(landed !== undefined && namesVersion(landed, planned.id, "v1")).toBe(true);
    expect(namesVersion(from, planned.id, "v1")).toBe(false);
  });

  test("lands nothing when the document or the hidden values changed since the plan", () => {
    expect(withVersion({ ...from, documents: [{ ...planned, marks: [] }, other] }, from, planned, hidden, version(1))).toBeUndefined();
    expect(withVersion({ ...from, hidden: [...hidden] }, from, planned, hidden, version(1))).toBeUndefined();
  });
});
