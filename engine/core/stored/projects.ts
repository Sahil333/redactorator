// Projects in a store: each is a folder holding its originals under their own names and its
// records in a hidden `.localguard/` folder. The record is `project-4.json` there; earlier builds'
// `project.json`, in `.localguard/` or a reader tag's folder, is read only to take it over and never
// written again (docs/designs/phased-workbench.md, section 10). Each reader tag has its own folder,
// holding what that build derived from the originals; files are only ever added, so an older build
// still finds the project as it last saw it (docs/designs/pdf-leak-suite.md, part 3), but for a
// removed document's, which go from this build's tag folder (docs/designs/ocr-and-images.md, T40).
import { formatFiles, isReaderTag, type DocumentFormat, type PageText, type PlacedImage, type Reading, type ReaderTag, type RemovalKind } from "../../model/document";
import type { Mark } from "../../model/marks";
import { modelsFolder } from "../../model/modelFiles";
import type { Stage } from "../../model/detection";
import type { DroppedReason, FindingChange } from "../../model/findings";
import { textsByPage } from "../../model/pageText";
import { askedHere, hiddenTypes, settle, withSettled, type StageFindings } from "../../model/settle";
import { lostPieces, migratePieces } from "../../model/textAnchor";
import {
  imagesJson,
  parseImages,
  parseProject,
  parseProject4,
  PROJECT_4_VERSION,
  parseSettings,
  parseTexts,
  project4Json,
  settingsJson,
  textsJson,
  type StoredFileProblem,
  type StoredTexts,
} from "../formats/project";
import {
  defaultSettings,
  everyDocument,
  isDocumentId,
  phaseOf,
  RECORDS_FOLDER,
  withDraft,
  type DocumentId,
  type Project,
  type ProjectDocument,
  type Settings,
  type TakenFrom,
} from "../../model/project";
import type { Refusal } from "../../api/errors";
import type { WaitingFile } from "../../api/state";
import type { LockPort } from "../ports";
import { sha256 } from "../hash";
import type { Store } from "../../storage/store";
import { parseHits, parseState, stateJson, type FindingsState } from "../formats/findings";
import { everyFindingsFile, findingsFiles, modelFindingsFiles, readParsed, type FindingsFormat } from "./findings";
import { modelHitsJson, parseModelHits, type ModelHits } from "../formats/modelFindings";

const SETTINGS_FILE = `${RECORDS_FOLDER}/settings.json`;
/**
 * Format 4's record, beside the reader tags' folders (docs/designs/phased-workbench.md, section 10).
 * A later format gets a file name of its own, `project-5.json` and on: this build reads none, and a
 * project that holds one deletes no file of a removed document.
 */
const RECORD_4 = "project-4.json";
const LATER_RECORD = /^project-(\d+)\.json$/;
// `folder` is "" for the store's root, as when one project's own folder is imported.
const inFolder = (folder: string, name: string) => (folder === "" ? name : `${folder}/${name}`);
const decoder = new TextDecoder();

/** Where a format-3 record was read from: a reader tag's folder, or `.localguard/` itself, as builds before reader tags wrote them. */
export type ProjectSource = ReaderTag | "root";

/** The folder of a project's records from `source`: its reader folder, or `.localguard/` itself. */
export const recordsIn = (folder: string, source: ProjectSource) => inFolder(folder, source === "root" ? RECORDS_FOLDER : `${RECORDS_FOLDER}/${source}`);
const projectFile = (folder: string, source: ProjectSource) => `${recordsIn(folder, source)}/project.json`;
const record4File = (folder: string) => `${inFolder(folder, RECORDS_FOLDER)}/${RECORD_4}`;
const textFile = (folder: string, source: ProjectSource, id: DocumentId) => `${recordsIn(folder, source)}/text/${id}.json`;
const imagesFile = (folder: string, source: ProjectSource, id: DocumentId) => `${recordsIn(folder, source)}/images/${id}.json`;
/** The working copy holds every marked value until export, so its name says so. A text's is the text itself, and any other's a PDF. */
const workingFile = (folder: string, tag: ReaderTag, id: DocumentId, format: DocumentFormat | undefined) => `${recordsIn(folder, tag)}/working/${id}.not-redacted${format === "text" ? ".txt" : ".pdf"}`;

/** The folder in `.localguard/` of the unlocked copies: a document's file without the password it needs to open (docs/designs/password-protected-pdfs.md, section 6). */
export const UNLOCKED_FOLDER = "unlocked";
const UNLOCKED_ENDING = ".not-redacted.pdf";
export const unlockedPath = (folder: string, id: DocumentId) => `${recordsIn(folder, "root")}/${UNLOCKED_FOLDER}/${id}${UNLOCKED_ENDING}`;

/** The id of the document whose unlocked copy is named `name`; undefined for any other file. */
export function unlockedId(name: string): DocumentId | undefined {
  const id = name.endsWith(UNLOCKED_ENDING) ? name.slice(0, -UNLOCKED_ENDING.length) : undefined;
  return isDocumentId(id) ? id : undefined;
}

/** A document's unlocked copy, or undefined when it has none. It is asked for only once its original is refused as one that needs a password. */
export const readUnlocked = (store: Store, folder: string, id: DocumentId): Promise<Uint8Array<ArrayBuffer> | undefined> => store.read(unlockedPath(folder, id));

