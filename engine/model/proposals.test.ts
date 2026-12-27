import { describe, expect, test } from "vitest";
import type { PageChar, PageText, Reading } from "./document";
import { isPageIndex, pointBox, type Box, type PageIndex } from "./geometry";
import type { ImageAnchor } from "./images";
import type { Mark } from "./marks";
import { rangeBoxes } from "./pageText";
import { newDocumentId, type DocumentId, type HiddenValue, type Project, type ProjectDocument } from "./project";
import { hideMarks, holdsApproval, proposalsOf, standingOf } from "./proposals";
import type { TextPlace } from "./spread";

const first = 0;
if (!isPageIndex(first)) throw new Error("Not a page index");
const page: PageIndex = first;

function boxOf(x0: number, y0: number, x1: number, y1: number): Box {
  const box = pointBox(x0, y0, x1, y1);
  if (box === undefined) throw new Error("Not a box");
  return box;
}

/** One line of 6 pt letters from x 72. */
const line = (text: string): PageText => ({ chars: [...text].map((c, at): PageChar => ({ c, box: boxOf(72 + at * 6, 80, 78 + at * 6, 96) })) });

/** A text mark over [start, end) of `text`. */
function textMark(id: number, text: PageText, start: number, end: number, type = "person"): Mark {
  const letters = text.chars.slice(start, end).map(({ c }) => c).join("");
  return { id, type, linkId: "", isNew: false, target: { kind: "text", text: letters, pieces: [{ page, start, end, boxes: rangeBoxes(text, start, end), text: letters }] } };
}

const documentOf = (id: DocumentId, marks: Mark[], shown: string[] = []): ProjectDocument => ({
  id, file: `${id}.pdf`, sha256: "00", pages: 1, marks, shown, removedSeen: [], rejected: [], visible: [], oneValues: [], versions: [],
});

const projectOf = (documents: ProjectDocument[], hidden: HiddenValue[]): Project => ({ id: "p", name: "Letters", created: "2026-12-25T00:00:00.000Z", archived: false, documents, hidden });

const dana = (hiddenBy: DocumentId[]): HiddenValue => ({ key: "dana", text: "Dana", type: "person", hiddenBy });

// "Dana" at 0, 10 and 20.
const text = line("Dana, say Dana, Dana.");
const reading: Reading = { texts: [text], images: [] };
const at = (document: DocumentId, start: number): TextPlace => ({ document, key: "dana", page, start, end: start + 4 });

