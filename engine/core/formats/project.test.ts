import { describe, expect, test } from "vitest";
import { readerTag, type PageText, type PlacedImage } from "../../model/document";
import { isPageIndex, pointBox } from "../../model/geometry";
import type { ImageAnchor } from "../../model/images";
import { choicesOf, defaultSettings, newDocumentId, type Project, type Settings } from "../../model/project";
import { imagesJson, parseImages, parseProject, parseProject4, parseSettings, parseTexts, project4Json, settingsJson, textsJson } from "./project";

const box = pointBox(72, 99.123, 98.456, 115.6);
if (box === undefined) throw new Error("No box");
const firstPage = 0;
if (!isPageIndex(firstPage)) throw new Error("No page");

const tag = readerTag("pdf-5");

/** `project` written as `project-4.json` and read back, the reader tag checked. */
function again(project: Project): Project {
  const read = parseProject4(project4Json(project, tag));
  if (typeof read === "string") throw new Error(read);
  expect(read.reader).toBe(tag);
  return read.project;
}

/** A format-3 file taken over, its project. */
function taken(text: string): Project {
  const read = parseProject(text);
  if (typeof read === "string") throw new Error(read);
  return read.project;
}

// A project as phase 2 slice 1 stored it: version 1, with no review states and no hidden values.
const versionOne = JSON.stringify({
  format: "redactorator-project",
  version: 1,
  id: "p1",
  name: "Letters",
  created: "2026-11-21T00:00:00.000Z",
  archived: false,
  documents: [
    { id: "d1", file: "a.pdf", sha256: "00", pages: 1, marks: [{ id: 1, type: "person", linkId: "", target: { kind: "box", page: 0, box } }] },
    { id: "d2", file: "b.pdf", sha256: "11", pages: 1, marks: [] },
  ],
});