/** A project and the folder it lives in. */
export interface StoredProject {
  readonly folder: string;
  readonly project: Project;
}

/**
 * Where a project's record was read from: format 4's, last written by the build of `reader`, with
 * the `project.json` an earlier release would read now (`current`); or a `project.json` of format 3,
 * at `source`, not yet taken over, whose path and hash are `from`, and which had a document approved.
 */
export type RecordSource =
  | { readonly kind: "4"; readonly reader: ReaderTag; readonly current?: TakenFrom }
  | { readonly kind: "3"; readonly source: ProjectSource; readonly from: TakenFrom; readonly approved: boolean };

/** A stored project as read, and where its record was read from. Read from format 3, `project` is taken over in memory only. */
export interface ReadProject extends StoredProject {
  readonly record: RecordSource;
}

/** A project folder whose records this app cannot read. It is shown, and never written over. */
interface UnreadableProject {
  readonly folder: string;
  readonly problem: StoredFileProblem;
}

/** What preparing one document made, for the tag folder. */
export interface PreparedFiles {
  /** The working copy, which the app shows, reads, marks and writes from. */
  readonly preparedBytes: Uint8Array<ArrayBuffer>;
  /** Its pages' text and images, which the project keeps so values and images can be found in it later. */
  readonly reading: Reading;
  readonly removed: readonly RemovalKind[];
  /** What the document was made from: of a text the working copy is the text, and of any other it is a PDF. */
  readonly format?: DocumentFormat;
}

/** A file that passed the engine's preparation, ready to be added to a project. */
export interface NewDocument extends PreparedFiles {
  readonly id: DocumentId;
  readonly file: string;
  /** The file as the user picked it; for a waiting file, which is on disk already, what reads it as it is written. */
  readonly bytes: Uint8Array<ArrayBuffer> | (() => Promise<Uint8Array<ArrayBuffer>>);
  /** The file without the password it needs to open; absent for one that needs none. */
  readonly unlocked?: Uint8Array<ArrayBuffer>;
  readonly sha256: string;
  /** Whether it is written still to be read: OCR is on and preparation listed pictures to read (T5). */
  readonly toRead: boolean;
}

const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** `name`, or `name (2)`, `name (3)` and so on before its extension, whichever is not taken. Ignores case, as macOS and Windows do. */
function unique(name: string, taken: readonly string[]): string {
  const dot = name.lastIndexOf(".");
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let candidate = name;
  for (let n = 2; taken.some((each) => sameName(each, candidate)); n++) candidate = `${stem} (${n})${extension}`;
  return candidate;
}

// Characters Windows or macOS refuse in a file name, and control characters.
const UNSAFE = /[<>:"/\\|?*\u0000-\u001f]/g;

/** A file or folder name made safe for every desktop, never hidden by a leading dot. */
function safeName(name: string, fallback: string): string {
  const cleaned = name.replace(UNSAFE, "-").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 120);
  return cleaned === "" ? fallback : cleaned;
}

/** "Unnamed (1)", "Unnamed (2)" and so on: the lowest that is not in `taken`, ignoring case, as `unique` does. */
export function unnamed(taken: readonly string[]): string {
  let n = 1;
  while (taken.some((each) => sameName(each, `Unnamed (${n})`))) n++;
  return `Unnamed (${n})`;
}

/** A reader tag's format and number: `pdf` and 3 for `pdf-3`. */
function tagParts(tag: ReaderTag): { readonly format: string; readonly number: number } {
  const dash = tag.lastIndexOf("-");
  return { format: tag.slice(0, dash), number: Number(tag.slice(dash + 1)) };
}

/**
 * The format-3 project file in `folder`, and where it is: this build's tag folder; else the newest
 * older one, the highest number below this build's; else `.localguard/` itself. Undefined when
 * there is none.
 */
async function findProjectFile(store: Store, folder: string, tag: ReaderTag): Promise<{ readonly source: ProjectSource; readonly file: Uint8Array<ArrayBuffer> } | undefined> {
  const own = tagParts(tag);
  const tags = (await store.folders(inFolder(folder, RECORDS_FOLDER))).filter(isReaderTag).filter((name) => {
    const { format, number } = tagParts(name);
    return format === own.format && number <= own.number;
  });
  for (const source of [...tags.toSorted((a, b) => tagParts(b).number - tagParts(a).number), "root" as const]) {
    const file = await store.read(projectFile(folder, source));
    if (file !== undefined) return { source, file };
  }
  return undefined;
}

/** The project in `folder` as this build sees it now, or why it can't be read; undefined when there is none. */
export async function readProject(store: Store, folder: string, tag: ReaderTag): Promise<ReadProject | UnreadableProject | undefined> {
  if (!(await store.folders(folder)).includes(RECORDS_FOLDER)) return undefined;
  const [four, three] = await Promise.all([store.read(record4File(folder)), findProjectFile(store, folder, tag)]);
  const current = three && { path: projectFile("", three.source), sha256: await sha256(three.file) };
  if (four !== undefined) {
    const read = parseProject4(decoder.decode(four));
    if (typeof read === "string") return { folder, problem: read };
    return { folder, project: read.project, record: { kind: "4", reader: read.reader, ...(current && { current }) } };
  }
  if (three === undefined || current === undefined) return undefined;
  const taken = parseProject(decoder.decode(three.file));
  if (typeof taken === "string") return { folder, problem: taken };
  return { folder, project: taken.project, record: { kind: "3", source: three.source, from: current, approved: taken.approved } };
}

