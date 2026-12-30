import { describe, expect, test, vi } from "vitest";
import type { AllowancePort } from "../../api/facade";
import type { DocumentHandle } from "../../api/state";
import { noFindings } from "../../model/check";
import type { PackId, Profile } from "../../model/detection";
import type { PageChar, PageModel, PageText } from "../../model/document";
import { everyPlace, type Evidence, type Hit } from "../../model/findings";
import { isPageIndex, isPoints, pointBox, type Box, type PageIndex } from "../../model/geometry";
import { itemKey, rowKey, type Mark } from "../../model/marks";
import { keyOf } from "../../model/match";
import { removalsIn } from "../../model/removals";
import { coveredPlaces } from "../../model/rows";
import { rangeText } from "../../model/pageText";
import { textTarget } from "../../model/selection";
import { defaultSettings, newDocumentId, type Project, type ProjectDocument } from "../../model/project";
import { emptyTable, give, isStandIn, type StandIn, type StandInTable } from "../../model/standIns";
import { READER_TAG } from "../../pdf-protocol/messages";
import type { Store } from "../../storage/store";
import { notStarted, type DetectionClient } from "../detect-client/client";
import { modelClient } from "../detect-client/modelClient";
import { restoreClient } from "../restore-client/client";
import type { PdfClient } from "../pdf-client/client";
import type { ImageCodec } from "../ports";
import type { ClientError } from "../pdf-client/errors";
import { savePrepared } from "../stored/projects";
import type { SessionChange } from "./changes";
import { openSession, type OpenSession, type SessionHost } from "./facade";
import { settledDocument } from "./settled";
import { firstParts, session as reduce } from "./slices";
import { ocrClient } from "../ocr-client/client";

const nothing = (): Promise<ClientError> => Promise.resolve({ code: "worker-not-running" });
// marks.add needs neither: it works from the page texts the Session already holds.
// A paid account's allowance, which these tests never draw on.
const unlimited: AllowancePort = { budget: () => "unlimited", claim: (ids) => Promise.resolve(ids) };
const client: PdfClient = { onStatus: () => () => undefined, start: () => undefined, prepare: nothing, tryPassword: nothing, unlock: nothing, match: nothing, open: nothing, close: () => undefined, render: nothing, text: nothing, apply: nothing, show: nothing, wrap: nothing, encode: nothing, cutProfile: nothing };
const codec: ImageCodec = { decode: () => Promise.resolve(undefined), encodeWebp: () => Promise.reject(new Error("No image codec here")) };
const store: Store = { read: () => Promise.resolve(undefined), write: () => Promise.resolve(), folders: () => Promise.resolve([]), files: () => Promise.resolve([]), remove: () => Promise.resolve() };

/** A store of files in memory. The tests' files are ASCII, so a string is stored a byte per character. */
function memoryStore(): Store & { readonly paths: Map<string, Uint8Array<ArrayBuffer>> } {
  const paths = new Map<string, Uint8Array<ArrayBuffer>>();
  return {
    paths,
    read: (path) => Promise.resolve(paths.get(path)?.slice()),
    write(path, data) {
      paths.set(path, typeof data === "string" ? Uint8Array.from(data, (c) => c.charCodeAt(0)) : data);
      return Promise.resolve();
    },
    folders: () => Promise.resolve([]),
    files: () => Promise.resolve([]),
    remove(path) {
      for (const each of [...paths.keys()]) if (each === path || each.startsWith(`${path}/`)) paths.delete(each);
      return Promise.resolve();
    },
  };
}


/** The one page of the documents here, and a box on it. */
function onePage(): PageModel & { readonly box: Box } {
  const [index, width, height] = [0, 612, 792];
  const box = pointBox(72, 100, 80, 110);
  if (!isPageIndex(index) || !isPoints(width) || !isPoints(height) || box === undefined) throw new Error("A bad page");
  return { index, width, height, box };
}
const { box, ...page } = onePage();

/** The SHA-256 of the four bytes "%PDF", the original the tests of Auto mode store. */
const PDF_SHA256 = "315d429b7714cedb6ad04ac31240145257692630457f3c88253c5beceac76027";

/** A project of one one-page document, "a.pdf", with `marks`; and that document. */
function projectWith(marks: ProjectDocument["marks"]): { readonly project: Project; readonly document: ProjectDocument } {
  const document: ProjectDocument = { id: newDocumentId(), file: "a.pdf", sha256: "00", pages: 1, marks, shown: [], removedSeen: [], rejected: [], visible: [], oneValues: [], versions: [] };
  return { project: { id: "p", name: "Letters", created: "2026-11-24T00:00:00.000Z", archived: false, hidden: [], documents: [document] }, document };
}

/** `text` as a stand-in, failing the test when it is not one. */
function as(text: string): StandIn {
  if (!isStandIn(text)) throw new Error(text);
  return text;
}

const decoded = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : String.fromCharCode(...bytes));

/** Starts no restore worker: these tests restore no PDF, and one that tried would be refused as `restore-failed`. */
const startNoRestoreWorker = () => {
  throw new Error("No restore worker in this test");
};

/**
 * A Session over `project`, with the PDF worker ready. `land` dispatches a change straight to the
 * state, past the gate, as only a gate bug would; `parts` is the Session's part of the state now.
 */
function sessionOver(
  project: Project,
  {
    stored = store,
    pdf = client,
    detection = notStarted,
    standIns = emptyTable,
  }: { readonly stored?: Store; readonly pdf?: PdfClient; readonly detection?: DetectionClient; readonly standIns?: StandInTable | "unreadable" } = {},
) {
  let open: OpenSession | undefined;
  const host: SessionHost = {
    state: () => ({ worker: { status: "ready" }, settings: { ...defaultSettings, auto: "patterns" }, model: { is: "absent", agreed: false }, session: open }),
    dispatch: (_from, change, ...effects) => {
      if (open !== undefined) open = { ...open, parts: reduce(open.parts, change) };
      for (const effect of effects) effect();
    },
    client: pdf,
    detection,
    // Their settings run the pattern stage alone, so no model worker is started.
    model: modelClient(() => {
      throw new Error("No model worker in this test");
    }),
    checkModel: () => undefined,
    // No document of theirs has pictures to read, so no OCR worker is started.
    ocr: ocrClient(() => {
      throw new Error("No OCR worker in this test");
    }),
    restore: restoreClient(startNoRestoreWorker),
    intake: () => Promise.resolve({ added: [], waiting: [], refused: [] }),
    intakeOpened: () => Promise.resolve({ added: [], refused: [] }),
    allowance: unlimited,
    codec,
    ruler: () => Promise.resolve((text) => text.length * 7),
    addCustomType: () => undefined,
    build: "test",
  };
  open = openSession(host, { store: stored, folder: "Letters", project, migrated: false, standIns, newer: false, waiting: [] }, { release: () => undefined }, () => undefined);
  const { session } = open;
  // Each document's prepared files read, with nothing removed, as `begin` finds them.
  for (const { id } of project.documents) host.dispatch(session, { type: "documentPrepared", document: id, removed: [], lost: [] });
  const parts = () => open?.parts ?? firstParts(project, emptyTable, []);
  return { session, land: (change: SessionChange) => host.dispatch(session, change), parts };
}

/** A Session over a one-page document whose page text is "Jane" and is held, with the document open. */
function sessionWithText() {
  const { project, document } = projectWith([]);
  const { session, land } = sessionOver(project);
  const handle: DocumentHandle = { document: document.id, pages: [page] };
  land({ type: "opened", handle });
  land({ type: "pageTextLoaded", handle, page: page.index, text: { chars: [..."Jane"].map((c) => ({ c, box })) } });
  return { session, handle, page: page.index, box };
}

describe("marks.add", () => {
  test("adds text whose offsets lie within its page's text", () => {
    const { session, handle, page } = sessionWithText();
    expect(session.marks.add({ handle, type: "person", target: { kind: "text", pieces: [{ page, start: 0, end: 4 }] } })).toEqual({ ok: true, value: { markId: 1 } });
  });

  test("refuses text whose offsets run past its page's text, or are negative", () => {
    const { session, handle, page } = sessionWithText();
    for (const offsets of [
      { start: 0, end: 5 },
      { start: -1, end: 2 },
      { start: 3, end: 2 },
    ]) {
      expect(session.marks.add({ handle, type: "person", target: { kind: "text", pieces: [{ page, ...offsets }] } })).toEqual({ ok: false, error: { code: "empty-target" } });
    }
  });

  test("refuses a box on a page the document doesn't have", () => {
    const { session, handle, box } = sessionWithText();
    const beyond = 1;
    if (!isPageIndex(beyond)) throw new Error("A bad page");
    expect(session.marks.add({ handle, type: "other", target: { kind: "box", page: beyond, box } })).toEqual({ ok: false, error: { code: "empty-box" } });
  });
});

describe("approval", () => {
  const jane: Mark = { id: 1, type: "person", linkId: "", isNew: false, target: { kind: "text", text: "Jane", pieces: [{ page: page.index, start: 0, end: 4, boxes: [box], text: "Jane" }] } };

  test("needs its document open, since the PDF worker writes its file there", async () => {
    const { project, document } = projectWith([jane]);
    const { session } = sessionOver(project);
    expect(await session.approval.plan(document.id)).toEqual({ ok: false, error: { code: "stale-handle" } });
  });

  test("while its dialog is open, the project takes no change, and no other plan is confirmed or cancelled", async () => {
    const { project, document } = projectWith([jane]);
    const { session, land, parts } = sessionOver(project);
    const plan = { planId: 1, document: document.id, version: 1, changes: { first: true, hidden: 1, shown: 0 }, asks: [], removed: [], file: { state: "writing" }, committing: false } as const;
    land({ type: "planned", plan, from: project, project });
    const busy = { ok: false, error: { code: "busy-approving" } };
    expect(await session.review.remove(document.id, "jane")).toEqual(busy);
    expect(session.labelling.link(document.id, jane.id, "L1")).toEqual(busy);
    expect(session.history.undo(document.id)).toEqual(busy);
    expect(session.versions.start(document.id)).toEqual(busy);
    expect(await session.approval.confirm(2)).toEqual({ ok: false, error: { code: "no-plan" } });
    expect(session.approval.cancel(2)).toEqual({ ok: false, error: { code: "no-plan" } });
    expect(parts().operation.operation).toBe("confirming");
  });
});

