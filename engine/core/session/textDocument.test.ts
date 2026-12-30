// A text document in the whole engine (docs/designs/text-documents.md, section 4), over a project
// stored with one, since no `.txt` can be added yet. The PDF worker is a fake that finds values and
// opens a PDF, and notes what else it is asked.
import { describe, expect, test, vi } from "vitest";
import type { Session } from "../../api/facade";
import { isPageIndex, isPoints } from "../../model/geometry";
import { isRecord } from "../../model/guards";
import { rowKey } from "../../model/marks";
import { findAll, keyOf } from "../../model/match";
import { rangeText } from "../../model/pageText";
import { everyDocument, newDocumentId, type DocumentId, type Project, type ProjectDocument } from "../../model/project";
import { parsePdfRequest } from "../../pdf-protocol/parse";
import { READER_TAG } from "../../pdf-protocol/messages";
import type { Store } from "../../storage/store";
import { createEngine } from "../createEngine";
import { sha256 } from "../hash";
import type { LoadRuler, WorkerChannel } from "../ports";
import { saveProject } from "../stored/projects";

const ZERO_WIDTH_SPACE = "\u200b";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

function memoryStore(): Store & { readonly paths: Map<string, Uint8Array<ArrayBuffer>> } {
  const paths = new Map<string, Uint8Array<ArrayBuffer>>();
  /** What stands directly inside `folder`: the folders, or the files. */
  const inside = (folder: string, isFolder: boolean) => {
    const at = folder === "" ? "" : `${folder}/`;
    const rest = [...paths.keys()].filter((path) => path.startsWith(at)).map((path) => path.slice(at.length).split("/"));
    return Promise.resolve([...new Set(rest.flatMap(([name = "", ...more]) => (more.length > 0 === isFolder ? [name] : [])))]);
  };
  return {
    paths,
    read: (path) => Promise.resolve(paths.get(path)?.slice()),
    write(path, data) {
      paths.set(path, typeof data === "string" ? encoder.encode(data) : data.slice());
      return Promise.resolve();
    },
    folders: (path) => inside(path, true),
    files: (path) => inside(path, false),
    remove(path) {
      for (const each of [...paths.keys()]) if (each === path || each.startsWith(`${path}/`)) paths.delete(each);
      return Promise.resolve();
    },
  };
}

/** A worker of the engine's that answers each message with what `answer` gives for it, once it said `first`. */
function channel(answer: (message: unknown) => unknown, first?: unknown): WorkerChannel {
  let listener: (data: unknown) => void = () => undefined;
  const say = (data: unknown) => {
    if (data !== undefined) queueMicrotask(() => listener(data));
  };
  return {
    post: (message) => say(answer(message)),
    onMessage(heard) {
      listener = heard;
      say(first);
    },
    onMessageError: () => undefined,
    onError: () => undefined,
    terminate: () => undefined,
  };
}

const onePage = (): unknown => {
  const [index, width, height] = [0, 612, 792];
  return isPageIndex(index) && isPoints(width) && isPoints(height) ? { pages: [{ index, width, height }] } : undefined;
};

/** The PDF worker, as far as a project of a PDF and a text needs one, and the types of what it was asked. */
function pdfWorker() {
  const asked: string[] = [];
  const start = () =>
    channel((message) => {
      const request = parsePdfRequest(message);
      if (request === undefined) return undefined;
      asked.push(request.type);
      if (request.type === "open") return { type: "opened", file: request.file, document: onePage() };
      if (request.type !== "match") return undefined;
      return { type: "matched", match: request.match, found: request.documents.flatMap((pages, document) => findAll(pages, request.keys).map((found) => ({ ...found, document }))) };
    }, { type: "ready", readerTag: READER_TAG });
  return { asked, start };
}