export type ProjectEntries = readonly (ReadProject | UnreadableProject)[];

export async function listProjects(store: Store, tag: ReaderTag): Promise<ProjectEntries> {
  const folders = (await store.folders("")).filter((folder) => folder !== RECORDS_FOLDER);
  const entries = await Promise.all(folders.map((folder) => readProject(store, folder, tag)));
  return entries.filter((entry) => entry !== undefined);
}

/** The project's record as `project-4.json` holds it on disk now, or undefined when it is missing or can't be read. */
export async function storedRecord(store: Store, folder: string): Promise<Project | undefined> {
  const file = await store.read(record4File(folder)).catch(() => undefined);
  const read = file === undefined ? undefined : parseProject4(decoder.decode(file));
  return read === undefined || typeof read === "string" ? undefined : read.project;
}

/** Writes the project's record, `project-4.json`, as last written by this build; no `project.json` is written again. */
export const saveProject = (store: Store, { folder, project }: StoredProject, tag: ReaderTag): Promise<void> => store.write(record4File(folder), project4Json(project, tag));

/** Each page's text a document's record at `source` holds; undefined when it is missing or damaged. */
async function oldTexts(store: Store, folder: string, source: ProjectSource, document: ProjectDocument): Promise<readonly PageText[] | undefined> {
  const file = await store.read(textFile(folder, source, document.id));
  const stored = file === undefined ? undefined : parseTexts(decoder.decode(file), document.pages);
  return stored === undefined || typeof stored === "string" ? undefined : stored.pages;
}

/** The file at `path` parsed: undefined when there is none, "damaged" when it doesn't parse. A read that fails throws, so the update stops, to be tried again. */
async function readWhole<T>(store: Store, path: string, parse: (text: string) => T | undefined): Promise<T | "damaged" | undefined> {
  const file = await store.read(path);
  return file === undefined ? undefined : (parse(decoder.decode(file)) ?? "damaged");
}

/** The user's changes in a stored review: none of another run's, so unticks never carry into a run the user didn't review. */
const changesOf = (state: FindingsState | undefined, run: string): ReadonlyMap<string, FindingChange> => (state?.kind === "open" && state.run === run ? state.changes : new Map());

/** A stage's stored findings, or "damaged" when its hits or its ticks can't be read: settled without its ticks, a review would hide its unticked values. */
function stageOf(stage: Stage, hits: Pick<ModelHits, "run" | "hits"> & Partial<Pick<ModelHits, "owned">> | "damaged" | undefined, state: FindingsState | "damaged" | undefined): StageFindings | "damaged" | undefined {
  if (hits === undefined) return undefined;
  if (hits === "damaged" || state === "damaged") return "damaged";
  return { stage, hits: hits.hits, changes: changesOf(state, hits.run), ...(hits.owned && { owned: hits.owned }) };
}

/**
 * `document` with its open findings settled, as an update to this build's reader takes the project
 * over (docs/designs/phased-workbench.md, section 6): those the reader folder `other` holds in
 * `format`, on the text that reader stored, which `texts` reads only when there are some. A document
 * that settles anything gets a draft. A stage whose findings, ticks or text can't be read leaves its notice in `own`, this build's folder,
 * which keeps no other findings file of the document; a model stage the update cut off leaves its
 * record of the pages it read, so its own notice still says which it did not. `other`'s files stay,
 * so an update cut short, as by a read that fails, settles again.
 */
async function withFindingsSettled(
  store: Store,
  project: Project,
  document: ProjectDocument,
  { other, own, format, texts: read }: { readonly other: string; readonly own: string; readonly format: FindingsFormat; readonly texts: () => Promise<readonly PageText[] | undefined> },
): Promise<ProjectDocument> {
  await Promise.all(everyFindingsFile(own, document.id).map((path) => store.remove(path)));
  // An approved document's were left behind by a tab that closed after the approval: settling them would change it. A first
  // run's draft may not be stored yet, so a document with no draft and no version settles.
  if (phaseOf(document) === "approved") return document;
  const from = { patterns: findingsFiles(other, document.id, format), model: modelFindingsFiles(other, document.id, format) };
  const [hits, state, modelHits, modelState] = await Promise.all([
    readWhole(store, from.patterns.hits, parseHits),
    readWhole(store, from.patterns.state, parseState),
    readWhole(store, from.model.hits, parseModelHits),
    readWhole(store, from.model.state, parseState),
  ]);
  const into = { patterns: findingsFiles(own, document.id), model: modelFindingsFiles(own, document.id) };
  const dropped = (stage: Stage, reason: DroppedReason) => store.write(into[stage].state, stateJson({ kind: "dropped", reason }));
  const open: StageFindings[] = [];
  for (const [stage, found] of [["patterns", stageOf("patterns", hits, state)], ["model", stageOf("model", modelHits, modelState)]] as const) {
    if (found === "damaged") await dropped(stage, "reader-changed");
    else if (found !== undefined) open.push(found);
  }
  if (open.length === 0) return document;
  const texts = await read();
  if (texts === undefined) {
    for (const { stage } of open) await dropped(stage, "reader-changed");
    return document;
  }
  const pages = textsByPage(texts);
  const isLost = ({ target }: Mark) => target.kind === "text" && lostPieces(target, pages).length > 0;
  const lost = new Set([...document.marks, ...document.visible].filter(isLost).map(({ id }) => id));
  const settled = settle({ texts, stages: open, marks: document.marks, visible: document.visible, shown: document.shown, rejected: document.rejected, lost, asked: askedHere(project, document), elsewhere: hiddenTypes(project, document.id) });
  for (const stage of settled.unreadable) await dropped(stage, "text-changed");
  const settles = new Set(open.map(({ stage }) => stage));
  const isCutOff = typeof modelHits === "object" && modelHits.ended === undefined;
  if (isCutOff && settles.has("model") && !settled.unreadable.includes("model")) await store.write(into.model.hits, modelHitsJson({ ...modelHits, hits: [] }));
  if (settled.marks.length + settled.visible.length + settled.rejected.length === 0) return document;
  return withSettled(withDraft(document), settled);
}