describe("parseProject", () => {
  test("opens a version 1 project with its marks its own, a marked document a first draft, and nothing hidden", () => {
    const project = taken(versionOne);
    expect(project.hidden).toEqual([]);
    expect(project.documents.map(({ draft, shown }) => ({ draft, shown }))).toEqual([
      { draft: { start: { marks: [], visible: [], shown: [], oneValues: [] }, runs: [] }, shown: [] },
      { draft: undefined, shown: [] },
    ]);
    expect(project.documents[0]?.marks[0]?.isNew).toBe(false);
  });

  test("reads back what it writes", () => {
    const project = taken(versionOne);
    const [first] = project.documents;
    if (first === undefined) throw new Error("No document");
    const image: ImageAnchor = { fingerprint: "0f0f0f0f0f0f0f0f", aspect: 1.5, frame: [0, 0, 0.9, 1] };
    const anchored = first.marks.map((mark) => (mark.target.kind === "box" ? { ...mark, target: { ...mark.target, image } } : mark));
    const approved: Project = {
      ...project,
      documents: [{ ...first, marks: anchored, removedSeen: ["metadata", "form-data"] }, ...project.documents.slice(1)],
      hidden: [
        { key: "jane roe", text: "Jane Roe", type: "person", hiddenBy: [first.id] },
        { key: "Image 0f0f0f0f0f0f0f0f 0 0 0.9 1", text: "Box", type: "person", hiddenBy: [first.id], image },
      ],
    };
    expect(again(approved)).toEqual((approved));
  });

  test("keeps each hidden value's documents in format 4, a removed one's id too, with no `from`", () => {
    const project = taken(versionOne);
    const [first, second] = project.documents;
    if (first === undefined || second === undefined) throw new Error("No documents");
    const gone = newDocumentId();
    const hidden: Project = { ...project, hidden: [{ key: "jane roe", text: "Jane Roe", type: "person", hiddenBy: [gone, second.id, first.id] }] };
    const written = project4Json(hidden, tag);
    expect(JSON.parse(written).hidden).toEqual([{ key: "jane roe", text: "Jane Roe", type: "person", documents: [gone, second.id, first.id] }]);
    expect(again(hidden)).toEqual((hidden));
  });

  test("works out the documents of a value an earlier build wrote without them: its `from`, and every document that marks it", () => {
    const jane = { id: 1, type: "person", linkId: "", isNew: false, target: { kind: "text", text: "Jane Roe", pieces: [{ page: 0, start: 0, end: 8, boxes: [box], text: "Jane Roe" }] } };
    const document = (id: string, marks: readonly unknown[]) => ({ id, file: `${id}.pdf`, sha256: "00", pages: 1, marks, review: "in-review", download: "none", shown: [] });
    const stored = (from?: string) =>
      JSON.stringify({
        format: "redactorator-project",
        version: 3,
        id: "p1",
        name: "Letters",
        created: "2026-11-21T00:00:00.000Z",
        archived: false,
        documents: [document("d1", []), document("d2", [jane]), document("d3", [])],
        hidden: [{ key: "jane roe", text: "Jane Roe", type: "person", ...(from !== undefined && { from }) }],
      });
    const lists = (text: string) => taken(text).hidden.map(({ hiddenBy }) => hiddenBy);
    expect(lists(stored("d1"))).toEqual([["d1", "d2"]]);
    expect(lists(stored("d2"))).toEqual([["d2"]]);
    // Its document was removed in that build, and none marks it: proposed to every document.
    expect(lists(stored().replace(jane.target.text, "Someone"))).toEqual([[]]);
  });

  test("reads a file of any version without a profile or rejected values as having no profile and nothing rejected", () => {
    const document = { id: "d1", file: "a.pdf", sha256: "00", pages: 1, marks: [], review: "not-started", download: "none", shown: [] };
    const stored = (version: number) =>
      JSON.stringify({ format: "redactorator-project", version, id: "p1", name: "Letters", created: "2026-11-21T00:00:00.000Z", archived: false, hidden: [], documents: [document] });
    for (const version of [1, 2, 3]) {
      const project = taken(stored(version));
      expect(project).not.toHaveProperty("profile");
      expect(project.documents[0]?.rejected).toEqual([]);
    }
  });

  test("reads back a profile and rejected values, and calls a profile with an unknown choice damaged", () => {
    const project = taken(versionOne);
    const [first, ...rest] = project.documents;
    if (first === undefined) throw new Error("No document");
    const chosen: Project = { ...project, profile: { countries: ["us", "in"], industries: [] }, documents: [{ ...first, rejected: ["123456789", "jane@example.com"] }, ...rest] };
    expect(again(chosen)).toEqual((chosen));
    expect(parseProject4(project4Json(chosen, tag).replace('"in"]', '"nz"]'))).toBe("damaged");
  });

  test("reads back a document still being read, reads one without the field as joined, and calls another value damaged", () => {
    const project = taken(versionOne);
    const [first, ...rest] = project.documents;
    if (first === undefined) throw new Error("No document");
    const reading: Project = { ...project, documents: [{ ...first, ocr: "pending" }, ...rest] };
    expect(again(reading)).toEqual((reading));
    expect(project.documents[1]).not.toHaveProperty("ocr");
    expect(parseProject4(project4Json(reading, tag).replace('"ocr":"pending"', '"ocr":"done"'))).toBe("damaged");
  });

  test("leaves a newer version alone, and calls a broken one damaged", () => {
    expect(parseProject(versionOne.replace('"version":1', '"version":4'))).toBe("newer");
    expect(parseProject(versionOne.replace('"review"', '"x"').replace('"version":1', '"version":2'))).toBe("damaged");
  });
});