describe("proposalsOf", () => {
  const [here, other] = [newDocumentId(), newDocumentId()];
  const places = [at(here, 0), at(here, 10), at(here, 16)];
  const proposed = (document: ProjectDocument, hidden: HiddenValue[] = [dana([other])]) => {
    const project = projectOf([document, documentOf(other, [])], hidden);
    return proposalsOf(project, document, standingOf(here, reading, hidden, places));
  };

  test("proposes a value another document hides at each of its readable places here", () => {
    expect(proposed(documentOf(here, []))).toMatchObject([{ key: "dana", text: "Dana", type: "person", hideOnly: false }]);
    expect(proposed(documentOf(here, []))[0]?.places).toHaveLength(3);
  });

  test("holds the approval for a value this document hides only where it is merged with others, whose places alone it hides", () => {
    const merge = { parts: [{ key: "mr", text: "Mr" }, { key: "dana", text: "Dana" }], type: "person" };
    expect(proposed(documentOf(here, [{ ...textMark(1, text, 0, 4), merge }]))).toMatchObject([{ hideOnly: false, places: [{}, {}] }]);
  });

  test("asks nothing where a value of its own merge of that text stands, and hides nothing there", () => {
    const merge = { parts: [{ key: "da", text: "Da" }, { key: "na", text: "Na" }], type: "person" };
    const other = { parts: [{ key: "da", text: "Da" }, { key: "roe", text: "Roe" }], type: "person" };
    const [own, another] = [merge, other].map((each) => documentOf(here, [{ ...textMark(1, text, 0, 2), merge: each }]));
    if (own === undefined || another === undefined) throw new Error("No documents");
    const value = { ...dana([newDocumentId()]), key: "da na" };
    const there = places.map((place) => ({ ...place, key: "da na" }));
    const standing = standingOf(here, reading, [value], there);
    const [asked, askedOther] = [own, another].map((document) => proposalsOf(projectOf([document], [value]), document, standing));
    expect([asked?.[0]?.places.length, askedOther?.[0]?.places.length]).toEqual([2, 3]);
    expect(hideMarks(own, standing, asked ?? [])).toHaveLength(2);
  });

  test("asks once about a value that two documents spell, each with another second spelling, and hides every spelling here", () => {
    const spelled = (id: DocumentId, second: string): ProjectDocument => ({
      ...documentOf(id, []), versions: [{ number: 1, folder: "1", approved: "2026-12-27T00:00:00.000Z", files: [] }],
      oneValues: [{ main: "dana", type: "person", rows: [{ key: "dana", text: "Dana", type: "person" }, { key: second, text: second, type: "person" }] }],
    });
    const [a, b] = [newDocumentId(), newDocumentId()];
    const hidden = [dana([a, b]), { ...dana([a]), key: "say", text: "say" }];
    const here2 = documentOf(here, []);
    const asked = proposalsOf(projectOf([here2, spelled(a, "say"), spelled(b, "d a n a")], hidden), here2, standingOf(here, reading, hidden, [...places, { document: here, key: "say", page, start: 6, end: 9 }]));
    expect(asked).toMatchObject([{ key: "dana", also: ["say"], places: [{}, {}, {}, {}], spelled: { rows: [{ key: "dana" }, { key: "say" }, { key: "d a n a" }] } }]);
  });

  test("names no spelling that is answered here already in the question about the others", () => {
    const elsewhere: ProjectDocument = {
      ...documentOf(other, []), versions: [{ number: 1, folder: "1", approved: "2026-12-27T00:00:00.000Z", files: [] }],
      oneValues: [{ main: "dana", type: "person", rows: [{ key: "dana", text: "Dana", type: "person" }, { key: "say", text: "say", type: "person" }] }],
    };
    const hidden = [dana([other]), { ...dana([other]), key: "say", text: "say" }];
    const standing = standingOf(here, reading, hidden, [...places, { document: here, key: "say", page, start: 6, end: 9 }]);
    const asked = (document: ProjectDocument) => proposalsOf(projectOf([document, elsewhere], hidden), document, standing);
    expect(asked(documentOf(here, []))).toMatchObject([{ key: "dana", also: ["say"] }]);
    const removed = [0, 10, 16].map((start, id): Mark => ({ ...textMark(id + 1, text, start, start + 4), removed: { by: 1, ticked: true } }));
    for (const answered of [{ ...documentOf(here, []), visible: removed }, documentOf(here, [], ["dana"])]) {
      const [question, ...more] = asked(answered);
      expect([question?.key, question?.spelled, more]).toEqual(["say", undefined, []]);
    }
  });

  test("proposes nothing that this document alone hides, or that it keeps visible", () => {
    expect(proposed(documentOf(here, []), [dana([here])])).toEqual([]);
    expect(proposed(documentOf(here, [], ["dana"]))).toEqual([]);
  });

  test("proposes a value a removed document hides, for an id no longer in the project and for an empty list", () => {
    expect(proposed(documentOf(here, []), [dana([newDocumentId()])])).toMatchObject([{ key: "dana" }]);
    expect(proposed(documentOf(here, []), [dana([])])).toMatchObject([{ key: "dana" }]);
  });

  test("goes by place: a mark on two places of three answers for those two, and offers Hide alone", () => {
    const [proposal] = proposed(documentOf(here, [textMark(1, text, 0, 4), textMark(2, text, 10, 14)]));
    expect(proposal).toMatchObject({ hideOnly: true, places: [{ pieces: [{ start: 16, end: 20 }] }] });
    expect(holdsApproval(proposed(documentOf(here, [textMark(1, text, 0, 4)])))).toBe(false);
    expect(holdsApproval(proposed(documentOf(here, [])))).toBe(true);
  });

  test("counts a place under a wider mark of another value as hidden, and one with a letter outside it as readable", () => {
    // "Dana, say Dana, Dana." with "Dana, say Dana, Dana" and then "Dan" of the last marked.
    expect(proposed(documentOf(here, [textMark(1, text, 0, 20, "other")]))).toEqual([]);
    expect(proposed(documentOf(here, [textMark(1, text, 0, 19, "other")]))[0]?.places).toMatchObject([{ pieces: [{ start: 16 }] }]);
  });

  test("counts a letter under a box as hidden", () => {
    const box: Mark = { id: 1, type: "other", linkId: "", isNew: false, target: { kind: "box", page, box: boxOf(60, 70, 300, 100) } };
    expect(proposed(documentOf(here, [box]))).toEqual([]);
  });

  test("proposes a part of an image wherever no box covers a copy of it", () => {
    const image: ImageAnchor = { fingerprint: "0f0f0f0f0f0f0f0f", aspect: 1, frame: [0, 0, 1, 1] };
    const logo: HiddenValue = { key: "Image 0f0f0f0f0f0f0f0f 0 0 1 1", text: "Box", type: "other", hiddenBy: [other], image };
    const withImage: Reading = { texts: [text], images: [{ page, matrix: [100, 0, 0, 100, 100, 100], aspect: 1, fingerprint: image.fingerprint }] };
    const document = documentOf(here, []);
    const standing = standingOf(here, withImage, [logo], []);
    const project = projectOf([document, documentOf(other, [])], [logo]);
    expect(proposalsOf(project, document, standing)).toMatchObject([{ key: logo.key, places: [{ kind: "box", image }] }]);
    const covered = documentOf(here, [{ id: 1, type: "other", linkId: "", isNew: false, target: { kind: "box", page, box: boxOf(99, 99, 201, 201) } }]);
    expect(proposalsOf(project, covered, standing)).toEqual([]);
  });
});