/** Copies `document`'s format-3 findings files in `readerFolder` to format 4's names, each missing one removed there; whether a review is open among them. */
async function copiedFindings(store: Store, readerFolder: string, document: DocumentId): Promise<boolean> {
  const pairs = everyFindingsFile(readerFolder, document, "3").map((from, at) => [from, everyFindingsFile(readerFolder, document)[at] ?? from] as const);
  await Promise.all(
    pairs.map(async ([from, into]) => {
      const file = await store.read(from);
      await (file === undefined ? store.remove(into) : store.write(into, file));
    }),
  );
  const states = [findingsFiles(readerFolder, document).state, modelFindingsFiles(readerFolder, document).state];
  const read = await Promise.all(states.map((path) => readParsed(store, path, parseState)));
  return read.some((state) => state?.kind === "open");
}

/**
 * Takes a format-3 project over to format 4 (docs/designs/phased-workbench.md, section 10), before
 * any other write: fills in the letters its marks lack from the older stored text, copies its open
 * findings to format 4's names, or, from another reader, settles them on that text,
 * and writes `project-4.json` last. A document with findings open is a first draft too. A copy
 * made earlier, while that file was absent, is made afresh.
 */
async function takeOver(store: Store, { folder, project }: ReadProject, source: ProjectSource, from: TakenFrom, tag: ReaderTag): Promise<Project> {
  const own = recordsIn(folder, tag);
  const documents = await Promise.all(
    everyDocument(project).map(async (document): Promise<ProjectDocument> => {
      if (source !== tag) {
        const texts = await oldTexts(store, folder, source, document);
        const pages = texts && textsByPage(texts);
        const migrated = { ...document, marks: document.marks.map((mark): Mark => (mark.target.kind === "text" ? { ...mark, target: migratePieces(mark.target, pages) } : mark)) };
        return withFindingsSettled(store, project, migrated, { other: recordsIn(folder, source), own, format: "3", texts: () => Promise.resolve(texts) });
      }
      // A document with findings open is a first draft too.
      return (await copiedFindings(store, own, document.id)) ? withDraft(document) : document;
    }),
  );
  const taken = { ...project, documents, takenFrom: from };
  await saveProject(store, { folder, project: taken }, tag);
  return taken;
}

/** `project`, last written by a build of the reader `reader`, with every document's findings settled on that reader's text (`withFindingsSettled`). */
async function settledAll(store: Store, folder: string, project: Project, reader: ReaderTag, tag: ReaderTag): Promise<Project> {
  const documents: ProjectDocument[] = [];
  for (const document of everyDocument(project)) {
    const texts = () => oldTexts(store, folder, reader, document);
    documents.push(await withFindingsSettled(store, project, document, { other: recordsIn(folder, reader), own: recordsIn(folder, tag), format: "4", texts }));
  }
  return { ...project, documents };
}

/** A project as format 4 keeps it for this build, and what opening it should say. */
export interface Kept {
  readonly project: Project;
  /** It was last written by a build of another reader, or taken over from one: every document is prepared again. */
  readonly migrated: boolean;
  /** An earlier release changed its `project.json` since it was taken over; said once. */
  readonly earlier: boolean;
  /** It was just taken over with a document approved, which has to be approved once more. */
  readonly again: boolean;
}

/**
 * The project as format 4 keeps it for this build, written first when need be: taken over when it
 * was read from format 3; and, when another reader's build wrote it last, with the findings that
 * build left open settled on its text, and this build's tag.
 * With `noticing`, as a project opens, a `project.json` an earlier release changed since is noted,
 * so the notice is said once.
 */