describe("format 4", () => {
  const jane = { kind: "text", text: "Jane Roe", pieces: [{ page: firstPage, start: 0, end: 8, boxes: [box], text: "Jane Roe" }] } as const;
  const id = newDocumentId();
  const gone = newDocumentId();
  const spelled = { main: "jane roe", type: "person", rows: [{ key: "j a n e r o e", text: "J A N E R O E", type: "address", reach: "here" as const }, { key: "jane roe", text: "Jane Roe", type: "person" }] };
  const shamsHasan = { parts: [{ key: "shams", text: "Shams" }, { key: "hasan rizvi", text: "Hasan Rizvi" }], type: "company", reach: "here" as const };
  // Every field of section 10's shapes filled, those later slices fill included.
  const full: Project = {
    id: "p1",
    name: "Letters",
    created: "2026-11-21T00:00:00.000Z",
    archived: false,
    documents: [
      {
        id,
        file: "a.png",
        sha256: "00",
        pages: 2,
        marks: [
          { id: 1, type: "person", linkId: "", isNew: false, target: jane, source: "manual", reach: "here", merged: true, plain: true, merge: shamsHasan },
          { id: 2, type: "person", linkId: "a", isNew: true, target: { kind: "box", page: firstPage, box } },
        ],
        visible: [
          { id: 3, type: "phone", linkId: "", isNew: false, target: jane, source: "pattern", asks: true, edged: { by: 1, role: "left", was: ["jane roe"], own: true } },
          { id: 4, type: "phone", linkId: "", isNew: false, target: jane, removed: { by: 1, ticked: true, as: "under" } },
        ],
        oneValues: [spelled],
        shown: ["jane roe"],
        removedSeen: ["metadata"],
        rejected: ["123"],
        format: "png",
        draft: {
          from: 2,
          start: { marks: [{ id: 1, type: "person", linkId: "", isNew: false, target: jane, source: "project" }], visible: [], shown: ["x"], oneValues: [spelled] },
          runs: [{ stage: "model", ended: "stopped", notSearched: [firstPage] }],
          skipped: true,
        },
        versions: [
          { number: 1, folder: "v1", approved: "2026-12-20T09:12:00.000Z", files: [{ kind: "redacted", name: "redacted.png", size: 10, sha256: "aa" }] },
          {
            number: 2,
            folder: "v2",
            approved: "2026-12-21T09:12:00.000Z",
            files: [
              { kind: "redacted", name: "redacted.png", size: 11, sha256: "bb" },
              { kind: "pseudonymised", name: "pseudonymised.png", size: 12, sha256: "cc" },
            ],
          },
        ],
      },
    ],
    hidden: [{ key: "jane roe", text: "Jane Roe", type: "person", hiddenBy: [id, gone] }],
    profile: { countries: ["us"], industries: [] },
    model: { auto: "patterns", kinds: { person: false, email: true } },
    held: [{ sha256: "11", id: gone, lastVersion: 3 }],
    takenFrom: { path: ".localguard/pdf-5/project.json", sha256: "ff" },
  };

  test("reads back a record with every field filled, and drops a field it does not know", () => {
    expect(again(full)).toEqual(full);
    const extra = JSON.parse(project4Json(full, tag));
    extra.documents[0].later = true;
    extra.later = { anything: 1 };
    const read = parseProject4(JSON.stringify(extra));
    expect(typeof read === "string" ? read : read.project).toEqual(full);
  });

  test("calls a record damaged when a field it knows can't be read, and leaves a later version alone", () => {
    const written = project4Json(full, tag);
    for (const [from, into] of [
      ['"source":"manual"', '"source":"robot"'],
      ['"reach":"here"', '"reach":"everywhere"'],
      ['"merged":true', '"merged":false'],
      ['"skipped":true', '"skipped":false'],
      ['"asks":true', '"asks":false'],
      ['"plain":true', '"plain":false'],
      ['"as":"under"', '"as":"over"'],
      ['"ticked":true', '"ticked":false'],
      ['"main":"jane roe"', '"main":"nobody"'],
      ['"role":"left"', '"role":"gone"'],
      ['"parts":[{"key":"shams","text":"Shams"},', '"parts":['],
      ['"stage":"model"', '"stage":"ocr"'],
      ['"kind":"pseudonymised"', '"kind":"report"'],
      ['"lastVersion":3', '"lastVersion":0'],
      ['"from":2', '"from":"2"'],
      [`"reader":"${tag}"`, '"reader":"pdf"'],
    ] as const) {
      expect(written).toContain(from);
      expect(parseProject4(written.replace(from, into))).toBe("damaged");
    }
    expect(parseProject4(written.replace('"version":4', '"version":5'))).toBe("newer");
    expect(parseProject4(written.replace('"version":4', '"version":3'))).toBe("damaged");
  });
});