/** A detection worker that finds each of `names` wherever its letters stand in the characters it is sent. */
const detectionWorker = (names: readonly string[]) =>
  channel((message) => {
    if (!isRecord(message)) return undefined;
    const { type, run, page, packs, chars } = message;
    if (type === "load") return { type: "ready", run, packs: Array.isArray(packs) ? packs.map((id: unknown) => ({ id, version: "000000000000" })) : [] };
    const text = Array.isArray(chars) ? chars.join("") : "";
    const hits = names.flatMap((name) => {
      const start = text.indexOf(name);
      const isWord = start !== -1 && !/[A-Za-z]/.test(text[start + name.length] ?? "");
      return isWord ? [{ page, start, end: start + name.length, text: name, identifier: "person", evidence: [{ kind: "format", level: "format" }], rule: "name", recognizer: "pattern" }] : [];
    });
    return { type: "hits", run, page, hits, errors: 0 };
  });

const noWorker = (): WorkerChannel => {
  throw new Error("No such worker in this test");
};

const FOLDER = "Letters";
const recordsFolder = `${FOLDER}/.localguard/${READER_TAG}`;

/** The engine with a project open that holds "notes.txt", which reads `source`, stored with no prepared files; and its Session once it has prepared them. */
async function opened(source: string, { names = [], store = memoryStore(), ruler = () => Promise.resolve((text) => text.length * 7) }: { readonly names?: readonly string[]; readonly store?: ReturnType<typeof memoryStore>; readonly ruler?: LoadRuler } = {}) {
  const bytes = encoder.encode(source);
  const document: ProjectDocument = { id: newDocumentId(), file: "notes.txt", format: "text", sha256: await sha256(bytes), pages: 1, marks: [], visible: [], oneValues: [], versions: [], shown: [], removedSeen: [], rejected: [] };
  const project: Project = { id: "p", name: "Letters", created: "2026-12-30T00:00:00.000Z", archived: false, documents: [document], hidden: [] };
  await store.write(`${FOLDER}/notes.txt`, bytes);
  await saveProject(store, { folder: FOLDER, project }, READER_TAG);
  const { asked, start } = pdfWorker();
  const engine = createEngine({
    store,
    startPdfWorker: start,
    startDetectionWorker: () => detectionWorker(names),
    startModelWorker: noWorker,
    startRestoreWorker: noWorker,
    startFetchWorker: () => channel(() => undefined),
    startOcrWorker: noWorker,
    lock: { acquire: () => Promise.resolve({ release: () => undefined }) },
    allowance: { budget: () => "unlimited", claim: (ids) => Promise.resolve(ids) },
    codec: { decode: () => Promise.resolve(undefined), encodeWebp: () => Promise.reject(new Error("No image codec here")) },
    ruler,
    build: "test",
  });
  await vi.waitFor(() => expect(engine.getState().library.projects).toHaveLength(1));
  const session = await engine.library.projects.open(project.id);
  if (!session.ok) throw new Error(session.error.code);
  const state = () => {
    const now = engine.getState().session;
    if (now === undefined) throw new Error("No project is open");
    return now;
  };
  const settled = () => vi.waitFor(() => expect([state().operation, state().save, state().documentStatus.has(document.id)]).toEqual(["idle", "saved", true]));
  await settled();
  return { session: session.value, state, settled, id: document.id, store, asked };
}

type Opened = Awaited<ReturnType<typeof opened>>;

function value<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string } }): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

/** Opens the text and gives its handle, its one page and that page's text. */
async function openText({ session, id }: Pick<Opened, "session" | "id">) {
  const handle = value(await session.viewer.open(id));
  const page = handle.pages[0].index;
  return { handle, page, text: value(await session.viewer.pageText(handle, page)) };
}

/** Marks the first place `letters` stands at in the text's entries, and waits until it has spread. */
async function mark(at: Opened, letters: string, type = "person") {
  const { handle, page, text } = await openText(at);
  const start = text.chars.map(({ c }) => c).join("").indexOf(letters);
  value(at.session.marks.add({ handle, type, target: { kind: "text", pieces: [{ page, start, end: start + letters.length }] } }));
  await vi.waitFor(() => expect(at.asked).toContain("match"));
  await at.settled();
}

const outputOf = (session: Session) => decoder.decode(value(session.output.bytes()));
const documentOf = ({ state, id }: Pick<Opened, "state" | "id">) => everyDocument(state().project).find((document) => document.id === id);
const workingText = (id: DocumentId) => `${recordsFolder}/working/${id}.not-redacted.txt`;