export async function inRecord(store: Store, read: ReadProject, tag: ReaderTag, noticing = false): Promise<Kept> {
  const { folder, project, record } = read;
  if (record.kind === "3") return { project: await takeOver(store, read, record.source, record.from, tag), migrated: record.source !== tag, earlier: false, again: record.approved };
  const { current, reader } = record;
  const was = project.takenFrom;
  const earlier = noticing && current !== undefined && was !== undefined && (current.path !== was.path || current.sha256 !== was.sha256);
  const kept = earlier ? { ...project, takenFrom: current } : project;
  const settled = reader === tag ? kept : await settledAll(store, folder, kept, reader, tag);
  if (earlier || reader !== tag) await saveProject(store, { folder, project: settled }, tag);
  return { project: settled, migrated: reader !== tag, earlier, again: false };
}

/** The paths a document's prepared files can take in the tag folder, to delete them: its working copy, as a PDF and as a text, since a removed file's entry keeps no format; its text and images. */
export const preparedPaths = (folder: string, tag: ReaderTag, id: DocumentId) => [workingFile(folder, tag, id, undefined), workingFile(folder, tag, id, "text"), textFile(folder, tag, id), imagesFile(folder, tag, id)] as const;

/** Writes a document's working copy, text and images into the tag folder. */
export async function savePrepared(store: Store, folder: string, tag: ReaderTag, id: DocumentId, { preparedBytes, reading, removed, format }: PreparedFiles): Promise<void> {
  await store.write(workingFile(folder, tag, id, format), preparedBytes);
  await store.write(textFile(folder, tag, id), textsJson(reading.texts, tag, removed, reading.pictures));
  await store.write(imagesFile(folder, tag, id), imagesJson(reading.images));
}

/** Why written documents are not kept: a free account's allowance is used up, or the server that counts documents did not answer. */
type NotKept = "free-limit" | "count-unreachable";

/** Of the documents just written, those to keep, and why the others are not kept. */
export type Keep = (ids: readonly DocumentId[]) => Promise<{ readonly kept: readonly DocumentId[]; readonly reason: NotKept }>;

/** The documents written and kept, and those written and not kept, with why. */
export interface Written {
  readonly documents: readonly ProjectDocument[];
  readonly left: readonly NewDocument[];
  readonly reason: NotKept;
}

/**
 * Writes each new original, its unlocked copy when it has one, and its prepared files into the tag
 * folder, and returns the documents to add to the project. If one fails, every file it started to write is removed again, the
 * failed one included (the browser creates a file before writing it), so no file is left that
 * the project does not list. Once all are written, `keep` says which to keep; the files of the
 * others are removed, for the reason `keep` gave.
 */
export async function writeOriginals(store: Store, { folder, project }: StoredProject, added: readonly NewDocument[], tag: ReaderTag, keep: Keep): Promise<Written> {
  // A name is free only when no file in the folder has it, whether the record lists that file or
  // not: one a closed tab left, or one put there by hand, is never written over. A new project's
  // folder is not there yet.
  const there = await store.files(folder).catch((): string[] => []);
  const taken = [...everyDocument(project).map((document) => document.file), ...there];
  const started: { readonly document: ProjectDocument; readonly paths: readonly string[] }[] = [];
  let decided: Awaited<ReturnType<Keep>>;
  try {
    for (const each of added) {
      const { id, file, bytes, unlocked, sha256, reading, toRead, format } = each;
      // The original keeps its own name, and so its type; one with no name left is named by its format.
      const name = unique(safeName(file, `Document${format === undefined ? ".pdf" : formatFiles[format].endings[0]}`), [...taken, RECORDS_FOLDER]);
      taken.push(name);
      const document: ProjectDocument = {
        id,
        file: name,
        sha256,
        pages: reading.texts.length,
        marks: [],
        visible: [],
        oneValues: [],
        versions: [],
        shown: [],
        removedSeen: [],
        rejected: [],
        ...(toRead && { ocr: "pending" }),
        ...(format !== undefined && { format }),
      };
      started.push({ document, paths: [`${folder}/${name}`, ...(unlocked === undefined ? [] : [unlockedPath(folder, id)]), ...preparedPaths(folder, tag, id)] });
      await store.write(`${folder}/${name}`, typeof bytes === "function" ? await bytes() : bytes);
      if (unlocked !== undefined) await store.write(unlockedPath(folder, id), unlocked);
      await savePrepared(store, folder, tag, id, each);
    }
    decided = await keep(started.map(({ document }) => document.id));
  } catch (error) {
    await Promise.all(started.flatMap(({ paths }) => paths).map((path) => store.remove(path)));
    throw error;
  }
  const kept = new Set(decided.kept);
  const dropped = started.filter(({ document }) => !kept.has(document.id));
  // The claim is made, so a file that can't be removed is left behind, as one a closed tab leaves.
  await Promise.allSettled(dropped.flatMap(({ paths }) => paths).map((path) => store.remove(path)));
  return { documents: started.flatMap(({ document }) => (kept.has(document.id) ? [document] : [])), left: added.filter(({ id }) => !kept.has(id)), reason: decided.reason };
}

/** A document's text as this build stored it, or why it can't be used; undefined when there is none. */
export async function readTexts(store: Store, folder: string, tag: ReaderTag, document: ProjectDocument): Promise<StoredTexts | StoredFileProblem | undefined> {
  const file = await store.read(textFile(folder, tag, document.id));
  return file === undefined ? undefined : parseTexts(decoder.decode(file), document.pages);
}

