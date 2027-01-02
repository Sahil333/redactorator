import { describe, expect, test } from "vitest";
import type { AllowancePort } from "../../../api/facade";
import type { EngineState, Problem } from "../../../api/state";
import { defaultSettings, newDocumentId, type Project } from "../../../model/project";
import { emptyTable, give } from "../../../model/standIns";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { notStarted } from "../../detect-client/client";
import { modelClient } from "../../detect-client/modelClient";
import type { PdfClient } from "../../pdf-client/client";
import type { ImageCodec } from "../../ports";
import type { ClientError } from "../../pdf-client/errors";
import { restoreClient } from "../../restore-client/client";
import { problems } from "../../problems";
import type { SessionChange } from "../../session/changes";
import type { OpenSession, SessionHost } from "../../session/facade";
import { session as reduceSession } from "../../session/slices";
import { saveProject } from "../../stored/projects";
import { standInsFile } from "../../stored/standIns";
import type { LibraryChange } from "../changes";
import type { LibraryHost } from "../host";
import { firstLibrary } from "../slices";
import { noPlace } from "../slices/place";
import { openProject } from "./open";
import { ocrClient } from "../../ocr-client/client";

const folder = "Letters";
const project: Project = { id: "p", name: "Letters", created: "2026-12-01T00:00:00.000Z", archived: false, hidden: [], documents: [] };
const tableFile = standInsFile(folder);

// Every text stored here is ASCII, one byte per character.
const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** A store in memory, holding the project's record and `files`; reading a path in `failing` fails. */
async function storeWith(files: Readonly<Record<string, string>>, failing: readonly string[] = []): Promise<Store> {
  const held = new Map<string, Uint8Array<ArrayBuffer>>(Object.entries(files).map(([path, text]) => [path, bytes(text)]));
  const store: Store = {
    read: (path) => (failing.includes(path) ? Promise.reject(new Error("Not allowed")) : Promise.resolve(held.get(path)?.slice())),
    write: (path, data) => {
      held.set(path, typeof data === "string" ? bytes(data) : data);
      return Promise.resolve();
    },
    folders: (path) => {
      const inside = [...held.keys()].filter((stored) => stored.startsWith(`${path}/`)).map((stored) => stored.slice(path.length + 1).split("/"));
      return Promise.resolve([...new Set(inside.flatMap(([name, ...rest]) => (rest.length > 0 && name !== undefined ? [name] : [])))]);
    },
    files: () => Promise.resolve([]),
    remove: (path) => {
      held.delete(path);
      return Promise.resolve();
    },
  };
  await saveProject(store, { folder, project }, READER_TAG);
  return store;
}

const nothing = (): Promise<ClientError> => Promise.resolve({ code: "worker-not-running" });
// A paid account's allowance, which these tests never draw on.
const unlimited: AllowancePort = { budget: () => "unlimited", claim: (ids) => Promise.resolve(ids) };
const client: PdfClient = { onStatus: () => () => undefined, start: () => undefined, prepare: nothing, tryPassword: nothing, unlock: nothing, match: nothing, open: nothing, close: () => undefined, render: nothing, text: nothing, apply: nothing, show: nothing, wrap: nothing, encode: nothing, cutProfile: nothing };
const codec: ImageCodec = { decode: () => Promise.resolve(undefined), encodeWebp: () => Promise.reject(new Error("No image codec here")) };

/**
 * Opens the project in `store` as the engine root does: changes land on the Library's problems
 * and the open Session's parts, and the project is the only one in the store.
 */
async function opened(store: Store) {
  let current: { problems: readonly Problem[]; session: OpenSession | undefined; revision: number } = { problems: [], session: undefined, revision: 0 };
  const worker: EngineState["worker"] = { status: "ready" };
  const session: SessionHost = {
    state: () => ({ worker, settings: { ...defaultSettings, auto: "patterns" }, model: { is: "absent", agreed: false }, session: current.session }),
    dispatch: (from, change, ...effects) => {
      const open = current.session;
      if (open?.session === from) current = { ...current, session: { ...open, parts: reduceSession(open.parts, change) } };
      for (const effect of effects) effect();
    },
    client,
    detection: notStarted,
    // Their settings run the pattern stage alone, so no model worker is started.
    model: modelClient(() => {
      throw new Error("No model worker in this test");
    }),
    checkModel: () => undefined,
    // No document of theirs has pictures to read, so no OCR worker is started.
    ocr: ocrClient(() => {
      throw new Error("No OCR worker in this test");
    }),
    restore: restoreClient(() => {
      throw new Error("No restore worker in this test");
    }),
    intake: () => Promise.resolve({ added: [], waiting: [], refused: [] }),
    intakeOpened: () => Promise.resolve({ added: [], refused: [] }),
    allowance: unlimited,
    codec,
    ruler: () => Promise.resolve((text) => text.length * 7),
    addCustomType: () => undefined,
    build: "test",
  };
  const dispatch = (change: LibraryChange, ...effects: (() => void)[]) => {
    const revision = current.revision + 1;
    const next = change.type === "opened" ? change.session : change.type === "closed" ? undefined : current.session;
    current = { problems: problems(current.problems, change, revision), session: next, revision };
    for (const effect of effects) effect();
  };
  const host: LibraryHost = {
    state: () => ({ library: { ...firstLibrary, place: { ...noPlace, store } }, worker, session: current.session }),
    dispatch,
    lock: { acquire: () => Promise.resolve({ release: () => undefined }) },
    allowance: unlimited,
    intake: () => Promise.resolve({ added: [], waiting: [], refused: [] }),
    session,
  };
  const result = await openProject(host, { folder, id: project.id, name: project.name }, store);
  if (!result.ok) throw new Error(result.error.code);
  const land = (change: SessionChange) => session.dispatch(result.value, change);
  return { session: result.value, dispatch, land, now: () => current };
}

