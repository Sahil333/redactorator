// The stored formats: a project's `project.json`, the text of each of its documents, and the
// app's `settings.json`. All are read from storage the user's browser keeps across app
// versions, so each carries a version and is checked whole when read.
import { cuts } from "../../model/match";
import { countries, industries, runEndings, stages, type Profile } from "../../model/detection";
import { documentFormats, isReaderTag, type PageChar, type PageText, type Picture, type PlacedImage, type ReaderTag, type RemovalKind } from "../../model/document";
import { hundredths, isPageIndex, parseBox, pointBox, type PagePoint, type Quad } from "../../model/geometry";
import { isName, isOffset, isPositiveNumber, isRecord, isText, parseAll } from "../../model/guards";
import type { ImageAnchor } from "../../model/images";
import { edgedRoles, markKey, markSources, removedAs, type Mark, type MarkTarget, type Merge, type MergePart, type Removed, type TextPiece } from "../../model/marks";
import { modelSpec, type KindId } from "../../model/modelSpec";
import type { OneValue, SpelledRow } from "../../model/oneValues";
import { isFingerprint, optionalOcrWords, optionalPictures, optionalSheet, parseAppearance, parsePlacedImage, parseRemovalKind } from "../../model/parse";
import {
  autoRuns,
  defaultSettings,
  everyDocument,
  isDocumentId,
  emptyStart,
  ocrSettings,
  versionFileKinds,
  type DocumentId,
  type Draft,
  type DraftStart,
  type HeldFile,
  type HiddenValue,
  type ModelChoice,
  type Project,
  type ProjectDocument,
  type Run,
  type Settings,
  type TakenFrom,
  type Version,
  type VersionFile,
} from "../../model/project";

const PROJECT_FORMAT = "redactorator-project";
const TEXT_FORMAT = "redactorator-text";
const IMAGES_FORMAT = "redactorator-images";
const SETTINGS_FORMAT = "redactorator-settings";
// Raise a version only with a migration from every earlier one in the parser below.
// Version 1 (phase 2 slice 1) had no review states and no hidden values; version 2 (slice 2) no
// image anchors, so its boxes are anchored when their document is next approved. From Phase 3 a
// text piece may carry its letters; one without them, as every version 3 file before, reads as "".
// A document may carry the removed kinds its approval dialog listed; one without, as before, lists none.
// From Phase 4 a project may carry a profile and a document its rejected values; a file of any
// version without them has no profile and nothing rejected. From Phase 7 a document may be still
// being read (`ocr`); one without the field has joined. From Phase 7 a project may carry the files
// removed from it (`held`), and a hidden value may lack `from`; a file without `held` has none. From
// Phase 7 a document made from an image file carries its `format`, and later one that is plain text
// carries "text", which earlier builds call damaged; one without the field is a PDF.
// From the phased workbench's slice 1 a hidden value carries the documents that hide it
// (`documents`); one without the list, as every earlier build writes it, gets the document of its
// `from` and every document that marks it. `from` is still written, for those builds.
const PROJECT_VERSION = 3;
// Format 4 is its own file, `project-4.json`, which no earlier release reads (docs/designs/phased-workbench.md,
// section 10): a document's draft, visible places and versions, a mark's source, reach and merge, a
// removed file's last version, the reader tag it was last written with, and the `project.json` it
// was taken over from. From slice 6 it may carry the project's own choice for the model (`model`,
// beside `profile`), a draft whose Auto was skipped (`skipped`) and a mark's ends inside a word (`cut`), and from slice 7 on
// a mark the values it is merged with (`merge`), what moved edges made of it (`edged`) and `asks`, and from slice 8 on `plain`, the
// removal that took it (`removed`), and a document its one value merges (`oneValues`), all of which earlier builds drop. It holds no review or download state, and no `from` on a hidden value.
export const PROJECT_4_VERSION = 4;
// Version 1 had no reader tag and no removed kinds; it is read only to migrate marks from it.
// From Phase 7 a file may carry each page's pictures to read and the ranges of our layer's words;
// one without them has none. A text document's page carries how its sheet is laid out (`wraps`,
// `quotes`, `gaps`, `looks`, `size`; docs/designs/text-documents.md, section 4); a PDF's has none of it.
const TEXT_VERSION = 2;
const IMAGES_VERSION = 1;
// From Phase 6 settings carry what Auto runs and the model's kinds the user switched, and from
// Phase 7 whether OCR reads; a file without them has the defaults. From slice 6 of the phased
// workbench they may carry the user's patterns for all projects (`profile`), which earlier builds drop.
const SETTINGS_VERSION = 1;