/** A document's images as this build stored them, or why they can't be used; undefined when there are none. */
export async function readImages(store: Store, folder: string, tag: ReaderTag, document: ProjectDocument): Promise<PlacedImage[] | StoredFileProblem | undefined> {
  const file = await store.read(imagesFile(folder, tag, document.id));
  return file === undefined ? undefined : parseImages(decoder.decode(file), document.pages);
}

/** A document's working copy, or undefined when it is not in the tag folder. A text's is its original's bytes, and one that is not counts as missing. */
export async function readWorking(store: Store, folder: string, tag: ReaderTag, document: ProjectDocument): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const bytes = await store.read(workingFile(folder, tag, document.id, document.format));
  const isMissing = document.format === "text" && bytes !== undefined && (await sha256(bytes)) !== document.sha256;
  return isMissing ? undefined : bytes;
}

/**
 * Runs `fill` on a new folder named `name`, made unique, and removes the folder again if it fails
 * part way. Never `.localguard`, nor the folder the model is kept in.
 */
async function intoNewFolder<T>(store: Store, name: string, fill: (folder: string) => Promise<T>): Promise<T> {
  const folder = unique(safeName(name, "Project"), [...(await store.folders("")), RECORDS_FOLDER, modelsFolder]);
  try {
    return await fill(folder);
  } catch (error) {
    await store.remove(folder);
    throw error;
  }
}

/** The chosen files listed as waiting, and those that could not be written, with why. */
export interface WaitingWritten {
  readonly listed: readonly WaitingFile[];
  readonly refused: readonly Refusal[];
}

/**
 * Makes a project in a new folder named by its id, which no rename changes, of the waiting files
 * `writeWaiting` writes there and the documents `keep` keeps, with the chosen files neither takes
 * refused. When there is none of either, the folder is removed and no project is made.
 */
export function createProject(
  store: Store,
  name: string,
  added: readonly NewDocument[],
  tag: ReaderTag,
  keep: Keep,
  writeWaiting: (folder: string) => Promise<WaitingWritten>,
): Promise<{ readonly stored?: StoredProject; readonly refused: readonly Refusal[] }> {
  const id = crypto.randomUUID();
  return intoNewFolder(store, id, async (folder) => {
    const project: Project = { id, name, created: new Date().toISOString(), archived: false, documents: [], hidden: [] };
    const waiting = await writeWaiting(folder);
    const written = await writeOriginals(store, { folder, project }, added, tag, keep);
    const { documents } = written;
    const refused = [...waiting.refused, ...written.left.map(({ file }): Refusal => ({ file, error: { code: written.reason } }))];
    if (documents.length === 0 && waiting.listed.length === 0) {
      await store.remove(folder);
      return { refused };
    }
    const stored = { folder, project: { ...project, documents } };
    await saveProject(store, stored, tag);
    return { stored, refused };
  });
}

/**
 * Whether a later release keeps a record of the project in `folder` in a format this one does not
 * read, `project-5.json` or later. A records folder that can't be listed counts as holding one, so
 * no file of a removed document is deleted on a guess.
 */
export async function hasNewerRecord(store: Store, folder: string): Promise<boolean> {
  const files = await store.files(inFolder(folder, RECORDS_FOLDER)).catch(() => undefined);
  return files === undefined || files.some((name) => Number(LATER_RECORD.exec(name)?.[1] ?? 0) > PROJECT_4_VERSION);
}

/**
 * Every `project.json` in a project's records: its own at `.localguard/`, and each reader tag's.
 * A copy with a new id leaves them all out once its `project-4.json` holds that id, so no earlier
 * release lists two projects of one id (docs/designs/phased-workbench.md, section 10).
 */
async function removeOldRecords(store: Store, folder: string): Promise<void> {
  const tags = (await store.folders(inFolder(folder, RECORDS_FOLDER))).filter(isReaderTag);
  await Promise.all([projectFile(folder, "root"), ...tags.map((tag) => projectFile(folder, tag))].map((path) => store.remove(path)));
}

/**
 * The copy read from `target` given its own id and name: taken over first when need be, written as
 * `project-4.json` with no record of where it came from, and only then without any `project.json`.
 */
async function withNewId(store: Store, read: ReadProject, tag: ReaderTag, given: (project: Project) => Project): Promise<StoredProject> {
  const { takenFrom: _was, ...current } = (await inRecord(store, read, tag)).project;
  const copy = { folder: read.folder, project: given(current) };
  await saveProject(store, copy, tag);
  await removeOldRecords(store, read.folder);
  return copy;
}

/**
 * Copies a project's originals and its whole `.localguard/` folder, versions and every record
 * included, into a folder named by the copy's own id, then gives the copy that id and its name.
 */
export function duplicateProject(store: Store, read: ReadProject, tag: ReaderTag): Promise<StoredProject> {
  const { folder, project } = read;
  const name = `${project.name} (copy)`;
  const id = crypto.randomUUID();
  return intoNewFolder(store, id, async (target) => {
    for (const document of everyDocument(project)) await store.write(`${target}/${document.file}`, await readOriginal(store, folder, document));
    await copyFolder(store, `${folder}/${RECORDS_FOLDER}`, store, `${target}/${RECORDS_FOLDER}`);
    return withNewId(store, { ...read, folder: target }, tag, (copied) => ({ ...copied, id, name, created: new Date().toISOString() }));
  });
}