const tableOf = (open: Awaited<ReturnType<typeof opened>>) => open.now().session?.parts.standIns.table;
const codes = (open: Awaited<ReturnType<typeof opened>>) => open.now().problems.map(({ error }) => error.code);

describe("opening a project reads its table of stand-ins", () => {
  test("a project with no table opens with an empty one, and no notice", async () => {
    const open = await opened(await storeWith({}));
    expect(tableOf(open)).toEqual(emptyTable);
    expect(open.now().session?.parts.standIns.revision).toBe(0);
    expect(codes(open)).toEqual([]);
  });

  test("a project's table opens as its file holds it", async () => {
    const given = [{ standIn: "PERSON_1", type: "person", key: "jane roe", text: "Jane Roe" }];
    const open = await opened(await storeWith({ [tableFile]: JSON.stringify({ format: "redactorator-stand-ins", version: 1, given, links: [] }) }));
    expect(tableOf(open)).toEqual({ given, links: [] });
    expect(codes(open)).toEqual([]);
  });

  test("a project with a damaged table opens with the table unreadable and a notice that names its file", async () => {
    const open = await opened(await storeWith({ [tableFile]: '{"format":"redactorator-stand-ins","version":1,"given":[' }));
    expect(tableOf(open)).toBe("unreadable");
    expect(open.now().problems.map(({ error }) => error)).toEqual([{ code: "stand-ins-unreadable", data: { file: "Letters/.localguard/stand-ins.json" } }]);
  });

  test("a table of a later build, or one that can't be read, is unreadable too", async () => {
    const newer = await opened(await storeWith({ [tableFile]: JSON.stringify({ format: "redactorator-stand-ins", version: 2, given: [], links: [] }) }));
    expect(tableOf(newer)).toBe("unreadable");
    expect(codes(newer)).toEqual(["stand-ins-unreadable"]);
    const failing = await opened(await storeWith({}, [tableFile]));
    expect(tableOf(failing)).toBe("unreadable");
    expect(codes(failing)).toEqual(["stand-ins-unreadable"]);
    const notUtf8 = await storeWith({});
    await notUtf8.write(tableFile, new Uint8Array([0x7b, 0xff, 0x7d]));
    expect(tableOf(await opened(notUtf8))).toBe("unreadable");
  });

  test("the notice stays while the project is open, and goes when it closes", async () => {
    const open = await opened(await storeWith({ [tableFile]: "not json" }));
    open.dispatch({ type: "changeStarted" });
    open.dispatch({ type: "imported" });
    open.dispatch({ type: "storeLoaded", projects: [], settings: defaultSettings, problems: [] });
    open.dispatch({ type: "storeLoadFailed" });
    expect(codes(open)).toEqual(["stand-ins-unreadable", "projects-read-failed"]);
    expect(await open.session.close()).toEqual({ ok: true, value: undefined });
    expect(open.now().session).toBeUndefined();
    expect(codes(open)).toEqual(["projects-read-failed"]);
  });
});

describe("giving stand-ins in an open Session", () => {
  const jane = { type: "person", key: "jane roe", text: "Jane Roe" };
  const bob = { type: "person", key: "bob", text: "Bob" };

  test("takes the new table, raises the revision by its new records, and keeps each document's stretches found", async () => {
    const open = await opened(await storeWith({}));
    const once = give(emptyTable, [jane, bob]);
    const [first, second] = [newDocumentId(), newDocumentId()];
    open.land({ type: "standInsGiven", table: once, found: new Map([[first, []]]) });
    open.land({ type: "standInsGiven", table: once, found: new Map([[second, []]]) });
    expect(open.now().session?.parts.standIns).toEqual({ table: once, revision: 2, found: new Map([[first, []], [second, []]]), kept: new Map() });
  });

  test("never replaces a table that could not be read", async () => {
    const open = await opened(await storeWith({ [tableFile]: "not json" }));
    open.land({ type: "standInsGiven", table: give(emptyTable, [jane]), found: new Map() });
    expect(open.now().session?.parts.standIns).toEqual({ table: "unreadable", revision: 0, found: new Map(), kept: new Map() });
  });
});