describe("what Auto looks for", () => {
  const project: Project = { id: "p", name: "Letters", created: "2026-12-26T00:00:00.000Z", archived: false, documents: [], hidden: [] };
  const choice = { profile: { countries: ["uk"], industries: [] }, model: { auto: "patterns-and-model", kinds: { person: true, email: false } } } satisfies Pick<Project, "profile" | "model">;
  const user = { auto: "patterns", kinds: { company: false } } as const;

  test("is the project's own choice, else the user's, else what we ship, for the patterns and the model apart", () => {
    const shipped = { countries: ["in"], industries: ["finance", "legal"] };
    expect(choicesOf(undefined, defaultSettings)).toEqual({ profile: shipped, auto: "patterns-and-model", kinds: {} });
    expect(choicesOf(project, { ...user, profile: { countries: [], industries: ["medical"] } })).toEqual({ profile: { countries: [], industries: ["medical"] }, ...user });
    // A project from before this choice has patterns alone.
    expect(choicesOf({ profile: choice.profile }, user)).toEqual({ profile: choice.profile, ...user });
    expect(choicesOf(choice, user)).toEqual({ profile: choice.profile, ...choice.model });
  });

  test("is read back from the project's record and from the settings, and damaged when it can't be read", () => {
    const written = project4Json({ ...project, ...choice }, tag);
    expect(parseProject4(written)).toMatchObject({ project: choice });
    expect(parseProject4(written.replace('"auto":"patterns-and-model"', '"auto":"both"'))).toBe("damaged");
    const settings: Settings = { ...defaultSettings, ...user, profile: choice.profile };
    expect(parseSettings(settingsJson(settings))).toEqual(settings);
    expect(parseSettings(settingsJson(settings).replace('"uk"', '"atlantis"'))).toBe("damaged");
  });
});