/** Why a stored file could not be used. Shown to the user. */
export type StoredFileProblem = "damaged" | "newer";

export const oneOf = <T extends string>(options: readonly T[], value: unknown): T | undefined => options.find((option) => option === value);
export const parseStrings = (value: unknown) => parseAll(value, (each) => (isText(each) ? each : undefined));

function parsePiece(value: unknown): TextPiece | undefined {
  if (!isRecord(value) || !isPageIndex(value.page) || !isOffset(value.start) || !isOffset(value.end)) return undefined;
  const boxes = parseAll(value.boxes, parseBox);
  // Only `migratePieces` fills the letters of a piece stored without them.
  const text = value.text === undefined ? "" : value.text;
  return boxes && value.start < value.end && isText(text) ? { page: value.page, start: value.start, end: value.end, boxes, text } : undefined;
}

const isUnit = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

function parseFrame(value: unknown): ImageAnchor["frame"] | undefined {
  const units = parseAll(value, (n) => (isUnit(n) ? n : undefined));
  if (units?.length !== 4) return undefined;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = units;
  return x0 <= x1 && y0 <= y1 ? [x0, y0, x1, y1] : undefined;
}

function parseAnchor(value: unknown): ImageAnchor | undefined {
  if (!isRecord(value) || !isFingerprint(value.fingerprint)) return undefined;
  const { aspect } = value;
  const frame = parseFrame(value.frame);
  return frame && isPositiveNumber(aspect) ? { fingerprint: value.fingerprint, aspect, frame } : undefined;
}

/** An optional image anchor: absent, or one that parses. */
function optionalAnchor(value: unknown): { image?: ImageAnchor } | undefined {
  if (value === undefined) return {};
  const image = parseAnchor(value);
  return image && { image };
}

function parseTarget(value: unknown): MarkTarget | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === "box") {
    const box = parseBox(value.box);
    const anchor = optionalAnchor(value.image);
    return box && anchor && isPageIndex(value.page) ? { kind: "box", page: value.page, box, ...anchor } : undefined;
  }
  const [first, ...rest] = parseAll(value.pieces, parsePiece) ?? [];
  const cut = value.cut === undefined ? undefined : oneOf(cuts, value.cut);
  if (value.cut !== undefined && cut === undefined) return undefined;
  return value.kind === "text" && isText(value.text) && first ? { kind: "text", text: value.text, pieces: [first, ...rest], ...(cut && { cut }) } : undefined;
}

/** What moved edges made of a place, when given; undefined when it is not what it should be. */
function optionalEdged(value: unknown): Pick<Mark, "edged"> | undefined {
  if (value === undefined) return {};
  if (!isRecord(value) || !isOffset(value.by) || (value.own !== undefined && value.own !== true)) return undefined;
  const role = oneOf(edgedRoles, value.role);
  const was = parseStrings(value.was);
  return role && was && { edged: { by: value.by, role, was, ...(value.own === true && { own: true }) } };
}

/** The values a place is merged with, when given; undefined when it is not what it should be. */
function optionalMerge(value: unknown): Pick<Mark, "merge"> | undefined {
  if (value === undefined) return {};
  if (!isRecord(value) || !isName(value.type) || (value.reach !== undefined && value.reach !== "here")) return undefined;
  const parts = parseAll(value.parts, (part): MergePart | undefined => (isRecord(part) && isName(part.key) && isText(part.text) ? { key: part.key, text: part.text } : undefined));
  const merge: Merge | undefined = parts !== undefined && parts.length > 1 ? { parts, type: value.type, ...(value.reach === "here" && { reach: value.reach }) } : undefined;
  return merge && { merge };
}