/** `name`, or `name (2)`, `name (3)` and so on, whichever no project in `taken` has, ignoring case. */
function copyName(name: string, taken: readonly string[]): string {
  let candidate = name;
  for (let n = 2; taken.some((each) => sameName(each, candidate)); n++) candidate = `${name} (${n})`;
  return candidate;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, at) => byte === b[at]);

/** Copies the folder at `fromPath` into `intoPath`, file by file, each read back and checked whole. */
async function copyFolder(from: Store, fromPath: string, into: Store, intoPath: string): Promise<void> {
  for (const name of await from.files(fromPath)) {
    const file = await from.read(inFolder(fromPath, name));
    if (file === undefined) throw new Error("A file went while it was copied");
    await into.write(`${intoPath}/${name}`, file);
    const copy = await into.read(`${intoPath}/${name}`);
    if (copy === undefined || !sameBytes(file, copy)) throw new Error("A copied file does not match its original");
  }
  for (const name of await from.folders(fromPath)) await copyFolder(from, inFolder(fromPath, name), into, `${intoPath}/${name}`);
}

/**
 * Copies the project folder at `folder` in `from` into a new folder in `into`, whole. A project
 * whose id is already there becomes a separate copy, with a new id that names its folder and a name
 * like "Name (2)", so nothing there is ever written over. Any other keeps its folder's `name` when
 * one is given, as a move does, or else is named by its id, and is copied as it is. `only`, for an
 * import: the documents it claimed; a copy that holds any other is removed, and the copy fails.
 */
async function copyProjectInto(from: Store, folder: string, into: Store, tag: ReaderTag, name?: string, only?: ReadonlySet<DocumentId>): Promise<void> {
  const there = (await listProjects(into, tag)).flatMap((entry) => ("project" in entry ? [entry.project] : []));
  const found = await readProject(from, folder, tag);
  const own = found !== undefined && "project" in found ? found.project.id : undefined;
  const twin = own !== undefined && there.some(({ id }) => id === own);
  const newId = crypto.randomUUID();
  await intoNewFolder(into, twin ? newId : (name ?? own ?? folder), async (target) => {
    await copyFolder(from, folder, into, target);
    const copied = await readProject(into, target, tag);
    const readable = copied !== undefined && "project" in copied ? copied : undefined;
    // The folder may have changed since its documents were claimed.
    if (only !== undefined && (readable === undefined || !everyDocument(readable.project).every(({ id }) => only.has(id)))) throw new Error("The project changed while it was imported");
    if (twin && readable !== undefined) await withNewId(into, readable, tag, (current) => ({ ...current, id: newId, name: copyName(current.name, there.map((each) => each.name)) }));
  });
}

/** Whether two folders hold the same files, byte for byte, and the same folders, all the way down. */
async function sameFolder(a: Store, aPath: string, b: Store, bPath: string): Promise<boolean> {
  const sorted = (names: string[]) => names.toSorted().join("/");
  const [aFiles, bFiles, aFolders, bFolders] = await Promise.all([a.files(aPath), b.files(bPath), a.folders(aPath), b.folders(bPath)]);
  if (sorted(aFiles) !== sorted(bFiles) || sorted(aFolders) !== sorted(bFolders)) return false;
  for (const name of aFiles) {
    const [x, y] = await Promise.all([a.read(`${aPath}/${name}`), b.read(`${bPath}/${name}`)]);
    if (x === undefined || y === undefined || !sameBytes(x, y)) return false;
  }
  for (const name of aFolders) if (!(await sameFolder(a, `${aPath}/${name}`, b, `${bPath}/${name}`))) return false;
  return true;
}

/** Whether `into` already holds this very project, unchanged: the same id, file for file. */
async function alreadyThere(from: Store, entry: StoredProject, into: Store, tag: ReaderTag): Promise<boolean> {
  const twin = (await listProjects(into, tag)).find((each) => "project" in each && each.project.id === entry.project.id);
  return twin !== undefined && (await sameFolder(from, entry.folder, into, twin.folder));
}

/** Moves a project folder: copies it in under its own name, checked, then removes the old copy. */
async function moveFolder(from: Store, folder: string, into: Store, tag: ReaderTag): Promise<void> {
  await copyProjectInto(from, folder, into, tag, folder);
  await from.remove(folder);
}

/** The projects in `store` that can be read, but for the one whose id is `but`. */
const othersIn = async (store: Store, but: string, tag: ReaderTag): Promise<readonly Project[]> =>
  (await listProjects(store, tag)).flatMap((entry) => ("project" in entry && entry.project.id !== but ? [entry.project] : []));

/** What a name the app gave looks like, as `unnamed` gives it. */
const UNNAMED = /^Unnamed \(\d+\)$/i;

/**
 * Gives `read`, which is about to move into `into`, a name that no other project there has, when one
 * there has its name. It is renamed where it is, so that a move tried again finds the same name.
 */