describe("hideMarks", () => {
  test("marks the other places of a value the document marks already in its own type, and says the type differs", () => {
    const [here, other] = [newDocumentId(), newDocumentId()];
    const hidden = [dana([other])];
    const marks = [textMark(1, text, 0, 4, "company")];
    const document = documentOf(here, marks);
    const project = projectOf([document, documentOf(other, [])], hidden);
    const standing = standingOf(here, reading, hidden, [at(here, 0), at(here, 10)]);
    expect(proposalsOf(project, document, standing)).toMatchObject([{ hideOnly: true, type: "person", typeHere: "company" }]);
    expect(hideMarks({ marks, visible: [] }, standing, proposalsOf(project, document, standing))).toMatchObject([{ id: 2, type: "company", target: { pieces: [{ start: 10 }] } }]);
  });


  test("marks every place of each value that no mark of it holds whole, in its type, the ids following on", () => {
    const [here, other] = [newDocumentId(), newDocumentId()];
    const hidden = [dana([other])];
    const marks = [textMark(4, text, 0, 4), textMark(7, text, 8, 14, "other")];
    const document = documentOf(here, marks);
    const standing = standingOf(here, reading, hidden, [at(here, 0), at(here, 10), at(here, 16)]);
    const made = hideMarks({ marks, visible: [] }, standing, proposalsOf(projectOf([document], hidden), document, standing));
    expect(made).toMatchObject([
      { id: 8, type: "person", target: { text: "Dana", pieces: [{ start: 10 }] } },
      { id: 9, type: "person", target: { text: "Dana", pieces: [{ start: 16 }] } },
    ]);
  });
});