const isFlag = (value: unknown): value is true | undefined => value === undefined || value === true;

/** The removal a place says took it, when given; undefined when it is not what it should be. */
function optionalRemoved(value: unknown): Pick<Mark, "removed"> | undefined {
  if (value === undefined) return {};
  if (!isRecord(value) || !isOffset(value.by) || !isFlag(value.ticked)) return undefined;
  const as = value.as === undefined ? undefined : oneOf(removedAs, value.as);
  if (value.as !== undefined && as === undefined) return undefined;
  const removed: Removed = { by: value.by, ...(value.ticked && { ticked: value.ticked }), ...(as && { as }) };
  return { removed };
}

/** What each slice from 7 on added to a mark: what moved edges made of it, the values it is merged with, and its removal. */
function optionalParts({ edged, merge, removed }: Record<string, unknown>): Pick<Mark, "edged" | "merge" | "removed"> | undefined {
  const [moved, joined, gone] = [optionalEdged(edged), optionalMerge(merge), optionalRemoved(removed)];
  return moved && joined && gone && { ...moved, ...joined, ...gone };
}

/** A mark's source, reach and merge, what moved edges made of it and whether its value is still asked about, each when given; undefined when one is not what it should be. */
function markExtras({ source, reach, merged, plain, asks, ...value }: Record<string, unknown>): Omit<Mark, "id" | "type" | "target" | "linkId" | "isNew"> | undefined {
  const known = source === undefined ? undefined : oneOf(markSources, source);
  const parts = optionalParts(value);
  if ((source !== undefined && known === undefined) || (reach !== undefined && reach !== "here") || !isFlag(merged) || !isFlag(plain) || !isFlag(asks)) return undefined;
  return parts && { ...(known !== undefined && { source: known }), ...(reach === "here" && { reach }), ...(merged && { merged }), ...(plain && { plain }), ...(asks && { asks }), ...parts };
}

function parseMark(value: unknown, version: number): Mark | undefined {
  if (!isRecord(value) || !isOffset(value.id) || !isText(value.type) || !isText(value.linkId)) return undefined;
  const target = parseTarget(value.target);
  // Version 1 had no spreading, so no mark was new.
  const isNew = version === 1 ? false : value.isNew;
  const extras = markExtras(value);
  return target && extras && typeof isNew === "boolean" ? { id: value.id, type: value.type, target, linkId: value.linkId, isNew, ...extras } : undefined;
}

function parseSpelledRow(value: unknown): SpelledRow | undefined {
  if (!isRecord(value) || (value.reach !== undefined && value.reach !== "here")) return undefined;
  const { key, text, type } = value;
  return isName(key) && isText(text) && isName(type) ? { key, text, type, ...(value.reach === "here" && { reach: value.reach }) } : undefined;
}

function parseOneValue(value: unknown): OneValue | undefined {
  if (!isRecord(value) || !isName(value.main) || !isName(value.type)) return undefined;
  const { main, type, standIn, at } = value;
  if ((standIn !== undefined && !isName(standIn)) || (at !== undefined && !isOffset(at))) return undefined;
  const rows = parseAll(value.rows, parseSpelledRow);
  return rows?.some(({ key }) => key === main) === true ? { main, type, rows, ...(standIn !== undefined && { standIn }), ...(at !== undefined && { at }) } : undefined;
}

/** A document's one value merges; none when the file has none, as every build before slice 8 writes it. */
export const parseOneValues = (value: unknown): readonly OneValue[] | undefined => (value === undefined ? [] : parseAll(value, parseOneValue));

/** `lists` as they are written: with its one value merges only when it has any. */
export function storedValues<T extends { readonly oneValues: readonly OneValue[] }>({ oneValues, ...lists }: T): Omit<T, "oneValues"> & { readonly oneValues?: readonly OneValue[] } {
  return { ...lists, ...(oneValues.length > 0 && { oneValues }) };
}