async function renameApart(from: Store, read: ReadProject, into: Store, tag: ReaderTag): Promise<void> {
  const { id, name } = read.project;
  const there = (await othersIn(into, id, tag)).map((project) => project.name);
  if (!there.some((each) => sameName(each, name))) return;
  // The names of those still to move are left to them.
  const taken = [...there, ...(await othersIn(from, id, tag)).map((project) => project.name)];
  const { project } = await inRecord(from, read, tag);
  await saveProject(from, { folder: read.folder, project: { ...project, name: UNNAMED.test(name) ? unnamed(taken) : copyName(name, taken) } }, tag);
}

/** Moves one readable project, while no other tab has it open; false when one does. */
async function moveProject(from: Store, entry: StoredProject, into: Store, locks: LockPort, tag: ReaderTag): Promise<boolean> {
  const hold = await locks.acquire(entry.project.id);
  if (hold === undefined) return false;
  try {
    // Another tab may have moved it, or changed it, while this one waited.
    const now = await readProject(from, entry.folder, tag);
    if (now === undefined) return true;
    if ("project" in now) {
      if (await alreadyThere(from, now, into, tag)) {
        await from.remove(now.folder);
        return true;
      }
      await renameApart(from, now, into, tag);
    }
    await moveFolder(from, entry.folder, into, tag);
    return true;
  } finally {
    hold.release();
  }
}

/**
 * Moves the app's settings: into `into` when it has none, and otherwise only the custom mark
 * types `into` lacks, so its own settings stay as they were.
 */
async function moveSettings(from: Store, into: Store): Promise<void> {
  if ((await from.read(SETTINGS_FILE)) === undefined) return;
  const [moving, there] = await Promise.all([loadSettings(from), loadSettings(into)]);
  if (typeof moving !== "string" && typeof there !== "string") {
    const customTypes = [...new Set([...there.customTypes, ...moving.customTypes])];
    if ((await into.read(SETTINGS_FILE)) === undefined) await saveSettings(into, moving);
    else if (customTypes.length > there.customTypes.length) await saveSettings(into, { ...there, customTypes });
  }
  await from.remove(RECORDS_FOLDER);
}

/**
 * Moves every project in `from` into `into`, one at a time: each is copied and checked before
 * its old copy is removed; one already there unchanged, as after browser data was cleared and
 * the project imported again, is only removed. A project open in another tab can't be moved
 * now; the names of those left behind are returned. The app's settings go too, unless `into`
 * has its own.
 */
export async function moveProjects(from: Store, into: Store, locks: LockPort, tag: ReaderTag): Promise<string[]> {
  const left: string[] = [];
  for (const entry of await listProjects(from, tag)) {
    if ("problem" in entry) await moveFolder(from, entry.folder, into, tag);
    else if (!(await moveProject(from, entry, into, locks, tag))) left.push(entry.project.name);
  }
  await moveSettings(from, into);
  return left;
}

/**
 * Why a free account may not import a project: it has `needed` documents the account has not
 * added before and the account has `left`, or the server that counts documents did not answer.
 */
type ImportRefusal = { readonly needed: number; readonly left: number } | "count-unreachable";

/** Whether a project of these documents may be imported: undefined when it may. */
export type Allowed = (ids: readonly DocumentId[]) => Promise<ImportRefusal | undefined>;

/**
 * Copies in the project folder `from`, as picked to import, once `allowed` allows its documents;
 * or says why it can't: "projects" when it is a folder of projects rather than one, "missing"
 * when it holds none, its project file's problem, or why `allowed` refused it. Nothing is copied
 * before `allowed` answers.
 */
export async function importProject(from: Store, into: Store, tag: ReaderTag, allowed: Allowed): Promise<StoredFileProblem | "projects" | "missing" | ImportRefusal | undefined> {
  const found = await readProject(from, "", tag);
  if (found === undefined) return (await listProjects(from, tag)).length > 0 ? "projects" : "missing";
  if ("problem" in found) return found.problem;
  const claimed = everyDocument(found.project).map(({ id }) => id);
  const refusal = await allowed(claimed);
  if (refusal !== undefined) return refusal;
  await copyProjectInto(from, "", into, tag, undefined, new Set(claimed));
  return undefined;
}

/** The path of a document's original in the project's folder. */
export const originalPath = (folder: string, document: Pick<ProjectDocument, "file">) => `${folder}/${document.file}`;

/**
 * A document's original, or undefined when it is gone from the project's folder, or the file there
 * is not the one recorded: its SHA-256 differs, so it counts as missing
 * (docs/designs/phased-workbench.md, section 10). An update, the reading queue and a duplicate all
 * read the original through this.
 */
export async function findOriginal(store: Store, folder: string, document: Pick<ProjectDocument, "file" | "sha256">): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const bytes = await store.read(originalPath(folder, document));
  return bytes !== undefined && (await sha256(bytes)) === document.sha256 ? bytes : undefined;
}

async function readOriginal(store: Store, folder: string, document: ProjectDocument): Promise<Uint8Array<ArrayBuffer>> {
  const file = await findOriginal(store, folder, document);
  if (file === undefined) throw new Error("The original is missing");
  return file;
}

export async function loadSettings(store: Store): Promise<Settings | StoredFileProblem> {
  const file = await store.read(SETTINGS_FILE);
  return file === undefined ? defaultSettings : parseSettings(decoder.decode(file));
}

export const saveSettings = (store: Store, settings: Settings): Promise<void> => store.write(SETTINGS_FILE, settingsJson(settings));