describe("parseTexts", () => {
  const tag = readerTag("pdf-3");
  const texts: PageText[] = [{ chars: [{ c: "D", box }, { c: "\n", box: undefined }] }];
  const rounded = [{ chars: [{ c: "D", box: { x0: 72, y0: 99.12, x1: 98.46, y1: 115.6 } }, { c: "\n", box: undefined }] }];

  test("reads back each page's characters and boxes, to a hundredth of a point, with the reader tag and removed kinds", () => {
    expect(parseTexts(textsJson(texts, tag, ["metadata", "form-data"]), 1)).toEqual({ pages: rounded, readerTag: tag, removed: ["metadata", "form-data"] });
  });

  test("reads a version 1 file, from before reader tags, for migrating marks", () => {
    const versionOneTexts = JSON.stringify({ format: "redactorator-text", version: 1, pages: [{ chars: ["D", "\n"], boxes: [72, 99.12, 98.46, 115.6] }] });
    expect(parseTexts(versionOneTexts, 1)).toEqual({ pages: rounded });
  });

  test("leaves a newer version alone, and calls a broken one damaged", () => {
    expect(parseTexts(textsJson(texts, tag, []).replace('"version":2', '"version":3'), 1)).toBe("newer");
    expect(parseTexts(textsJson(texts, tag, []).replace('"removed":[]', '"removed":["unknown-kind"]'), 1)).toBe("damaged");
    expect(parseTexts("{", 1)).toBe("damaged");
  });

  test("calls a file damaged when its pages don't match the document's", () => {
    expect(parseTexts(textsJson([{ chars: [] }], tag, []), 2)).toBe("damaged");
  });

  test("reads back each page's pictures and the ranges of our layer's words, to a hundredth of a point, and a file without them as having none", () => {
    const quad = [
      [72.004, 99.1],
      [98.46, 99.1],
      [98.46, 115.6],
      [72.004, 115.6],
    ] as const;
    const withWords: PageText[] = [{ ...texts[0], chars: texts[0]?.chars ?? [], ocrWords: [{ start: 0, end: 1, quad }] }];
    const pictures = [[{ key: "12", place: [612, 0, 0, 792, 0, 0] as const, width: 1020, height: 1320 }]];
    const read = parseTexts(textsJson(withWords, tag, [], pictures), 1);
    if (typeof read === "string") throw new Error(read);
    expect(read.pictures).toEqual(pictures);
    expect(read.pages[0]?.ocrWords).toEqual([{ start: 0, end: 1, quad: [[72, 99.1], [98.46, 99.1], [98.46, 115.6], [72, 115.6]] }]);
    const plain = parseTexts(textsJson(texts, tag, []), 1);
    expect(plain).not.toHaveProperty("pictures");
    expect(typeof plain === "string" ? plain : plain.pages[0]).not.toHaveProperty("ocrWords");
    expect(parseTexts(textsJson(withWords, tag, [], pictures).replace('"end":1', '"end":3'), 1)).toBe("damaged");
    expect(parseTexts(textsJson(texts, tag, [], [[], []]), 1)).toBe("damaged");
  });

  test("reads back how a text document's sheet is laid out, a PDF's page having none of it", () => {
    const { x0: width, y0: height } = box;
    const sheet = { wraps: [1], quotes: [{ start: 2, text: "> ", box }], gaps: [1], looks: [{ at: 0, text: "\u2764\ufe0f" }], size: { width, height } };
    const letters = texts[0]?.chars.slice(0, 1) ?? [];
    const stored = textsJson([{ chars: [...letters, ...letters], ...sheet }], tag, []);
    const read = parseTexts(stored, 1);
    if (typeof read === "string") throw new Error(read);
    expect(read.pages[0]).toMatchObject(sheet);
    const plain = parseTexts(textsJson(texts, tag, []), 1);
    expect(typeof plain === "string" ? [] : Object.keys(plain.pages[0] ?? {})).toEqual(["chars"]);
    for (const [part, broken] of [['"wraps":[1]', '"wraps":[2]'], ['"gaps":[1]', '"gaps":["1"]'], ['"start":2', '"start":3'], [',"gaps":[1]', ""], ['"at":0', '"at":2'], [`"size":{"width":${width}`, '"size":{"width":0'], [/"size":\{[^}]*\},/, ""]] as const) {
      expect(stored.replace(part, broken), String(part)).not.toBe(stored);
      expect(parseTexts(stored.replace(part, broken), 1), String(part)).toBe("damaged");
    }
  });
});