/** A list of marks as the project's `version` writes them; a mark that can't be read makes it undefined. */
export const parseMarks = (value: unknown, version: number) => parseAll(value, (mark) => parseMark(mark, version));

// How far the user had got with a document in format 3; `download`, beside it, is read and dropped.
const reviewStates = ["not-started", "in-review", "approved"] as const;

/** A document's review fields. Version 1 had none: its marks stay its own, and a marked document is in review. */
function parseReview(value: Record<string, unknown>, version: number, marks: readonly Mark[]) {
  if (version === 1) return { review: marks.length > 0 ? "in-review" : "not-started", shown: [], removedSeen: [] } as const;
  const review = oneOf(reviewStates, value.review);
  const shown = parseStrings(value.shown);
  const removedSeen = parseRemovedSeen(value.removedSeen);
  return review && shown && removedSeen && { review, shown, removedSeen };
}

const parseRemovedSeen = (value: unknown) => (value === undefined ? [] : parseAll(value, parseRemovalKind));

/** The fields every format keeps alike: its id, file, hash, pages, rejected values, reading state and format. */
function documentBase(value: Record<string, unknown>): Pick<ProjectDocument, "id" | "file" | "sha256" | "pages" | "rejected" | "ocr" | "format"> | undefined {
  const { id, file, sha256, pages } = value;
  if (!isDocumentId(id) || !isText(file) || !isText(sha256) || !isOffset(pages) || pages === 0) return undefined;
  const rejected = value.rejected === undefined ? [] : parseStrings(value.rejected);
  if (value.ocr !== undefined && value.ocr !== "pending") return undefined;
  const format = value.format === undefined ? undefined : oneOf(documentFormats, value.format);
  if (value.format !== undefined && format === undefined) return undefined;
  return rejected && { id, file, sha256, pages, rejected, ...(value.ocr === "pending" && { ocr: "pending" as const }), ...(format !== undefined && { format }) };
}

/** A format-3 document, taken over (section 10): one with marks, or in review or approved, is a first draft with the same marks and an empty start. */
function parseDocument(value: unknown, version: number): { readonly document: ProjectDocument; readonly approved: boolean } | undefined {
  if (!isRecord(value)) return undefined;
  const base = documentBase(value);
  const marks = parseMarks(value.marks, version);
  const fields = marks && parseReview(value, version, marks);
  if (!base || !marks || !fields) return undefined;
  const { review, shown, removedSeen } = fields;
  const started = marks.length > 0 || review !== "not-started";
  const document: ProjectDocument = { ...base, marks, visible: [], oneValues: [], shown, removedSeen, ...(started && { draft: { start: emptyStart, runs: [] } }), versions: [] };
  return { document, approved: review === "approved" };
}

export function parseDraftRun(value: unknown): Run | undefined {
  if (!isRecord(value)) return undefined;
  const stage = oneOf(stages, value.stage);
  const ended = oneOf(runEndings, value.ended);
  const notSearched = parseAll(value.notSearched, (page) => (isPageIndex(page) ? page : undefined));
  return stage && ended && notSearched && { stage, ended, notSearched };
}

function parseDraftStart(value: unknown): DraftStart | undefined {
  if (!isRecord(value)) return undefined;
  const marks = parseMarks(value.marks, PROJECT_4_VERSION);
  const visible = parseMarks(value.visible, PROJECT_4_VERSION);
  const shown = parseStrings(value.shown);
  const oneValues = parseOneValues(value.oneValues);
  return marks && visible && shown && oneValues && { marks, visible, shown, oneValues };
}

const isVersionNumber = (value: unknown): value is number => isOffset(value) && value > 0;

/** An optional draft: absent, or one that parses. */
function optionalDraft(value: unknown): { draft?: Draft } | undefined {
  if (value === undefined) return {};
  if (!isRecord(value) || (value.from !== undefined && !isVersionNumber(value.from))) return undefined;
  if (value.skipped !== undefined && value.skipped !== true) return undefined;
  const start = parseDraftStart(value.start);
  const runs = parseAll(value.runs, parseDraftRun);
  return start && runs && { draft: { ...(isVersionNumber(value.from) && { from: value.from }), start, runs, ...(value.skipped === true && { skipped: true as const }) } };
}