describe("a text document", () => {
  const source = `\ufeff> Dear Rajesh Sharma,\r\n\r\nRa${ZERO_WIDTH_SPACE}jesh\r\n> Sharma. Rajesh Sharma${ZERO_WIDTH_SPACE}Director  \r\n`;

  test("is prepared with no worker, its working copy the text itself, and opened from its page text", async () => {
    const at = await opened(source);
    expect(at.store.paths.get(workingText(at.id))).toEqual(encoder.encode(source));
    const { handle, text } = await openText(at);
    expect(handle.pages).toMatchObject([{ width: 720 }]);
    expect(rangeText(text, 0, text.chars.length)).toBe("Dear Rajesh Sharma, Rajesh Sharma. Rajesh SharmaDirector");
    expect(text.quotes).toHaveLength(2);
    expect(at.asked).not.toContain("open");
    expect(at.asked).not.toContain("prepare");
  });

  test("draws nothing, and lets the PDF worker draw and write nothing either", async () => {
    const at = await opened(source);
    const { handle, page } = await openText(at);
    expect(await at.session.viewer.render(handle, "original", page, 1)).toMatchObject({ ok: false, error: { code: "stale-handle" } });
    expect(at.asked).not.toContain("render");
  });

  test("a mark spreads to every place of its value, in either reading of the text", async () => {
    const at = await opened(source);
    await mark(at, "Rajesh Sharma");
    expect(documentOf(at)?.marks.map(rowKey)).toEqual(Array.from({ length: 3 }, () => keyOf("Rajesh Sharma")));
  });

  test("its cleaned text is the source but for the hidden values, in both modes, and no worker writes it", async () => {
    const at = await opened(source);
    await mark(at, "Rajesh Sharma");
    value(await at.session.output.apply());
    expect(outputOf(at.session)).toBe(`\ufeff> Dear [REDACTED],\r\n\r\n[REDACTED]. [REDACTED]${ZERO_WIDTH_SPACE}Director  \r\n`);
    value(at.session.output.setMode("pseudonymise"));
    value(await at.session.output.apply());
    expect(outputOf(at.session)).toBe(`\ufeff> Dear PERSON_1,\r\n\r\nPERSON_1. PERSON_1${ZERO_WIDTH_SPACE}Director  \r\n`);
    expect(at.state().writtenStandIns).toHaveLength(3);
    expect(at.state().warnings.size).toBe(0);
    expect(at.asked).not.toContain("apply");
  });

  test("its last cleaned text is shown again when it is opened again", async () => {
    const at = await opened(source);
    await mark(at, "Rajesh Sharma");
    value(await at.session.output.apply());
    const made = at.state().output;
    await openText(at);
    expect(at.state().output).toBeUndefined();
    value(await at.session.output.apply());
    expect(at.state().output).toBe(made);
    expect(at.asked).not.toContain("show");
  });

  test("Auto searches both readings, and lists what either finds", async () => {
    const at = await opened(`Rajesh Sharma${ZERO_WIDTH_SPACE}Director and Me${ZERO_WIDTH_SPACE}era Iyer.`, { names: ["Rajesh Sharma", "Meera Iyer"] });
    value(await at.session.detection.run(at.id, { profile: { countries: ["in"], industries: [] }, auto: "patterns", kinds: {} }));
    await vi.waitFor(() => expect(at.state().detection.get(at.id)?.reviews.patterns?.findings).toHaveLength(2));
    await openText(at);
    value(await at.session.output.apply());
    expect(outputOf(at.session)).toBe(`[REDACTED]${ZERO_WIDTH_SPACE}Director and [REDACTED].`);
  });

  test("is approved as a version that keeps both texts, and shows each from the text kept", async () => {
    const at = await opened("Dear Rajesh2, bye");
    await mark(at, "Rajesh");
    const { planId } = value(await at.session.approval.plan(at.id));
    await vi.waitFor(() => expect(at.state().approval?.file.state).toBe("ready"));
    expect(value(await at.session.approval.confirm(planId))).toBe(1);
    const [version] = documentOf(at)?.versions ?? [];
    expect(version?.files.map(({ name }) => name)).toEqual(["redacted.txt"]);

    const redacted = value(await at.session.versions.file(at.id, 1, "redact"));
    expect(decoder.decode(redacted.bytes)).toBe("Dear [REDACTED]2, bye");
    const pseudonymised = value(await at.session.versions.file(at.id, 1, "pseudonymise"));
    expect(decoder.decode(pseudonymised.bytes)).toBe("Dear PERSON_1 2, bye");
    expect(documentOf(at)?.versions[0]?.files.map(({ name }) => name)).toEqual(["redacted.txt", "pseudonymised.txt"]);

    expect(value(await at.session.versions.show(at.id, 1, "redact")).standIns).toEqual([]);
    const shown = value(await at.session.versions.show(at.id, 1, "pseudonymise"));
    expect(shown.pages.pages).toMatchObject([{ width: 720 }]);
    expect(shown.standIns).toMatchObject([{ standIn: "PERSON_1", box: { x0: 24 + 5 * 7, x1: 24 + 13 * 7 } }]);
    expect(at.asked).not.toContain("show");
  });

  test("gives out no file when the cleaned text can't be laid out, and can be tried again", async () => {
    let isBroken = false;
    const at = await opened(source, { ruler: () => (isBroken ? Promise.reject(new Error("No font")) : Promise.resolve((text) => text.length * 7)) });
    await mark(at, "Rajesh Sharma");
    isBroken = true;
    expect(await at.session.output.apply()).toMatchObject({ ok: false, error: { code: "apply-failed" } });
    expect(at.state().operation).toBe("idle");
    expect(at.state().output).toBeUndefined();
    isBroken = false;
    value(await at.session.output.apply());
    expect(outputOf(at.session)).toContain("[REDACTED]");
  });

  test("a mark over blank space alone goes, and holds up nothing", async () => {
    const at = await opened("Name:\t\tRajesh");
    const { handle, page } = await openText(at);
    value(at.session.marks.add({ handle, type: "person", target: { kind: "text", pieces: [{ page, start: 5, end: 7 }] } }));
    value(await at.session.output.apply());
    expect(outputOf(at.session)).toBe("Name:[REDACTED]Rajesh");
  });

  test("a drawn box is refused, since a text has nothing under it", async () => {
    const at = await opened(source);
    const { handle, page, text } = await openText(at);
    const box = text.chars[0]?.box;
    if (box === undefined) throw new Error("No box");
    expect(at.session.marks.add({ handle, type: "person", target: { kind: "box", page, box } })).toMatchObject({ ok: false, error: { code: "empty-box" } });
  });

  test("a working copy that is not the text the document was made from is never written from, and is made again", async () => {
    const at = await opened(source);
    await mark(at, "Rajesh Sharma");
    await at.store.write(workingText(at.id), "Dear Rajesh Sharma, or someone");
    expect(await at.session.output.apply()).toMatchObject({ ok: false, error: { code: "busy-updating" } });
    expect(await at.session.viewer.open(at.id)).toMatchObject({ ok: false, error: { code: "busy-updating" } });
    await at.settled();
    expect(at.store.paths.get(workingText(at.id))).toEqual(encoder.encode(source));
    await openText(at);
    value(await at.session.output.apply());
    expect(outputOf(at.session)).toContain("[REDACTED]");
  });

  test("a page text that is not what the working copy reads as is made again", async () => {
    const at = await opened("Dear Rajesh, bye");
    const path = `${recordsFolder}/text/${at.id}.json`;
    const good = decoder.decode(at.store.paths.get(path));
    await at.store.write(path, good.replace('"D","e","a","r"', '"B","e","a","r"'));
    expect(await at.session.viewer.open(at.id)).toMatchObject({ ok: false, error: { code: "busy-updating" } });
    await at.settled();
    expect(decoder.decode(at.store.paths.get(path))).toBe(good);
    expect((await openText(at)).text.chars[0]?.c).toBe("D");
  });

  test("removing it deletes its working copy", async () => {
    const at = await opened(source);
    value(await at.session.documents.remove(at.id));
    expect([...at.store.paths.keys()].filter((path) => path.includes(at.id))).toEqual([]);
    expect(at.store.paths.has(`${FOLDER}/notes.txt`)).toBe(false);
  });
});