describe("choices.save", () => {
  test("stores what Auto looks for in the project record, makes no undo step, and leaves an approved document approved", () => {
    const jane: Mark = { id: 1, type: "person", linkId: "", isNew: false, target: { kind: "box", page: page.index, box } };
    const { project, document } = projectWith([jane]);
    const versions = [{ number: 1, folder: "v1", approved: "2026-12-25T00:00:00.000Z", files: [] }];
    const approved: Project = { ...project, documents: [{ ...document, versions }] };
    const { session, parts } = sessionOver(approved);
    const profile: Profile = { countries: ["us", "in"], industries: ["finance"] };
    expect(session.choices.save({ profile, auto: "patterns", kinds: { person: false } })).toEqual({ ok: true, value: undefined });
    expect(parts().record.present.project).toMatchObject({ profile, model: { auto: "patterns", kinds: { person: false } } });
    expect(parts().record.present.project.documents[0]).toMatchObject({ versions });
    expect(parts().record.present.project.documents[0]).not.toHaveProperty("draft");
    expect(parts().record.steps.size).toBe(0);
    expect(parts().operation.save).toBe("saving");
  });
});

describe("Auto mode", () => {
  const profile: Profile = { countries: ["us"], industries: [] };
  const format: Evidence = { kind: "format", level: "format" };

  function pageAt(index: number): PageIndex {
    if (!isPageIndex(index)) throw new Error("A bad page");
    return index;
  }
  /** A page of these characters, "\n" being one with no box. */
  const pageOf = (chars: readonly string[]): PageText => ({ chars: chars.map((c): PageChar => (c === "\n" ? { c, box: undefined } : { c, box })) });
  const textOf = (line: string): PageText => pageOf([...line]);
  /** A hit on the first page over [start, start + value's length); its text is read from the page as the real worker reads it. */
  const hit = (value: string, start: number, more: Partial<Hit> = {}): Hit => ({
    page: page.index,
    start,
    end: start + value.length,
    text: value,
    identifier: "us-ssn",
    evidence: [format],
    rule: "us-ssn",
    recognizer: "pattern",
    ...more,
  });
  const textMark = (id: number, text: string, start: number): Mark => ({
    id,
    type: "other",
    linkId: "",
    isNew: false,
    target: { kind: "text", text, pieces: [{ page: page.index, start, end: start + text.length, boxes: [box], text }] },
  });

  /** What the fake worker does on each page: answer with these hits, never answer until stopped, or fail. */
  type Answer = readonly Hit[] | "hang" | "fail";

  /**
   * A detection client that answers pages as `answer` says, and counts the packs it was asked for
   * and its stops. As the real worker, it has only the characters it is sent, reads "\n" as one
   * with no box, and reads each hit's text there with `rangeText`.
   */
  function fakeDetection(answer: (page: PageIndex) => Answer) {
    const asked: (readonly PackId[])[] = [];
    let stops = 0;
    let stopped: () => void = () => undefined;
    const client: DetectionClient = {
      async run({ packs, pages, onPage }) {
        asked.push(packs);
        for (const { index, chars } of pages) {
          const answered = answer(index);
          if (answered === "fail") return { ended: "failed", code: "detector-failed", packs: [] };
          if (answered === "hang") {
            await new Promise<void>((resolve) => {
              stopped = resolve;
            });
            return { ended: "stopped", packs: [] };
          }
          const text = pageOf(chars);
          onPage({ page: index, hits: answered.map((each) => ({ ...each, text: rangeText(text, each.start, each.end) })), errors: 0 });
        }
        return { ended: "finished", packs: [{ id: "universal", version: "000000000000" }] };
      },
      stop() {
        stops++;
        stopped();
      },
    };
    return { client, asked, stops: () => stops };
  }

  /**
   * A Session over one document whose stored pages read `lines`, with the original in the folder,
   * `marks` and `rejected`, the project's `profile`, and the fake worker answering as `answer` says.
   */
  async function autoSession({
    lines = ["SSN 123-45-6789"],
    marks = [],
    rejected = [],
    withProfile = true,
    answer = () => [],
    pdf = client,
  }: {
    readonly lines?: readonly string[];
    readonly marks?: readonly Mark[];
    readonly rejected?: readonly string[];
    readonly withProfile?: boolean;
    readonly answer?: (page: PageIndex) => Answer;
    readonly pdf?: PdfClient;
  } = {}) {
    const { project, document } = projectWith([...marks]);
    const id = document.id;
    const withRecord: Project = {
      ...project,
      ...(withProfile ? { profile } : {}),
      // The original's SHA-256 is the one recorded, so it is found (docs/designs/phased-workbench.md, section 10).
    documents: [{ ...document, pages: lines.length, rejected: [...rejected], sha256: PDF_SHA256 }],
    };
    const stored = memoryStore();
    await stored.write(`Letters/${document.file}`, "%PDF");
    const [first, ...rest] = lines.map(textOf);
    if (first === undefined) throw new Error("No pages");
    await savePrepared(stored, "Letters", READER_TAG, id, { preparedBytes: new Uint8Array(0), reading: { texts: [first, ...rest], images: [] }, removed: [] });
    const detection = fakeDetection(answer);
    const opened = sessionOver(withRecord, { stored, pdf, detection: detection.client });
    const running = () => opened.parts().detection.get(id)?.run.state === "running";
    return { ...opened, ...detection, id, stored, running, ended: () => vi.waitFor(() => expect(running()).toBe(false)) };
  }

  test("a run on a document with stored text searches it with the profile's packs and offers its hits, ticked", async () => {
    const { session, id, parts, asked, ended } = await autoSession({ answer: () => [hit("123-45-6789", 4)] });
    expect(await session.detection.run(id)).toEqual({ ok: true, value: undefined });
    await ended();
    expect(asked).toEqual([["universal", "us"]]);
    expect(parts().findings.present.get(id)?.patterns?.findings).toMatchObject([{ key: "123456789", text: "123-45-6789", places: [{ page: page.index, start: 4, end: 15 }], ticked: true }]);
    expect(parts().findings.present.get(id)?.patterns?.notSearched).toEqual([]);
  });

  test("a value followed by a line end is found with the text and key a hand mark over the same range has", async () => {
    const lines = ["SSN 123-45-6789\nNext"];
    const { session, id, parts, ended } = await autoSession({ lines, answer: () => [hit("123-45-6789\n", 4)] });
    await session.detection.run(id);
    await ended();
    const [line] = lines.map(textOf);
    if (line === undefined) throw new Error("No page");
    const marked = textTarget(new Map([[page.index, line]]), [{ page: page.index, start: 4, end: 16 }]);
    if (typeof marked === "string") throw new Error("No target");
    expect(parts().findings.present.get(id)?.patterns?.findings).toMatchObject([{ text: marked.text, key: keyOf(marked.text), places: [{ page: page.index, start: 4, end: 16 }] }]);
    expect(marked.text).toBe("123-45-6789");
  });

  test("a hit where the same value is marked is left out; one inside or around a mark of another value is kept", async () => {
    const { session, id, parts, ended } = await autoSession({
      lines: ["A 123-45-6789 B 987-65-4321 C 555-12-3456"],
      marks: [textMark(1, "123 45 6789", 2), textMark(2, "65-4321", 20), textMark(3, "C 555-12-3456", 28)],
      answer: () => [hit("123-45-6789", 2), hit("987-65-4321", 16), hit("555-12-3456", 30)],
    });
    await session.detection.run(id);
    await ended();
    expect(parts().findings.present.get(id)?.patterns?.findings.map(({ text }) => text)).toEqual(["987-65-4321", "555-12-3456"]);
  });

  test("two hits whose spans overlap are two findings; two hits on one span are one finding with two candidates", async () => {
    const { session, id, parts, ended } = await autoSession({
      lines: ["12-34-56 12345678"],
      answer: () => [
        hit("12-34-56 12345678", 0, { identifier: "uk-sort-code-account" }),
        hit("12345678", 9, { identifier: "us-bank-account" }),
        hit("12345678", 9, { identifier: "in-bank-account" }),
      ],
    });
    await session.detection.run(id);
    await ended();
    const findings = parts().findings.present.get(id)?.patterns?.findings ?? [];
    expect(findings.map(({ text, candidates }) => [text, candidates.map(({ identifier }) => identifier)])).toEqual([
      ["12-34-56 12345678", ["uk-sort-code-account"]],
      ["12345678", ["us-bank-account", "in-bank-account"]],
    ]);
  });

  test("a hit of a rejected value is offered unticked; ticked, the next run marks it and takes it out of the rejected values", async () => {
    const { session, id, parts, ended } = await autoSession({ rejected: ["123456789", "987654321"], answer: () => [hit("123-45-6789", 4)] });
    await session.detection.run(id);
    await ended();
    expect(parts().findings.present.get(id)?.patterns?.findings.map(({ key, ticked }) => [key, ticked])).toEqual([["123456789", false]]);

    expect(session.review.setTicked(id, ["123456789"], true)).toEqual({ ok: true, value: undefined });
    await session.detection.run(id);
    await ended();
    expect(parts().record.present.project.documents[0]).toMatchObject({ marks: [{ target: { text: "123-45-6789" } }], rejected: ["987654321"] });
  });

  test("a lost mark does not count as a mark of its value", async () => {
    const { session, id, parts, land, ended } = await autoSession({ marks: [textMark(1, "123-45-6789", 4)], answer: () => [hit("123-45-6789", 4)] });
    land({ type: "documentPrepared", document: id, removed: [], lost: [1] });
    await session.detection.run(id);
    await ended();
    expect(parts().findings.present.get(id)?.patterns?.findings.map(({ key }) => key)).toEqual(["123456789"]);
  });

  test("during a run, a second run and approving the document are refused; undo and removing a mark are taken", async () => {
    const { session, id, running, parts } = await autoSession({ marks: [textMark(1, "123-45-6789", 4)], answer: () => "hang" });
    await session.detection.run(id);
    expect(running()).toBe(true);
    const busy = { ok: false, error: { code: "busy-detecting" } };
    expect(await session.detection.run(id)).toEqual(busy);
    expect(await session.approval.plan(id)).toEqual(busy);
    const done = { ok: true, value: undefined };
    expect(await session.review.remove(id, "123456789")).toEqual(done);
    expect(parts().record.present.project.documents[0]?.marks).toEqual([]);
    expect(session.history.undo(id)).toEqual(done);
    expect(parts().record.present.project.documents[0]?.marks).toHaveLength(1);
  });

  test("a run looks for the patterns we ship until the project has its own; choices for this run only are used and not kept", async () => {
    const { session, id, parts, asked, ended } = await autoSession({ withProfile: false });
    expect(await session.detection.run(id)).toEqual({ ok: true, value: undefined });
    await ended();
    expect(await session.detection.run(id, { profile: { countries: ["us"], industries: [] }, auto: "patterns", kinds: {} })).toEqual({ ok: true, value: undefined });
    await ended();
    expect(parts().record.present.project).not.toHaveProperty("profile");
    session.choices.save({ profile: { countries: ["uk"], industries: [] }, auto: "patterns", kinds: {} });
    expect(await session.detection.run(id)).toEqual({ ok: true, value: undefined });
    await ended();
    expect(asked).toEqual([
      ["universal", "in", "finance", "legal"],
      ["universal", "us"],
      ["universal", "uk"],
    ]);
  });

  test("a run once with the model waits for the model though the project's own choice leaves it out, and one without it does not", async () => {
    const { session, id, ended } = await autoSession();
    const once = { profile: { countries: [], industries: [] }, kinds: {} };
    expect(await session.detection.run(id, { ...once, auto: "patterns-and-model" })).toEqual({ ok: false, error: { code: "model-absent" } });
    session.choices.save({ ...once, auto: "patterns-and-model" });
    expect(await session.detection.run(id)).toEqual({ ok: false, error: { code: "model-absent" } });
    expect(await session.detection.run(id, { ...once, auto: "patterns" })).toEqual({ ok: true, value: undefined });
    await ended();
  });

  test("Skip starts the first draft once, and a first mark by hand does too, which stays past Auto once it is undone", async () => {
    const { session, id, land, parts } = await autoSession({ lines: ["Jane"] });
    const document = () => parts().record.present.project.documents[0];
    const handle: DocumentHandle = { document: id, pages: [page] };
    land({ type: "opened", handle });
    land({ type: "pageTextLoaded", handle, page: page.index, text: textOf("Jane") });
    expect(session.marks.add({ handle, type: "person", target: { kind: "text", pieces: [{ page: page.index, start: 0, end: 4 }] } }).ok).toBe(true);
    session.history.undo(id);
    expect(document()).toMatchObject({ marks: [], draft: { skipped: true } });
    expect(session.review.skip(id)).toEqual({ ok: false, error: { code: "has-draft" } });
    const other = await autoSession();
    expect(other.session.review.skip(other.id)).toEqual({ ok: true, value: undefined });
    expect(other.parts().record.present.project.documents[0]).toMatchObject({ draft: { skipped: true, runs: [] } });
    expect(other.session.review.skip(other.id)).toEqual({ ok: false, error: { code: "has-draft" } });
  });

  test("a row with a mark and findings is ticked, retyped and set not to spread as one step of undo", async () => {
    const line = "123-45-6789 and 123-45-6789 for Jane";
    const { session, id, land, parts, ended } = await autoSession({ lines: [line], answer: () => [hit("123-45-6789", 0), hit("123-45-6789", 16)] });
    await session.detection.run(id);
    await ended();
    const handle: DocumentHandle = { document: id, pages: [page] };
    land({ type: "opened", handle });
    land({ type: "pageTextLoaded", handle, page: page.index, text: textOf(line) });
    const mark = (start: number, end: number, reach: "every" | "here") => session.marks.add({ handle, type: "us-ssn", target: { kind: "text", pieces: [{ page: page.index, start, end }] }, reach });
    expect(mark(0, 11, "here").ok).toBe(true);
    const row = () => {
      const finding = parts().findings.present.get(id)?.patterns?.findings[0];
      const { marks = [], visible = [] } = parts().record.present.project.documents[0] ?? {};
      return { marked: marks.length, visible: visible.length, sources: marks.map(({ source }) => source), types: marks.map(({ type }) => type), found: finding?.ticks, type: finding?.type, reach: finding?.reach };
    };
    const before = { marked: 1, visible: 0, sources: ["pattern"], types: ["us-ssn"], found: [true], type: "us-ssn", reach: undefined };
    expect(row()).toEqual(before);
    const once = (act: () => unknown, after: Partial<ReturnType<typeof row>>) => {
      expect(act()).toEqual({ ok: true, value: undefined });
      expect(row()).toMatchObject(after);
      session.history.undo(id);
      expect(row()).toEqual(before);
      session.history.redo(id);
      expect(row()).toMatchObject(after);
      session.history.undo(id);
      expect(row()).toEqual(before);
    };
    once(() => session.review.setTicked(id, ["123456789"], false), { marked: 0, visible: 1, found: [false] });
    once(() => session.review.setTicked(id, "all", false), { marked: 0, visible: 1, found: [false] });
    once(() => session.review.retype(id, "123456789", "other"), { types: ["other"], type: "other" });
    once(() => session.review.setReach(id, "123456789", "here"), { reach: "here" });
    expect(session.review.setTicked(id, ["nothing"], true)).toEqual({ ok: false, error: { code: "unknown-row" } });
  });

  test("a found row removed goes with all its places, comes back with undo, and is listed again by the next run, unticked", async () => {
    const { session, id, parts, ended } = await autoSession({ answer: () => [hit("123-45-6789", 4)] });
    const lists = () => listsOf(parts);
    const rows = () => parts().findings.present.get(id)?.patterns?.findings.map(({ key }) => key) ?? [];
    await session.detection.run(id);
    await ended();
    expect(await session.review.remove(id, "123456789")).toEqual({ ok: true, value: undefined });
    expect(rows()).toEqual([]);
    session.history.undo(id);
    expect(rows()).toEqual(["123456789"]);
    session.history.redo(id);
    expect(rows()).toEqual([]);
    expect(parts().record.present.project.documents[0]?.visible).toMatchObject([{ removed: { by: 1, ticked: true } }]);
    await session.detection.run(id);
    await ended();
    expect([rows(), lists()]).toEqual([[], { marks: [], visible: [[1, "123-45-6789"]] }]);
    expect(parts().record.present.project.documents[0]?.visible[0]).not.toHaveProperty("removed");
  });

  /** A review of `line`, open in the viewer, with `texts` found where each first stands from. */
  async function reviewOf(line: string, ...found: readonly (readonly [text: string, start: number])[]) {
    let match: PdfClient["match"] = nothing;
    const opened = await autoSession({ pdf: { ...client, match: (...asked) => match(...asked) }, lines: [line], answer: () => found.map(([text, start]) => hit(text, start)) });
    await opened.session.detection.run(opened.id);
    await opened.ended();
    const handle: DocumentHandle = { document: opened.id, pages: [page] };
    opened.land({ type: "opened", handle });
    opened.land({ type: "pageTextLoaded", handle, page: page.index, text: textOf(line) });
    const findings = () => opened.parts().findings.present.get(opened.id)?.patterns?.findings ?? [];
    return {
      ...opened,
      handle,
      findings,
      /** Has the PDF worker answer where texts stand as `answer` does. */
      matching: (answer: PdfClient["match"]) => {
        match = answer;
      },
      /** Each row Auto found, as "text at starts of its places". */
      listed: () => findings().map((finding) => [finding.key, everyPlace(finding).map(({ span }) => span.start)]),
      /** Each row of the marks and places left visible, but those of longer ones: its key, where it is hidden, and where it is visible. */
      rows: () => {
        const document = opened.parts().record.present.project.documents[0];
        const [marks, visible] = [document?.marks ?? [], document?.visible ?? []];
        const removed = new Set(removalsIn(visible).flatMap(({ places }) => places.map((mark) => mark.id)));
        const covered = new Set([...coveredPlaces({ marks, visible }), ...removed]);
        const startsOf = (list: readonly Mark[], key: string) => list.flatMap((mark) => (itemKey(mark) === key && !covered.has(mark.id) && mark.target.kind === "text" ? [mark.target.pieces[0].start] : [])).toSorted((a, b) => a - b);
        return [...new Set([...marks, ...visible].filter(({ id }) => !covered.has(id)).map(itemKey))].map((key) => [key, startsOf(marks, key), startsOf(visible, key)]);
      },
      /** What an approval would hide: where, and as what. */
      hidden: () =>
        opened
          .parts()
          .record.present.project.documents.flatMap((document) => settledDocument(opened.parts(), document).marks)
          .flatMap(({ target, type }): [number, string][] => (target.kind === "text" ? [[target.pieces[0].start, type]] : []))
          .toSorted(([a], [b]) => a - b),
      mark: (start: number, end: number, type: string, reach: "every" | "here") => opened.session.marks.add({ handle, type, target: { kind: "text", pieces: [{ page: page.index, start, end }] }, reach }),
    };
  }

  /** Moves the place of `key` that starts at `start` to [from, to), as it stands found or marked. */
  function moveEdges({ session, id, parts, findings }: Awaited<ReturnType<typeof reviewOf>>, key: string, start: number, [from, to]: readonly [number, number], nudged = false) {
    const lists = parts().record.present.project.documents.flatMap(({ marks, visible }) => [...marks, ...visible]);
    const mark = lists.find((each) => itemKey(each) === key && each.target.kind === "text" && each.target.pieces[0].start === start);
    const found = findings().filter((each) => each.key === key).flatMap(everyPlace).find(({ place }) => place.start === start);
    return session.review.setEdges(id, mark === undefined ? { key, place: found?.place ?? hit("", start) } : { mark: mark.id }, from, to, nudged);
  }

  test("a found row whose edge moves settles in the same step: its places are marks, it leaves the review, and undo brings it back", async () => {
    const review = await reviewOf("Mr Dana met Dana and Dana again", ["Mr Dana", 0]);
    const { session, id, listed, hidden, rows } = review;
    void moveEdges(review, "mr dana", 0, [3, 7]);
    // At once, with nothing searched afterwards.
    expect(rows()).toEqual([["dana", [3, 12, 21], []]]);
    expect(listed()).toEqual([]);
    expect((await session.review.remove(id, "dana")).ok).toBe(true);
    expect(hidden()).toEqual([]);
    session.history.undo(id);
    expect(rows()).toEqual([["dana", [3, 12, 21], []]]);
    session.history.undo(id);
    expect([rows(), listed()]).toEqual([[], [["mr dana", [0]]]]);
    session.history.redo(id);
    session.history.redo(id);
    expect([hidden(), listed()]).toEqual([[], []]);
  });

  test("moves of one edge from the keyboard are one step of undo, back to the row as it was found", async () => {
    const review = await reviewOf("Dana Rao met Dana", ["Dana Rao", 0]);
    await moveEdges(review, "dana rao", 0, [0, 4], true);
    await moveEdges(review, "dana", 0, [0, 8], true);
    expect(review.rows()).toEqual([["dana rao", [0], []]]);
    review.session.history.undo(review.id);
    expect([review.rows(), review.listed()]).toEqual([[], [["dana rao", [0]]]]);
  });

  test("undo of a moved edge gives back a value that began unticked as it began", async () => {
    const review = await reviewOf("Dana Rao met Dana", ["Dana Rao", 0]);
    const { session, id, land, findings } = review;
    land({ type: "rowsShaped", document: id, rows: { marks: [], visible: [], shown: [], oneValues: [], rejected: ["dana rao"] } });
    session.review.setTicked(id, ["dana rao"], true);
    expect(findings().map(({ ticked }) => ticked)).toEqual([true]);
    await moveEdges(review, "dana rao", 0, [0, 4]);
    session.history.undo(id);
    session.history.undo(id);
    expect(findings().map(({ ticked }) => ticked)).toEqual([false]);
  });

  test("a place joins the found row that reads as it does now, whose own ticks stay", async () => {
    const review = await reviewOf("Mr Dana met Dana and Dana", ["Mr Dana", 0], ["Dana", 12], ["Dana", 21]);
    review.session.review.setTicked(review.id, ["dana"], false);
    await moveEdges(review, "mr dana", 0, [3, 7]);
    expect(review.hidden().map(([start]) => start)).toEqual([3]);
    expect(review.listed()).toEqual([["dana", [12, 21]]]);
  });

  test("two quick moves, the first while a new mark still spreads, both count, in their order", async () => {
    const review = await reviewOf("Shams Hasan Rizvi, Shams Hasan Rizvi", ["Rizvi", 12]);
    const answered = Promise.withResolvers<{ document: number; key: number; page: PageIndex; start: number; end: number }[]>();
    review.matching(() => answered.promise);
    review.mark(0, 5, "person", "every");
    const moves = [moveEdges(review, "shams", 0, [0, 11]), moveEdges(review, "shams", 0, [0, 17])];
    answered.resolve([0, 19].map((start) => ({ document: 0, key: 0, page: page.index, start, end: start + 5 })));
    expect((await Promise.all(moves)).map(({ ok }) => ok)).toEqual([true, true]);
    expect(review.rows()).toEqual([["shams hasan rizvi", [0, 19], []]]);
  });

  test("only the values takes the places picked, whichever they are, and hides nothing else where their whole text stands nowhere", async () => {
    const line = "Shams met Rizvi as Shams and Rizvi";
    const [shams, rizvi] = [[0, 19], [10, 29]];
    for (const first of shams) for (const second of rizvi) {
      const { session, id, parts, hidden } = await reviewOf(line, ["Shams", 0], ["Rizvi", 10]);
      const at = (key: string, start: number) => ({ key, place: { page: page.index, start, end: start + 5 } });
      const before = hidden();
      expect(await session.review.merge(id, [at("rizvi", second), at("shams", first)], "values")).toMatchObject({ ok: true });
      expect(hidden()).toEqual(before);
      const merged = parts().record.present.project.documents.flatMap(({ marks }) => marks.filter(({ merge }) => merge !== undefined));
      expect(merged).toHaveLength(2);
      // In the order they stand on the page.
      expect(new Set(merged.map(rowKey))).toEqual(new Set([first < second ? "shams rizvi" : "rizvi shams"]));
    }
  });

  test("a merged row removed while its values have rows of their own takes the places it held, and the rows keep theirs", async () => {
    const { session, id, hidden, rows } = await reviewOf("Shams met Rizvi as Shams and Rizvi", ["Shams", 0], ["Rizvi", 10]);
    const at = (key: string, start: number) => ({ key, place: { page: page.index, start, end: start + 5 } });
    await session.review.merge(id, [at("shams", 0), at("rizvi", 10)], "values");
    expect((await session.review.remove(id, "shams rizvi")).ok).toBe(true);
    expect([hidden().map(([start]) => start), rows()]).toEqual([[19, 29], [["shams", [19], []], ["rizvi", [29], []]]]);
  });

  test("an edge moved in a merged row, so that it reads as a row Auto found, leaves that row's untick and type as they are", async () => {
    const line = "Ludmila x Volkov-Berg y Ludmila Volkov z";
    const review = await reviewOf(line, ["Ludmila", 0], ["Volkov-Berg", 10], ["Ludmila Volkov", 24]);
    const { session, id, hidden, findings } = review;
    session.review.retype(id, "ludmila volkov", "company");
    session.review.setTicked(id, ["ludmila volkov"], false);
    const at = (key: string) => ({ key, place: findings().filter((each) => each.key === key).flatMap(everyPlace)[0]?.place ?? hit("", 0) });
    await session.review.merge(id, [at("ludmila"), at("volkov-berg")], "values");
    await moveEdges(review, "volkov-berg", 10, [10, 16]);
    // The last is "Ludmila" alone, ticked as a value of its own.
    expect(hidden()).toEqual([[0, "company"], [10, "company"], [24, "us-ssn"]]);
    const visible = review.parts().record.present.project.documents.flatMap((document) => document.visible);
    expect(visible.map((mark) => [itemKey(mark), mark.type])).toEqual([["ludmila volkov", "company"]]);
  });

  test("a merged row removed while its value has a row that reaches only here leaves that row as it is", async () => {
    const { session, id, mark, hidden, rows, parts } = await reviewOf("Shams met Rizvi as Shams");
    mark(0, 5, "person", "here");
    mark(19, 24, "person", "here");
    mark(10, 15, "person", "every");
    const all = () => parts().record.present.project.documents.flatMap(({ marks, visible }) => [...marks, ...visible]);
    const at = (text: string) => ({ mark: all().find((each) => itemKey(each) === text)?.id ?? 0 });
    await session.review.merge(id, [at("shams"), at("rizvi")], "values");
    await session.review.remove(id, "shams rizvi");
    expect(hidden().map(([start]) => start)).toEqual([19]);
    expect(rows()).toEqual([["shams", [19], []]]);
  });

  test("a merged row removed takes what Auto found of its values with it, until Undo", async () => {
    const { session, id, hidden, listed } = await reviewOf("Shams met Rizvi", ["Shams", 0], ["Rizvi", 10]);
    const at = (key: string, start: number) => ({ key, place: { page: page.index, start, end: start + 5 } });
    await session.review.merge(id, [at("shams", 0), at("rizvi", 10)], "values");
    expect((await session.review.remove(id, "shams rizvi")).ok).toBe(true);
    expect([hidden(), listed()]).toEqual([[], []]);
    session.history.undo(id);
    expect(hidden().map(([start]) => start)).toEqual([0, 10]);
  });

  /** The ranges a drag over "Kulkar" in the "Kulkarni" that starts at `start` selects. */
  const partOf = (start: number) => [start, start + 6] as const;

  test("part of a word marked by hand and the same letters as a word are two values: removing one, undone and redone, leaves the other", async () => {
    const { session, id, mark, listed, hidden } = await reviewOf("Kulkarni met Kulkar and Kulkarni", ["Kulkar", 13]);
    expect(mark(...partOf(0), "person", "here").ok).toBe(true);
    expect(await session.review.remove(id, "kulkar*")).toEqual({ ok: true, value: undefined });
    session.history.undo(id);
    expect(hidden().map(([start]) => start)).toEqual([0, 13]);
    session.history.redo(id);
    expect(listed()).toEqual([["kulkar", [13]]]);
    expect(hidden().map(([start]) => start)).toEqual([13]);
  });

  test("a lost mark on part of a word still holds an approval back when the same letters are marked as a word", async () => {
    const { session, id, mark, land, parts } = await reviewOf("Kulkarni met Kulkar and more", ["Kulkar", 13]);
    mark(...partOf(0), "person", "here");
    const [lost] = parts().record.present.project.documents[0]?.marks ?? [];
    if (lost === undefined) throw new Error("No mark");
    land({ type: "documentPrepared", document: id, removed: [], lost: [lost.id] });
    expect(await session.approval.plan(id)).toMatchObject({ ok: false, error: { code: "mark-lost" } });
  });

  test("a value removed twice before its review opens stays removed until both are undone", async () => {
    const { session, id, land, parts, ended } = await autoSession({ lines: ["Dana met Dana", "more"], answer: (at) => (at === 0 ? [hit("Dana", 0), hit("Dana", 9)] : "hang") });
    const handle: DocumentHandle = { document: id, pages: [page] };
    land({ type: "opened", handle });
    land({ type: "pageTextLoaded", handle, page: page.index, text: textOf("Dana met Dana") });
    await session.detection.run(id);
    for (let times = 0; times < 2; times++) {
      expect(session.marks.add({ handle, type: "person", target: { kind: "text", pieces: [{ page: page.index, start: 0, end: 4 }] }, reach: "here" }).ok).toBe(true);
      expect((await session.review.remove(id, "dana")).ok).toBe(true);
    }
    session.detection.stop(id);
    await ended();
    const found = () => parts().findings.present.get(id)?.patterns?.findings.map((finding) => everyPlace(finding).length) ?? [];
    expect(found()).toEqual([]);
    session.history.undo(id);
    session.history.undo(id);
    expect(found()).toEqual([]);
    // The first mark is back, over one of its two places.
    session.history.undo(id);
    expect(found()).toEqual([1]);
  });

  /** Where the row `row` stands at `start`, as a pick or a cross on the page names it. */
  const placeIn = (all: () => readonly Mark[], start: number) => ({ mark: all().find(({ target }) => target.kind === "text" && target.pieces[0]?.start === start)?.id ?? 0 });

  /** A document that reads `line` with each of `ranges` marked by hand, and every place it has. */
  async function rowsOf(line: string, ...ranges: readonly (readonly [start: number, end: number])[]) {
    const review = await reviewOf(line);
    for (const [start, end] of ranges) review.mark(start, end, "person", "every");
    const document = () => review.parts().record.present.project.documents[0];
    const all = () => [...(document()?.marks ?? []), ...(document()?.visible ?? [])];
    return { ...review, all, at: (start: number) => placeIn(all, start), oneValues: () => document()?.oneValues ?? [] };
  }

  test("Only here takes the removal back but for the place whose cross was pressed, and is one step with it", async () => {
    const { session, id, at, hidden } = await rowsOf("Dana met Dana and Dana", [0, 4], [9, 13], [18, 22]);
    expect((await session.review.remove(id, "dana", at(9))).ok).toBe(true);
    expect(hidden()).toEqual([]);
    expect((await session.review.onlyHere(id)).ok).toBe(true);
    expect(hidden().map(([start]) => start)).toEqual([0, 18]);
    session.history.undo(id);
    expect(hidden().map(([start]) => start)).toEqual([0, 9, 18]);
  });

  test("a value removed already is refused, and adds no step", async () => {
    const { session, id, hidden } = await rowsOf("Dana met Rizvi", [0, 4], [9, 14]);
    await session.review.remove(id, "dana");
    expect(await session.review.remove(id, "dana")).toEqual({ ok: false, error: { code: "unknown-row" } });
    session.history.undo(id);
    expect(hidden().map(([start]) => start)).toEqual([0, 9]);
  });

  test("a shorter value inside a removed longer one has its own row there again, and Bring back takes it away", async () => {
    const { session, id, all, hidden, rows } = await rowsOf("Shams Rizvi met Rizvi", [16, 21], [0, 11]);
    const before = rows();
    expect((await session.review.remove(id, "shams rizvi")).ok).toBe(true);
    // No place left readable is without a row or a removal.
    expect(hidden()).toEqual([[6, "person"], [16, "person"]]);
    const by = all().find(({ removed }) => removed !== undefined)?.removed?.by ?? 0;
    expect((await session.review.bringBack(id, by)).ok).toBe(true);
    expect(rows()).toEqual(before);
  });

  test("a value of several spellings is removed whole and brought back as one", async () => {
    const { session, id, at, all, hidden, oneValues } = await rowsOf("Nora Okafor, N Okafor, Nora Okafor", [0, 11], [13, 21], [23, 34]);
    expect((await session.review.mergeAsOne(id, [at(0), at(13)], { main: "nora okafor", type: "person" })).ok).toBe(true);
    expect((await session.review.remove(id, "n okafor")).ok).toBe(true);
    expect(hidden()).toEqual([]);
    const by = all().find(({ removed }) => removed !== undefined)?.removed?.by ?? 0;
    await session.review.bringBack(id, by);
    expect(hidden().map(([start]) => start)).toEqual([0, 13, 23]);
    expect(oneValues()).toMatchObject([{ main: "nora okafor", rows: [{ key: "nora okafor" }, { key: "n okafor" }] }]);
  });

  test("a merge of spellings has one type and gives each row its own back when it is split, or undone", async () => {
    const { session, id, mark, all, hidden, oneValues } = await reviewOf("Nora Okafor, N Okafor").then((review) => {
      const document = () => review.parts().record.present.project.documents[0];
      return { ...review, all: () => document()?.marks ?? [], oneValues: () => document()?.oneValues };
    });
    mark(0, 11, "address", "every");
    mark(13, 21, "person", "here");
    const was = hidden();
    await session.review.mergeAsOne(id, [placeIn(all, 0), placeIn(all, 13)], { main: "nora okafor", type: "person" });
    expect(hidden()).toEqual([[0, "person"], [13, "person"]]);
    session.review.retype(id, "nora okafor", "company");
    expect([hidden(), oneValues()?.[0]?.type]).toEqual([[[0, "company"], [13, "company"]], "company"]);
    expect((await session.review.split(id, "n okafor")).ok).toBe(true);
    expect([hidden(), oneValues()]).toEqual([was, []]);
  });

  test("one value of a removed Concatenate merge marked again brings back itself alone", async () => {
    const { session, id, at, mark, hidden, all } = await rowsOf("Ludmila x Volkov", [0, 7], [10, 16]);
    await session.review.merge(id, [at(0), at(10)], "values");
    await session.review.remove(id, "ludmila volkov");
    mark(10, 16, "person", "every");
    expect(hidden()).toEqual([[10, "person"]]);
    expect(removalsIn(all()).map(({ places }) => places.map((place) => itemKey(place)))).toEqual([["ludmila"]]);
  });

  test("a place removed alone stays readable when an edge moved elsewhere gives its row a text that stands there too", async () => {
    const { session, id, at, hidden, ...review } = await rowsOf("Dana Rao, Dana Rao, Dana Rao", [0, 4], [10, 14], [20, 24]);
    await session.review.remove(id, "dana", at(10));
    await session.review.onlyHere(id);
    await moveEdges({ ...review, session, id, hidden }, "dana", 0, [0, 8]);
    expect(hidden().map(([start]) => start)).toEqual([0, 20]);
  });

  test("an edge moved in one spelling goes on as a spelling of the value, and one that goes back to its text is the old one", async () => {
    const review = await rowsOf("Nora Okafor, N Okafor x", [0, 11], [13, 21]);
    const { session, id, at, oneValues } = review;
    await session.review.mergeAsOne(id, [at(0), at(13)], { main: "nora okafor", type: "person" });
    const keys = () => oneValues().flatMap(({ main, rows }) => [main, ...rows.map(({ key }) => key)]);
    await moveEdges(review, "n okafor", 13, [13, 23]);
    expect(keys()).toEqual(["nora okafor", "nora okafor", "n okafor x"]);
    await moveEdges(review, "nora okafor", 0, [5, 11]);
    expect(keys()).toEqual(["okafor", "okafor", "n okafor x"]);
    session.history.undo(id);
    session.history.undo(id);
    expect(keys()).toEqual(["nora okafor", "nora okafor", "n okafor"]);
  });

  test("a found value marked at one place with another type is hidden everywhere as that type, which its row shows", async () => {
    const { mark, hidden } = await reviewOf("Dana met Dana", ["Dana", 0], ["Dana", 9]);
    expect(mark(0, 4, "company", "here").ok).toBe(true);
    expect(hidden()).toEqual([
      [0, "company"],
      [9, "company"],
    ]);
  });

  test("a row unticked whole stays unticked at its found places once one marked place is ticked again", async () => {
    const line = "Dana met Dana and Dana";
    const { session, id, findings, ended } = await autoSession({ lines: [line], marks: [textMark(1, "Dana", 0)], answer: () => [hit("Dana", 0), hit("Dana", 9), hit("Dana", 18)] }).then((opened) => ({
      ...opened,
      findings: () => opened.parts().findings.present.get(opened.id)?.patterns?.findings[0],
    }));
    await session.detection.run(id);
    await ended();
    expect(findings()?.ticks).toEqual([true, true]);
    session.review.setTicked(id, ["dana"], false);
    expect(findings()?.ticks).toEqual([false, false]);
    session.marks.setHidden(id, [1], true);
    expect(findings()?.ticks).toEqual([false, false]);
  });

  test("undoing a removal leaves the value as an earlier removal left it", async () => {
    const { session, id, mark, listed } = await reviewOf("Dana met Dana", ["Dana", 0], ["Dana", 9]);
    await session.review.remove(id, "dana");
    mark(0, 4, "person", "here");
    await session.review.remove(id, "dana");
    session.history.undo(id);
    session.history.undo(id);
    expect(listed()).toEqual([]);
    session.history.undo(id);
    expect(listed()).toEqual([["dana", [0, 9]]]);
  });

  test("no half of a step is undone alone, past the hundred steps a document keeps or once its marks were placed again", async () => {
    const { session, id, mark, land, parts, findings } = await reviewOf("Dana met Dana", ["Dana", 0], ["Dana", 9]);
    mark(0, 4, "person", "here");
    session.review.setTicked(id, ["dana"], false);
    const unticked = () => [parts().record.present.project.documents[0]?.marks.length, findings()[0]?.ticks];
    expect(unticked()).toEqual([0, [false]]);
    for (let times = 0; times < 50; times++) for (const hidden of [true, false]) session.marks.setHidden(id, [1], hidden);
    for (let times = 0; times < 120; times++) session.history.undo(id);
    expect(unticked()).toEqual([0, [false]]);

    session.review.setTicked(id, ["dana"], true);
    session.review.setTicked(id, ["dana"], false);
    const { marks = [], visible = [] } = parts().record.present.project.documents[0] ?? {};
    land({ type: "reanchored", document: id, marks, visible, workingChanged: false });
    session.history.undo(id);
    expect(unticked()).toEqual([0, [false]]);
  });

  test("a stopped run keeps the hits of the pages searched, and lists the pages it did not search", async () => {
    const { session, id, parts, running, ended } = await autoSession({
      lines: ["SSN 123-45-6789", "SSN 987-65-4321", "SSN 555-12-3456"],
      answer: (at) => (at === 0 ? [hit("123-45-6789", 4)] : "hang"),
    });
    await session.detection.run(id);
    await vi.waitFor(() => expect(parts().detection.get(id)?.run).toEqual({ state: "running", stage: "patterns", page: 2, pages: 3, stages: ["patterns"] }));
    expect(running()).toBe(true);
    expect(session.detection.stop(id)).toEqual({ ok: true, value: undefined });
    await ended();
    expect(parts().findings.present.get(id)?.patterns).toMatchObject({ findings: [{ text: "123-45-6789" }], ended: "stopped", notSearched: [pageAt(1), pageAt(2)] });
  });

  test("a run whose worker failed keeps the hits of the pages searched", async () => {
    const { session, id, parts, ended } = await autoSession({
      lines: ["SSN 123-45-6789", "SSN 987-65-4321", "SSN 555-12-3456"],
      answer: (at) => (at === 0 ? [hit("123-45-6789", 4)] : "fail"),
    });
    await session.detection.run(id);
    await ended();
    expect(parts().findings.present.get(id)?.patterns).toMatchObject({ findings: [{ text: "123-45-6789" }], ended: "failed", notSearched: [pageAt(1), pageAt(2)] });
  });

  /** Removes the stored files whose paths `match` picks. */
  const without = (stored: ReturnType<typeof memoryStore>, match: (path: string) => boolean) => {
    for (const path of [...stored.paths.keys()]) if (match(path)) stored.paths.delete(path);
  };

  test("a run on a document whose stored text is missing starts the update, and is refused", async () => {
    const { session, id, stored, parts } = await autoSession();
    without(stored, (path) => path.includes("/text/"));
    expect(await session.detection.run(id)).toEqual({ ok: false, error: { code: "busy-updating" } });
    // The update finds the PDF worker not running, so preparing the document again fails.
    await vi.waitFor(() => expect(parts().documents.get(id)?.failed).toBe("prepare-failed"));
  });

  test("a run on a document whose stored text and original are gone is refused with the document's code", async () => {
    const { session, id, stored } = await autoSession();
    without(stored, (path) => path.includes("/text/") || path.endsWith(".pdf"));
    expect(await session.detection.run(id)).toEqual({ ok: false, error: { code: "original-missing", data: { file: "a.pdf" } } });
  });

  /** The first document's marks and visible places, as [id, text]. */
  const listsOf = (parts: () => OpenSession["parts"]) => {
    const { marks = [], visible = [] } = parts().record.present.project.documents[0] ?? {};
    const said = (list: readonly Mark[]) => list.map(({ id, target }) => [id, target.kind === "text" ? target.text : ""]);
    return { marks: said(marks), visible: said(visible) };
  };

  test("approving the document is not held back by its open findings", async () => {
    const { session, id, parts, ended } = await autoSession({ answer: () => [hit("123-45-6789", 4)] });
    await session.detection.run(id);
    await ended();
    expect(parts().findings.present.get(id)?.patterns?.findings).toHaveLength(1);
    // Refused only because the document is not open in the PDF worker here.
    expect(await session.approval.plan(id)).toEqual({ ok: false, error: { code: "stale-handle" } });
  });

  test("a ticked finding with the letters of a lost mark takes its place: the preview hides it, and the next run marks it", async () => {
    const written: Parameters<PdfClient["apply"]>[0][] = [];
    const pdf: PdfClient = {
      ...client,
      apply(edits) {
        written.push(edits);
        return Promise.resolve({ bytes: new Uint8Array(0), model: { pages: [page] }, written: [], warnings: noFindings });
      },
    };
    const { session, id, parts, land, ended } = await autoSession({ marks: [textMark(1, "123-45-6789", 4)], answer: () => [hit("123-45-6789", 4)], pdf });
    land({ type: "documentPrepared", document: id, removed: [], lost: [1] });
    land({ type: "opened", handle: { document: id, pages: [page] } });
    expect(await session.output.apply()).toMatchObject({ ok: false, error: { code: "mark-lost" } });
    await session.detection.run(id);
    await ended();
    expect(await session.output.apply()).toEqual({ ok: true, value: undefined });
    // Of the type its row shows, the lost mark's.
    expect(written.at(-1)).toMatchObject([{ kind: "text", start: 4, end: 15, text: "123-45-6789", label: "Redacted" }]);
    expect(listsOf(parts).marks).toEqual([[1, "123-45-6789"]]);
    // Unticked, it no longer stands for the lost mark.
    const place = { page: page.index, start: 4, end: 15 };
    session.findings.setPlaces(id, "patterns", "123456789", [place], false);
    expect(await session.output.apply()).toMatchObject({ ok: false, error: { code: "mark-lost" } });
    session.review.setTicked(id, ["123456789"], true);

    await session.detection.run(id);
    await ended();
    expect(listsOf(parts).marks).toEqual([[2, "123-45-6789"]]);
  });

  test("a second run whose document's text changed drops the findings that no longer read, with a notice, and does not start; pressed again it runs", async () => {
    const { session, id, parts, stored, asked, ended } = await autoSession({ answer: () => [hit("123-45-6789", 4)] });
    await session.detection.run(id);
    await ended();
    await savePrepared(stored, "Letters", READER_TAG, id, { preparedBytes: new Uint8Array(0), reading: { texts: [textOf("SSN 987-65-4321")], images: [] }, removed: [] });

    expect(await session.detection.run(id)).toEqual({ ok: false, error: { code: "findings-dropped" } });
    expect(listsOf(parts)).toEqual({ marks: [], visible: [] });
    expect(parts().findings.present.has(id)).toBe(false);
    expect(parts().detection.get(id)?.notices.patterns).toEqual({ kind: "dropped", reason: "text-changed" });
    expect(asked).toHaveLength(1);
    expect(await session.detection.run(id)).toEqual({ ok: true, value: undefined });
    await ended();
    expect(asked).toHaveLength(2);
  });

  test("a second run settles the first one's findings before it starts: ticked ones are marks, unticked ones visible places, and undo ends", async () => {
    const { session, id, parts, ended } = await autoSession({ lines: ["SSN 123-45-6789 or 987-65-4321"], answer: () => [hit("123-45-6789", 4), hit("987-65-4321", 19)] });
    await session.detection.run(id);
    await ended();
    expect(session.review.setTicked(id, ["123456789"], false)).toEqual({ ok: true, value: undefined });
    expect(session.review.setTicked(id, ["000000000"], false)).toEqual({ ok: false, error: { code: "unknown-row" } });
    await session.detection.run(id);
    await ended();
    expect(listsOf(parts)).toEqual({ marks: [[1, "987-65-4321"]], visible: [[2, "123-45-6789"]] });
    expect(parts().record.present.project.documents[0]).toMatchObject({ rejected: [], draft: { runs: [{ stage: "patterns" }, { stage: "patterns" }] } });
    // What the first run found is not offered again, and nothing takes it back.
    expect(parts().findings.present.get(id)?.patterns?.findings).toEqual([]);
    expect(session.history.undo(id)).toEqual({ ok: true, value: undefined });
    expect(listsOf(parts)).toEqual({ marks: [[1, "987-65-4321"]], visible: [[2, "123-45-6789"]] });
  });

  test("a second run with no findings open leaves undo as it was", async () => {
    const { session, id, parts, ended } = await autoSession({ marks: [textMark(1, "SSN", 0)] });
    expect(await session.review.remove(id, "ssn")).toEqual({ ok: true, value: undefined });
    await session.detection.run(id);
    await ended();
    await session.detection.run(id);
    await ended();
    session.history.undo(id);
    expect(listsOf(parts).marks).toEqual([[1, "SSN"]]);
  });

  test("a second run whose settled findings can't be saved does not start, and deletes no findings file", async () => {
    const { session, id, parts, stored, asked, ended } = await autoSession({ answer: () => [hit("123-45-6789", 4)] });
    await session.detection.run(id);
    await ended();
    expect(await session.flush()).toBe(true);
    const findingsFiles = () => [...stored.paths.keys()].filter((path) => /findings-4\/.*\.(hits|state)\.json$/.test(path));
    expect(findingsFiles()).toHaveLength(2);
    const { write } = stored;
    stored.write = (path, data) => (path.endsWith("/project-4.json") ? Promise.reject(new Error("disk full")) : write(path, data));
    expect(await session.detection.run(id)).toEqual({ ok: false, error: { code: "save-failed" } });
    expect(asked).toHaveLength(1);
    expect(findingsFiles()).toHaveLength(2);
    expect(listsOf(parts).marks).toEqual([[1, "123-45-6789"]]);
    // Nor does the next press, until a save lands.
    expect(await session.detection.run(id)).toEqual({ ok: false, error: { code: "save-failed" } });
    stored.write = write;
    expect(await session.detection.run(id)).toEqual({ ok: true, value: undefined });
    await ended();
    expect(asked).toHaveLength(2);
  });

  test("findings that no longer read stop the preview once, and are dropped with the notice; asked again it is made without them", async () => {
    const written: Parameters<PdfClient["apply"]>[0][] = [];
    const pdf: PdfClient = {
      ...client,
      apply(edits) {
        written.push(edits);
        return Promise.resolve({ bytes: new Uint8Array(0), model: { pages: [page] }, written: [], warnings: noFindings });
      },
    };
    const { session, id, parts, land, stored, ended } = await autoSession({ answer: () => [hit("123-45-6789", 4)], pdf });
    land({ type: "opened", handle: { document: id, pages: [page] } });
    await session.detection.run(id);
    await ended();
    await savePrepared(stored, "Letters", READER_TAG, id, { preparedBytes: new Uint8Array(0), reading: { texts: [textOf("SSN 987-65-4321")], images: [] }, removed: [] });
    expect(await session.output.apply()).toEqual({ ok: false, error: { code: "findings-dropped" } });
    expect(written).toEqual([]);
    expect(parts().detection.get(id)?.notices.patterns).toEqual({ kind: "dropped", reason: "text-changed" });
    expect(await session.output.apply()).toEqual({ ok: true, value: undefined });
    expect(written).toEqual([[]]);
  });

  for (const { what, line, left } of [
    { what: "stand on its new text, more places and all", line: "SSN 123-45-6789 and 123-45-6789", left: true },
    { what: "are dropped with the notice where they no longer read", line: "Tax 987-65-4321", left: false },
  ]) {
    test(`a document prepared again while the project is open: its open findings ${what}`, async () => {
      const pdf: PdfClient = { ...client, prepare: () => Promise.resolve({ preparedBytes: new Uint8Array(0), reading: { texts: [textOf(line)], images: [] }, removed: [] }) };
      const { session, id, parts, stored, ended } = await autoSession({ answer: () => [hit("123-45-6789", 4)], pdf });
      await session.detection.run(id);
      await ended();
      // Its stored text goes, so the next run asks for the update, which prepares it again.
      without(stored, (path) => path.includes("/text/"));
      expect(await session.detection.run(id)).toEqual({ ok: false, error: { code: "busy-updating" } });
      await vi.waitFor(() => expect(parts().operation.operation).toBe("idle"));
      expect(parts().findings.present.get(id)?.patterns?.findings.map(({ places, more }) => [places.length, more.length])).toEqual(left ? [[1, 1]] : undefined);
      expect(parts().detection.get(id)?.notices.patterns).toEqual(left ? undefined : { kind: "dropped", reason: "text-changed" });
      // What settles is what the rows showed.
      await session.detection.run(id);
      await ended();
      expect(listsOf(parts).marks).toEqual(left ? [[1, "123-45-6789"], [2, "123-45-6789"]] : []);
    });
  }

  test("a found value marked by hand and then removed leaves the review, more places and all; undo and redo take that back and make it again", async () => {
    const { session, id, parts, land, ended } = await autoSession({ lines: ["SSN 123-45-6789 and 123-45-6789"], answer: () => [hit("123-45-6789", 4)] });
    await session.detection.run(id);
    await ended();
    const rows = () => parts().findings.present.get(id)?.patterns?.findings.map(({ places, more }) => [places.length, more.length]);
    expect(rows()).toEqual([[1, 1]]);
    const handle: DocumentHandle = { document: id, pages: [page] };
    land({ type: "opened", handle });
    land({ type: "pageTextLoaded", handle, page: page.index, text: textOf("SSN 123-45-6789 and 123-45-6789") });
    expect(session.marks.add({ handle, type: "us-ssn", target: { kind: "text", pieces: [{ page: page.index, start: 4, end: 15 }] } })).toEqual({ ok: true, value: { markId: 1 } });
    expect(rows()).toEqual([[0, 1]]);
    expect(await session.review.remove(id, "123456789")).toEqual({ ok: true, value: undefined });
    expect(rows()).toEqual([]);
    session.history.undo(id);
    session.history.undo(id);
    expect(rows()).toEqual([[1, 1]]);
    session.history.redo(id);
    session.history.redo(id);
    expect(rows()).toEqual([]);
    // The next run finds it at one place, and lists both again, unticked.
    await session.detection.run(id);
    await ended();
    expect([rows(), listsOf(parts)]).toEqual([[], { marks: [], visible: [[1, "123-45-6789"], [2, "123-45-6789"]] }]);
  });

  test("Keep visible gives a value with no row its key alone, and one with a row its places there, unticked", () => {
    const { project, document } = projectWith([{ ...textMark(1, "Jane", 0), reach: "here" }]);
    const hidden = ["Jane", "Roe"].map((text) => ({ key: keyOf(text), text, type: "person", hiddenBy: [newDocumentId()] }));
    const { session, land, parts } = sessionOver({ ...project, hidden });
    const standing = (id: number, text: string, start: number) => ({ target: textMark(id, text, start).target, letters: [{ at: start, box }] });
    land({ type: "proposalsSearched", found: new Map([[document.id, new Map([["jane", [standing(2, "Jane", 20)]], ["roe", [standing(3, "Roe", 30)]]])]]) });
    expect(session.proposals.answer(document.id, ["jane", "roe"], "keep")).toEqual({ ok: true, value: undefined });
    expect(parts().record.present.project.documents[0]).toMatchObject({ marks: [{ id: 1 }], visible: [{ id: 2, reach: "here", target: { text: "Jane" } }], shown: ["roe"] });
  });

  test("Keep visible holds for a value that is the whole text of a merged row here", () => {
    const merge = { parts: [{ key: "jane", text: "Jane" }, { key: "roe", text: "Roe" }], type: "person" };
    const { project, document } = projectWith([{ ...textMark(1, "Jane", 0), merge }, { ...textMark(2, "Roe", 40), merge }]);
    const { session, land, parts } = sessionOver({ ...project, hidden: [{ key: "jane roe", text: "Jane Roe", type: "person", hiddenBy: [newDocumentId()] }] });
    const standing = (start: number) => ({ target: textMark(3, "Jane Roe", start).target, letters: [{ at: start, box }] });
    // The first is where the merge has "Jane", so the text is no place there.
    land({ type: "proposalsSearched", found: new Map([[document.id, new Map([["jane roe", [standing(0), standing(20)]]])]]) });
    expect(session.proposals.answer(document.id, ["jane roe"], "keep")).toEqual({ ok: true, value: undefined });
    expect(parts().record.present.project.documents[0]?.visible.map(({ target }) => target.kind === "text" && target.pieces[0].start)).toEqual([20]);
    expect(session.proposals.answer(document.id, ["jane roe"], "keep")).toMatchObject({ ok: false });
  });

  test("two presses of Auto start one run", async () => {
    let again = false;
    const { session, id, asked, ended } = await autoSession({ answer: () => (again ? "hang" : [hit("123-45-6789", 4)]) });
    await session.detection.run(id);
    await ended();
    again = true;
    const pressed = await Promise.all([session.detection.run(id), session.detection.run(id)]);
    expect(pressed.filter(({ ok }) => ok)).toHaveLength(1);
    expect(pressed).toContainEqual({ ok: false, error: { code: "busy-detecting" } });
    expect(asked).toHaveLength(2);
    session.detection.stop(id);
    await ended();
  });

  test("closing the Session stops a run and ends the worker; the run's hits are lost", async () => {
    const { session, id, parts, stops, running } = await autoSession({ answer: () => "hang" });
    await session.detection.run(id);
    expect(running()).toBe(true);
    expect(await session.close()).toEqual({ ok: true, value: undefined });
    expect(stops()).toBe(1);
    expect(running()).toBe(false);
    expect(parts().findings.present.has(id)).toBe(false);
  });
});