function parseVersionFile(value: unknown): VersionFile | undefined {
  if (!isRecord(value)) return undefined;
  const kind = oneOf(versionFileKinds, value.kind);
  const { name, size, sha256 } = value;
  return kind && isName(name) && isOffset(size) && isName(sha256) ? { kind, name, size, sha256 } : undefined;
}

function parseVersion(value: unknown): Version | undefined {
  if (!isRecord(value)) return undefined;
  const { number, folder, approved } = value;
  const files = parseAll(value.files, parseVersionFile);
  return isVersionNumber(number) && isName(folder) && isName(approved) && files ? { number, folder, approved, files } : undefined;
}

function parseDocument4(value: unknown): ProjectDocument | undefined {
  if (!isRecord(value)) return undefined;
  const base = documentBase(value);
  const marks = parseMarks(value.marks, PROJECT_4_VERSION);
  const visible = parseMarks(value.visible, PROJECT_4_VERSION);
  const shown = parseStrings(value.shown);
  const removedSeen = parseRemovedSeen(value.removedSeen);
  const draft = optionalDraft(value.draft);
  const versions = parseAll(value.versions, parseVersion);
  const oneValues = parseOneValues(value.oneValues);
  const { lastVersion } = value;
  if (lastVersion !== undefined && !isVersionNumber(lastVersion)) return undefined;
  return base && marks && visible && oneValues && shown && removedSeen && draft && versions
    ? { ...base, marks, visible, oneValues, shown, removedSeen, ...draft, versions, ...(lastVersion !== undefined && { lastVersion }) }
    : undefined;
}

export function parseProfile(value: unknown): Profile | undefined {
  if (!isRecord(value)) return undefined;
  const chosenCountries = parseAll(value.countries, (each) => oneOf(countries, each));
  const chosenIndustries = parseAll(value.industries, (each) => oneOf(industries, each));
  return chosenCountries && chosenIndustries && { countries: chosenCountries, industries: chosenIndustries };
}

/** An optional profile: absent, or one that parses. */
function optionalProfile(value: unknown): { profile?: Profile } | undefined {
  if (value === undefined) return {};
  const profile = parseProfile(value);
  return profile && { profile };
}

/** An optional choice for the model, a project's own: absent, or one that parses. */
function optionalModelChoice(value: unknown): { model?: ModelChoice } | undefined {
  if (value === undefined) return {};
  if (!isRecord(value)) return undefined;
  const auto = oneOf(autoRuns, value.auto);
  const kinds = parseKinds(value.kinds);
  return auto && kinds && { model: { auto, kinds } };
}

/** A hidden value as stored, and its list of documents, when the file has one. */
type StoredHiddenValue = Omit<HiddenValue, "hiddenBy"> & { readonly listed?: readonly DocumentId[]; readonly from?: DocumentId };

function parseHiddenValue(value: unknown): StoredHiddenValue | undefined {
  if (!isRecord(value)) return undefined;
  const { key, text, type, from, documents } = value;
  const anchor = optionalAnchor(value.image);
  // A value whose document was removed came from no document (Phase 7).
  if (from !== undefined && !isDocumentId(from)) return undefined;
  const listed = documents === undefined ? undefined : parseAll(documents, (id) => (isDocumentId(id) ? id : undefined));
  if (documents !== undefined && listed === undefined) return undefined;
  return anchor && isText(key) && key !== "" && isText(text) && isText(type)
    ? { key, text, type, ...(from !== undefined && { from }), ...(listed !== undefined && { listed }), ...anchor }
    : undefined;
}

/**
 * Each stored value with the documents that hide it: its list, or for one an earlier build wrote
 * without a list, the document of its `from` and every document that marks it.
 */