describe("text pieces", () => {
  const withPieces = (piece: Record<string, unknown>) =>
    JSON.stringify({
      format: "redactorator-project",
      version: 3,
      id: "p1",
      name: "Letters",
      created: "2026-11-21T00:00:00.000Z",
      archived: false,
      hidden: [],
      documents: [
        { id: "d1", file: "a.pdf", sha256: "00", pages: 1, review: "in-review", download: "none", shown: [], marks: [{ id: 1, type: "person", linkId: "", isNew: false, target: { kind: "text", text: "Jane", pieces: [piece] } }] },
      ],
    });
  const pieceOf = (project: Project) => project.documents[0]?.marks[0]?.target;

  test("reads a piece stored without its letters as having none", () => {
    expect(pieceOf(taken(withPieces({ page: 0, start: 5, end: 9, boxes: [box] })))).toMatchObject({ pieces: [{ text: "" }] });
  });

  test("reads a document stored without the removed kinds its approval listed as having listed none", () => {
    expect(taken(withPieces({ page: 0, start: 5, end: 9, boxes: [box], text: "Jane" })).documents[0]?.removedSeen).toEqual([]);
  });

  test("reads back a piece's letters", () => {
    const project = taken(withPieces({ page: 0, start: 5, end: 9, boxes: [box], text: "Jane" }));
    expect(pieceOf(project)).toMatchObject({ pieces: [{ text: "Jane" }] });
    expect(again(project)).toEqual(project);
    const [document] = project.documents;
    const [mark] = document?.marks ?? [];
    if (document === undefined || mark?.target.kind !== "text") throw new Error("No mark");
    const cut: Project = { ...project, documents: [{ ...document, marks: [{ ...mark, target: { ...mark.target, cut: "end" } }] }] };
    expect(again(cut)).toEqual(cut);
  });

  test("takes an approved document over as a first draft, and says one was approved", () => {
    const approved = withPieces({ page: 0, start: 5, end: 9, boxes: [box], text: "Jane" }).replace('"in-review"', '"approved"');
    const read = parseProject(approved);
    if (typeof read === "string") throw new Error(read);
    expect(read.approved).toBe(true);
    expect(read.project.documents[0]).toMatchObject({ draft: { start: { marks: [], visible: [], shown: [], oneValues: [] }, runs: [] }, versions: [] });
    expect(read.project.documents[0]).not.toHaveProperty("download");
  });
});

describe("parseImages", () => {
  const images: PlacedImage[] = [{ page: firstPage, matrix: [288, 0, 0, 192, 100, 100], aspect: 1.5, fingerprint: "0123456789abcdef" }];

  test("reads back each image's page, place, shape and fingerprint", () => {
    expect(parseImages(imagesJson(images), 1)).toEqual(images);
  });

  test("calls a file damaged when an image is on a page the document doesn't have", () => {
    expect(parseImages(imagesJson(images), 0)).toBe("damaged");
  });
});

describe("parseSettings", () => {
  const appearance = { colour: "#ffffff", label: true };

  test("reads a file from before phase 6, without what Auto runs or kinds, with their defaults", () => {
    const before = JSON.stringify({ format: "redactorator-settings", version: 1, appearance, customTypes: ["Client"] });
    expect(parseSettings(before)).toEqual({ appearance, customTypes: ["Client"], auto: "patterns-and-model", kinds: {}, ocr: "on" });
    expect(defaultSettings).toMatchObject({ auto: "patterns-and-model", kinds: {}, ocr: "on" });
  });

  test("reads back what Auto runs and the kinds switched", () => {
    const settings: Settings = { appearance, customTypes: [], auto: "patterns", kinds: { company: false, email: true }, ocr: "off" };
    expect(parseSettings(settingsJson(settings))).toEqual(settings);
    expect(parseSettings(settingsJson(settings).replace('"ocr":"off"', '"ocr":"maybe"'))).toBe("damaged");
  });

  test("drops a kind that names no kind of the model, and calls a file with another value damaged", () => {
    const stored = (auto: unknown, kinds: unknown) => JSON.stringify({ format: "redactorator-settings", version: 1, appearance, customTypes: [], auto, kinds });
    expect(parseSettings(stored("patterns", { person: false, "no-such-kind": true, "another-kind": "auto" }))).toMatchObject({ kinds: { person: false } });
    expect(parseSettings(stored("model-only", {}))).toBe("damaged");
    expect(parseSettings(stored("patterns", { person: "off" }))).toBe("damaged");
    expect(parseSettings(stored("patterns", ["person"]))).toBe("damaged");
  });
});