describe("a pseudonymised file", () => {
  const typed = (id: number, text: string, start: number, on = page.index): Mark => ({
    id,
    type: "person",
    linkId: "",
    isNew: false,
    target: { kind: "text", text, pieces: [{ page: on, start, end: start + text.length, boxes: [box], text }] },
  });
  const lineOf = (line: string): PageText => ({ chars: [...line].map((c): PageChar => ({ c, box })) });
  const tableFile = "Letters/.localguard/stand-ins.json";

  /**
   * A Session over two one-page documents, A ("Sign for Sam Okafor and Jane Roe.") and B ("Ines
   * Varga agreed."), each with its stored text and `marks`, A open and the switch on Pseudonymise.
   * The fake worker records the edits it is sent.
   */
  async function pseudonymising({ a, b, lost = [], stored = memoryStore(), standIns }: { readonly a: readonly Mark[]; readonly b: readonly Mark[]; readonly lost?: readonly number[]; readonly stored?: ReturnType<typeof memoryStore>; readonly standIns?: StandInTable | "unreadable" }) {
    const first = projectWith([...a]).document;
    const second: ProjectDocument = { ...projectWith([...b]).document, file: "b.pdf" };
    const project: Project = { ...projectWith([]).project, documents: [first, second] };
    for (const [document, line] of [[first, "Sign for Sam Okafor and Jane Roe."], [second, "Ines Varga agreed."]] as const) {
      await savePrepared(stored, "Letters", READER_TAG, document.id, { preparedBytes: new Uint8Array(0), reading: { texts: [lineOf(line)], images: [] }, removed: [] });
    }
    const sent: Parameters<PdfClient["apply"]>[0][] = [];
    const pdf: PdfClient = {
      ...client,
      apply(edits) {
        sent.push(edits);
        return Promise.resolve({ bytes: new Uint8Array(0), model: { pages: [page] }, written: [], warnings: noFindings });
      },
    };
    const opened = sessionOver(project, { stored, pdf, ...(standIns === undefined ? {} : { standIns }) });
    opened.land({ type: "documentPrepared", document: second.id, removed: [], lost: [...lost] });
    opened.land({ type: "opened", handle: { document: first.id, pages: [page] } });
    expect(opened.session.output.setMode("pseudonymise")).toEqual({ ok: true, value: undefined });
    return { ...opened, sent, stored, first, second };
  }

  test("gives stand-ins to the open document's values alone, in the order of their stretches on a page, saves the table, and sends each stretch as a stand-in", async () => {
    const { session, parts, sent, stored } = await pseudonymising({ a: [typed(1, "Jane Roe", 24), typed(2, "Sam Okafor", 9)], b: [typed(1, "Ines Varga", 0)] });
    expect(await session.output.apply()).toEqual({ ok: true, value: undefined });
    const table = parts().standIns.table;
    // Not the other document's: making a file gives stand-ins to its own document's values (docs/designs/phased-workbench.md, slice 2).
    expect(table === "unreadable" ? [] : table.given.map(({ standIn, text }) => [standIn, text])).toEqual([
      ["PERSON_1", "Sam Okafor"],
      ["PERSON_2", "Jane Roe"],
    ]);
    expect(parts().standIns.revision).toBe(2);
    expect(decoded(stored.paths.get(tableFile))).toContain('"standIn":"PERSON_2"');
    expect(sent.at(-1)).toEqual([
      { kind: "standIn", standIn: "PERSON_1", parts: [{ page: page.index, start: 9, end: 19, text: "Sam Okafor" }] },
      { kind: "standIn", standIn: "PERSON_2", parts: [{ page: page.index, start: 24, end: 32, text: "Jane Roe" }] },
    ]);
  });

  test("gives no stand-in to a document with a lost mark, whose file is refused", async () => {
    const { session, parts, land, first } = await pseudonymising({ a: [typed(1, "Jane Roe", 24), typed(2, "Sam Okafor", 9)], b: [] });
    land({ type: "documentPrepared", document: first.id, removed: [], lost: [1] });
    land({ type: "opened", handle: { document: first.id, pages: [page] } });
    // A lost mark refuses the file itself, so it is given no stand-in either.
    expect(await session.output.apply()).toMatchObject({ ok: false, error: { code: "mark-lost" } });
    const table = parts().standIns.table;
    expect(table === "unreadable" ? [] : table.given).toEqual([]);
  });

  test("is sent to the worker only once the table is on disk", async () => {
    const stored = memoryStore();
    let land: (() => void) | undefined;
    const held: ReturnType<typeof memoryStore> = {
      ...stored,
      write: (path, data) => (path === tableFile ? new Promise<void>((resolve) => (land = () => void stored.write(path, data).then(resolve))) : stored.write(path, data)),
    };
    const { session, sent } = await pseudonymising({ a: [typed(1, "Jane Roe", 24)], b: [], stored: held });
    const applying = session.output.apply();
    await vi.waitFor(() => expect(land).toBeDefined());
    // Whatever the apply does next without the save, it does within these turns.
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(sent).toEqual([]);
    land?.();
    expect(await applying).toEqual({ ok: true, value: undefined });
    expect(sent).toHaveLength(1);
  });

  test("is refused with save-failed when the table cannot be saved, and also when no record is new but another save failed (CUJ 18)", async () => {
    const stored = memoryStore();
    let failing = true;
    const flaky: ReturnType<typeof memoryStore> = { ...stored, write: (path, data) => (failing && (path === tableFile || path.endsWith("/project-4.json")) ? Promise.reject(new Error("disk full")) : stored.write(path, data)) };
    const { session, sent, first } = await pseudonymising({ a: [typed(1, "Jane Roe", 24)], b: [], stored: flaky });
    expect(await session.output.apply()).toMatchObject({ ok: false, error: { code: "save-failed" } });
    expect(sent).toEqual([]);
    failing = false;
    expect(await session.output.apply()).toEqual({ ok: true, value: undefined });
    expect(sent).toHaveLength(1);
    // Nothing new to give, but the project record cannot be saved: no file either.
    failing = true;
    expect(await session.review.remove(first.id, keyOf("Jane Roe"))).toEqual({ ok: true, value: undefined });
    expect(await session.output.apply()).toMatchObject({ ok: false, error: { code: "save-failed" } });
    expect(sent).toHaveLength(1);
  });

  test("writes a value with the stand-in it is linked to, also when the link is made while stand-ins are given", async () => {
    const stored = memoryStore();
    let holding: string | undefined;
    let release: (() => void) | undefined;
    // A's marks partly overlap, so its stored page text is read while stand-ins are given: held here.
    const held: ReturnType<typeof memoryStore> = {
      ...stored,
      read: (path) => (holding !== undefined && path.includes(holding) ? new Promise((resolve) => (release = () => void stored.read(path).then(resolve))) : stored.read(path)),
    };
    const standIns = give(emptyTable, [
      { type: "person", key: keyOf("Sam Okafor"), text: "Sam Okafor" },
      { type: "person", key: keyOf("Jane Roe"), text: "Jane Roe" },
    ]);
    const { session, parts, sent, first } = await pseudonymising({ a: [typed(1, "Jane Roe", 24), typed(2, "Sam Okafor", 9), typed(3, "Okafor and", 13)], b: [], stored: held, standIns });
    holding = first.id;
    const applying = session.output.apply();
    await vi.waitFor(() => expect(release).toBeDefined());
    expect(session.standIns.link(as("PERSON_1"), [as("PERSON_2")])).toEqual({ ok: true, value: undefined });
    // Only the read while stand-ins are given is held; the file's edits read the text again.
    holding = undefined;
    release?.();
    expect(await applying).toEqual({ ok: true, value: undefined });
    expect(sent.at(-1)).toMatchObject([
      { kind: "standIn", standIn: "PERSON_3", parts: [{ text: "Sam Okafor and" }] },
      { kind: "standIn", standIn: "PERSON_1", parts: [{ text: "Jane Roe" }] },
    ]);
    const table = parts().standIns.table;
    expect(table).toMatchObject({ links: [{ type: "person", key: keyOf("Jane Roe"), standIn: "PERSON_1" }] });
    expect(table === "unreadable" ? [] : table.given.map(({ standIn, text }) => [standIn, text])).toEqual([
      ["PERSON_1", "Sam Okafor"],
      ["PERSON_2", "Jane Roe"],
      ["PERSON_3", "Sam Okafor and"],
    ]);
    // One for the link, one for the new record.
    expect(parts().standIns.revision).toBe(2);
    expect(decoded(stored.paths.get(tableFile))).toContain('"links":[{"type":"person","key":"jane roe","standIn":"PERSON_1"}]');
  });

  test("is refused when the table is unreadable; a redacted file is still made", async () => {
    const { session, sent } = await pseudonymising({ a: [typed(1, "Jane Roe", 24)], b: [], standIns: "unreadable" });
    expect(await session.output.apply()).toMatchObject({ ok: false, error: { code: "stand-ins-unreadable" } });
    expect(session.output.setMode("redact")).toEqual({ ok: true, value: undefined });
    expect(await session.output.apply()).toEqual({ ok: true, value: undefined });
    expect(sent.at(-1)).toMatchObject([{ kind: "text", text: "Jane Roe", label: "Person" }]);
  });
});