function withLists(stored: readonly StoredHiddenValue[], documents: readonly ProjectDocument[]): HiddenValue[] {
  return stored.map(({ listed, from, ...value }) => {
    if (listed !== undefined) return { ...value, hiddenBy: [...new Set(listed)] };
    const marking = documents.filter(({ marks }) => marks.some((mark) => markKey(mark) === value.key)).map(({ id }) => id);
    return { ...value, hiddenBy: [...new Set([...(from === undefined ? [] : [from]), ...marking])] };
  });
}

function parseHeldFile(value: unknown): HeldFile | undefined {
  if (!isRecord(value) || !isText(value.sha256) || !isDocumentId(value.id)) return undefined;
  const { lastVersion } = value;
  if (lastVersion !== undefined && !isVersionNumber(lastVersion)) return undefined;
  return { sha256: value.sha256, id: value.id, ...(lastVersion !== undefined && { lastVersion }) };
}

/** An optional list of removed files: absent, or a list that is not empty and parses. */
function optionalHeld(value: unknown): { held?: readonly HeldFile[] } | undefined {
  if (value === undefined) return {};
  const held = parseAll(value, parseHeldFile);
  return held !== undefined && held.length > 0 ? { held } : undefined;
}

/** The record inside a stored file of `format`, and its version, once that is one this app reads. */
export function versioned(text: string, format: string, newest: number): { data: Record<string, unknown>; version: number } | StoredFileProblem {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return "damaged";
  }
  if (!isRecord(data) || data.format !== format || !isOffset(data.version)) return "damaged";
  if (data.version > newest) return "newer";
  return data.version >= 1 ? { data, version: data.version } : "damaged";
}

/** A `project.json` of format 3 taken over in memory, and whether a document of it was approved: each such one has to be approved once more. */
export interface Project3 {
  readonly project: Project;
  readonly approved: boolean;
}

/** An earlier build's `project.json`, read whole and taken over to format 4's shape in memory (docs/designs/phased-workbench.md, section 10). */
export function parseProject(text: string): Project3 | StoredFileProblem {
  const stored = versioned(text, PROJECT_FORMAT, PROJECT_VERSION);
  if (typeof stored === "string") return stored;
  const { data, version } = stored;
  const read = parseAll(data.documents, (document) => parseDocument(document, version));
  const hidden = version === 1 ? [] : parseAll(data.hidden, parseHiddenValue);
  const profile = optionalProfile(data.profile);
  const held = optionalHeld(data.held);
  const { id, name, created, archived } = data;
  if (!read || !hidden || !profile || !held || !isText(id) || !isText(name) || !isText(created) || typeof archived !== "boolean") return "damaged";
  const documents = read.map(({ document }) => document);
  return { project: { id, name, created, archived, documents, hidden: withLists(hidden, documents), ...profile, ...held }, approved: read.some(({ approved }) => approved) };
}

function parseTakenFrom(value: unknown): { takenFrom?: TakenFrom } | undefined {
  if (value === undefined) return {};
  return isRecord(value) && isName(value.path) && isName(value.sha256) ? { takenFrom: { path: value.path, sha256: value.sha256 } } : undefined;
}

function parseHiddenValue4(value: unknown): HiddenValue | undefined {
  if (!isRecord(value)) return undefined;
  const { key, text, type, documents } = value;
  const anchor = optionalAnchor(value.image);
  const hiddenBy = parseAll(documents, (id) => (isDocumentId(id) ? id : undefined));
  return anchor && hiddenBy && isName(key) && isText(text) && isText(type) ? { key, text, type, hiddenBy: [...new Set(hiddenBy)], ...anchor } : undefined;
}

/** A format-4 record and the reader tag it was last written with (docs/designs/phased-workbench.md, section 10). */
export interface Project4 {
  readonly project: Project;
  readonly reader: ReaderTag;
}

/** `project-4.json`, read whole; a field it does not know is dropped, and one it knows and can't read makes it damaged. */
export function parseProject4(text: string): Project4 | StoredFileProblem {
  const stored = versioned(text, PROJECT_FORMAT, PROJECT_4_VERSION);
  if (typeof stored === "string") return stored;
  const { data, version } = stored;
  if (version !== PROJECT_4_VERSION || !isReaderTag(data.reader)) return "damaged";
  const documents = parseAll(data.documents, parseDocument4);
  const hidden = parseAll(data.hidden, parseHiddenValue4);
  const profile = optionalProfile(data.profile);
  const held = optionalHeld(data.held);
  const takenFrom = parseTakenFrom(data.takenFrom);
  const model = optionalModelChoice(data.model);
  const { id, name, created, archived } = data;
  if (!documents || !hidden || !profile || !model || !held || !takenFrom || !isText(id) || !isText(name) || !isText(created) || typeof archived !== "boolean") return "damaged";
  const project: Project = { id, name, created, archived, documents, hidden, ...profile, ...model, ...held, ...takenFrom };
  return { project, reader: data.reader };
}

function storedDocument4({ id, file, sha256, pages, marks, visible, oneValues, shown, removedSeen, rejected, ocr, format, draft, versions, lastVersion }: ProjectDocument) {
  const values = storedValues({ oneValues });
  return { id, file, sha256, pages, marks, visible, ...values, shown, removedSeen, rejected, ...(ocr && { ocr }), ...(format && { format }), ...(draft && { draft: { ...draft, start: storedValues(draft.start) } }), versions, ...(lastVersion !== undefined && { lastVersion }) };
}

/** `project-4.json`, last written by the build of reader tag `reader`. */
export function project4Json(project: Project, reader: ReaderTag): string {
  const { id, name, created, archived, profile, model, held, takenFrom } = project;
  return JSON.stringify({
    format: PROJECT_FORMAT,
    version: PROJECT_4_VERSION,
    reader,
    id,
    name,
    created,
    archived,
    documents: everyDocument(project).map(storedDocument4),
    hidden: project.hidden.map(({ key, text, type, hiddenBy, image }) => ({ key, text, type, documents: hiddenBy, ...(image && { image }) })),
    ...(profile && { profile }),
    ...(model && { model }),
    ...(held && { held }),
    ...(takenFrom && { takenFrom }),
  });
}

// A page's text as stored: its characters, four numbers for the box of each that has one,
// the ranges of our layer's words with their quads and letter edges, and how a text's sheet is laid out. Boxes and quads are kept to a
// hundredth of a point; they only draw marks, and apply reads the original. Edges are kept as read.
interface StoredPage extends Pick<PageText, "wraps" | "quotes" | "gaps" | "looks" | "size"> {
  readonly chars: readonly string[];
  readonly boxes: readonly number[];
  readonly ocrWords?: readonly { readonly start: number; readonly end: number; readonly quad: Quad; readonly edges?: readonly number[] }[];
}

/**
 * A document's reading as one build read it: which build, what preparation removed, each page's
 * text, and each page's pictures to read.
 */
export interface StoredTexts {
  readonly pages: PageText[];
  /** Absent from version 1, written before reader tags. */
  readonly readerTag?: ReaderTag;
  readonly removed?: readonly RemovalKind[];
  readonly pictures?: readonly (readonly Picture[])[];
}

const storedPoint = ([x, y]: PagePoint): PagePoint => [hundredths(x), hundredths(y)];
const storedQuad = ([a, b, c, d]: Quad): Quad => [storedPoint(a), storedPoint(b), storedPoint(c), storedPoint(d)];

function storedPage({ chars, ocrWords, ...sheet }: PageText): StoredPage {
  return {
    ...sheet,
    chars: chars.map((char) => char.c),
    boxes: chars.flatMap(({ box }) => (box === undefined ? [] : [box.x0, box.y0, box.x1, box.y1].map(hundredths))),
    ...(ocrWords !== undefined && { ocrWords: ocrWords.map(({ start, end, quad, edges }) => ({ start, end, quad: storedQuad(quad), ...(edges && { edges }) })) }),
  };
}

export const textsJson = (texts: readonly PageText[], readerTag: ReaderTag, removed: readonly RemovalKind[], pictures?: readonly (readonly Picture[])[]): string =>
  JSON.stringify({ format: TEXT_FORMAT, version: TEXT_VERSION, readerTag, removed, pages: texts.map(storedPage), ...(pictures !== undefined && { pictures }) });