describe("standIns.link and standIns.split", () => {
  const tableFile = "Letters/.localguard/stand-ins.json";
  const values = ["Jane Roe", "J. Roe", "Ms Roe"].map((text) => ({ type: "person", key: keyOf(text), text }));
  const table = give(emptyTable, [...values, { type: "email", key: "jane@example.com", text: "jane@example.com" }]);
  const stored = () => memoryStore();

  test("change the links, raise the revision once each, and save the table", async () => {
    const disk = stored();
    const { project } = projectWith([]);
    const { session, parts } = sessionOver(project, { stored: disk, standIns: table });
    expect(session.standIns.link(as("PERSON_1"), [as("PERSON_2"), as("PERSON_3")])).toEqual({ ok: true, value: undefined });
    expect(parts().standIns.revision).toBe(1);
    expect(session.standIns.split("person", keyOf("J. Roe"))).toEqual({ ok: true, value: undefined });
    expect(parts().standIns.revision).toBe(2);
    expect(parts().standIns.table).toMatchObject({ given: table.given, links: [{ type: "person", key: keyOf("Ms Roe"), standIn: "PERSON_1" }] });
    expect(await session.flush()).toBe(true);
    expect(decoded(disk.paths.get(tableFile))).toContain('"links":[{"type":"person","key":"ms roe","standIn":"PERSON_1"}]');
  });

  test("are refused for stand-ins of two types, for one not linkable, and for a value with no link, and change nothing", () => {
    const { project } = projectWith([]);
    const { session, parts } = sessionOver(project, { standIns: table });
    expect(session.standIns.link(as("PERSON_1"), [as("EMAIL_1")])).toMatchObject({ ok: false, error: { code: "stand-in-types-differ" } });
    expect(session.standIns.link(as("PERSON_1"), [as("PERSON_9")])).toMatchObject({ ok: false, error: { code: "stand-in-not-linkable" } });
    expect(session.standIns.split("person", keyOf("Jane Roe"))).toMatchObject({ ok: false, error: { code: "spelling-not-linked" } });
    expect(parts().standIns).toMatchObject({ table, revision: 0 });
  });

  test("are refused while the table is unreadable", () => {
    const { project } = projectWith([]);
    const { session } = sessionOver(project, { standIns: "unreadable" });
    expect(session.standIns.link(as("PERSON_1"), [as("PERSON_2")])).toMatchObject({ ok: false, error: { code: "stand-ins-unreadable" } });
    expect(session.standIns.split("person", keyOf("J. Roe"))).toMatchObject({ ok: false, error: { code: "stand-ins-unreadable" } });
  });
});