function parseStoredPage(value: unknown): PageText | undefined {
  if (!isRecord(value)) return undefined;
  const chars = parseStrings(value.chars);
  const boxes = parseAll(value.boxes, (n) => (typeof n === "number" ? n : undefined));
  const words = chars && optionalOcrWords(value.ocrWords, chars.length);
  const sheet = chars && optionalSheet(value, chars.length);
  if (chars === undefined || boxes === undefined || words === undefined || sheet === undefined) return undefined;
  const parsed: PageChar[] = [];
  let at = 0;
  for (const c of chars) {
    if (c === "\n") {
      parsed.push({ c, box: undefined });
      continue;
    }
    const box = parseBox(pointBox(boxes[at] ?? NaN, boxes[at + 1] ?? NaN, boxes[at + 2] ?? NaN, boxes[at + 3] ?? NaN));
    if (box === undefined) return undefined;
    parsed.push({ c, box });
    at += 4;
  }
  return at === boxes.length ? { chars: parsed, ...words, ...sheet } : undefined;
}

export function parseTexts(text: string, pages: number): StoredTexts | StoredFileProblem {
  const stored = versioned(text, TEXT_FORMAT, TEXT_VERSION);
  if (typeof stored === "string") return stored;
  const { data, version } = stored;
  const texts = parseAll(data.pages, parseStoredPage);
  if (!texts || texts.length !== pages) return "damaged";
  if (version === 1) return { pages: texts };
  const removed = parseAll(data.removed, parseRemovalKind);
  const pictures = optionalPictures(data.pictures, pages);
  return isReaderTag(data.readerTag) && removed && pictures ? { pages: texts, readerTag: data.readerTag, removed, ...pictures } : "damaged";
}

export const imagesJson = (images: readonly PlacedImage[]): string => JSON.stringify({ format: IMAGES_FORMAT, version: IMAGES_VERSION, images });

export function parseImages(text: string, pages: number): PlacedImage[] | StoredFileProblem {
  const stored = versioned(text, IMAGES_FORMAT, IMAGES_VERSION);
  if (typeof stored === "string") return stored;
  const images = parseAll(stored.data.images, parsePlacedImage);
  return images && images.every((image) => image.page < pages) ? images : "damaged";
}

const kindIds: readonly KindId[] = modelSpec.kinds.map(({ id }) => id);

/** The kinds the user switched, each on or off. An entry that names no kind of the spec is dropped, as from a model since changed. */
function parseKinds(value: unknown): Settings["kinds"] | undefined {
  if (value === undefined) return defaultSettings.kinds;
  if (!isRecord(value) || Array.isArray(value)) return undefined;
  const kinds: Partial<Record<KindId, boolean>> = {};
  for (const [id, on] of Object.entries(value)) {
    const kind = oneOf(kindIds, id);
    if (kind === undefined) continue;
    if (typeof on !== "boolean") return undefined;
    kinds[kind] = on;
  }
  return kinds;
}

export function parseSettings(text: string): Settings | StoredFileProblem {
  const stored = versioned(text, SETTINGS_FORMAT, SETTINGS_VERSION);
  if (typeof stored === "string") return stored;
  const { data } = stored;
  const appearance = parseAppearance(data.appearance);
  const customTypes = parseAll(data.customTypes, (value) => (isText(value) && value.trim() !== "" ? value : undefined));
  const auto = data.auto === undefined ? defaultSettings.auto : oneOf(autoRuns, data.auto);
  const kinds = parseKinds(data.kinds);
  const profile = optionalProfile(data.profile);
  const ocr = data.ocr === undefined ? defaultSettings.ocr : oneOf(ocrSettings, data.ocr);
  return appearance && customTypes && auto && kinds && profile && ocr ? { appearance, customTypes, auto, kinds, ...profile, ocr } : "damaged";
}

export const settingsJson = (settings: Settings): string =>
  JSON.stringify({ format: SETTINGS_FORMAT, version: SETTINGS_VERSION, ...settings });
