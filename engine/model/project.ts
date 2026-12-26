import type { Brand } from "./brand";
import type { Profile, RunRecord, Stage } from "./detection";
import type { PageIndex } from "./geometry";
import type { Appearance, ImageFormat, Mode, RemovalKind } from "./document";
import type { ImageAnchor } from "./images";
import type { Mark } from "./marks";
import type { Merge } from "./merges";
import type { MarkType } from "./markTypes";
import type { KindId } from "./modelSpec";

/** The hidden folder that holds the app's records: in each project's folder, and at the store's root for the settings. */
export const RECORDS_FOLDER = ".localguard";

/** Names one document in a project. */
export type DocumentId = Brand<string, "DocumentId">;

export const isDocumentId = (value: unknown): value is DocumentId => typeof value === "string" && value !== "";

export const newDocumentId = (): DocumentId => {
  const id = crypto.randomUUID();
  if (!isDocumentId(id)) throw new Error("No id");
  return id;
};

/**
 * Where a document is (docs/designs/phased-workbench.md, section 2), worked out from its record so
 * it can't disagree with it: in review while it has a draft; approved with a version and no draft;
 * else in the Auto phase.
 */
export type Phase = "auto" | "review" | "approved";

export const phaseOf = ({ draft, versions }: Pick<ProjectDocument, "draft" | "versions">): Phase => (draft !== undefined ? "review" : versions.length > 0 ? "approved" : "auto");

/**
 * The phase the band and the document list show (owner, 25 December 2026): a first draft that holds
 * only values taken from other documents at the gate, with no run, no Skip and no mark by hand, is
 * still at Auto, so running Auto stays the next step.
 */
export function shownPhaseOf(document: Pick<ProjectDocument, "draft" | "versions" | "marks">): Phase {
  const { draft, marks } = document;
  const onlyAnswers = draft !== undefined && draft.from === undefined && draft.skipped !== true && draft.runs.length === 0 && marks.every(({ source }) => source === "project");
  return onlyAnswers ? "auto" : phaseOf(document);
}

/** What a first draft begins with: nothing, since no version came before it. */
export const emptyStart: DraftStart = { marks: [], visible: [], shown: [], merges: [] };

/**
 * `document` with a draft: a first draft, with an empty start, when it has no version; otherwise a
 * draft of the next version, which begins with what the last one had. A document in review keeps its own.
 */
export function withDraft(document: ProjectDocument): ProjectDocument {
  if (document.draft !== undefined) return document;
  const last = document.versions.at(-1);
  const draft: Draft = last === undefined ? { start: emptyStart, runs: [] } : { from: last.number, start: { marks: document.marks, visible: document.visible, shown: document.shown, merges: document.merges }, runs: [] };
  return { ...document, draft };
}

/** `document` past its Auto phase with no run: Skip was pressed, or a first mark made by hand, which stays so once that mark is undone. */
export function withSkipped(document: ProjectDocument): ProjectDocument {
  if (shownPhaseOf(document) !== "auto") return document;
  const drafted = withDraft(document);
  return drafted.draft === undefined ? drafted : { ...drafted, draft: { ...drafted.draft, skipped: true } };
}

/** `document` back at what its draft began with: its marks, visible places and kept-visible keys, with no draft. */
export function withoutDraft(document: ProjectDocument): ProjectDocument {
  const { draft, ...rest } = document;
  return draft === undefined ? document : { ...rest, ...draft.start };
}

/** What one run of Auto did in a draft, for the report: its stage, how it ended, and the pages it did not search. */
export interface Run {
  readonly stage: Stage;
  readonly ended: RunRecord["ended"];
  readonly notSearched: readonly PageIndex[];
}

/** What a draft began with: the marks, visible places, kept-visible keys and merges Discard goes back to. */
export type DraftStart = Pick<ProjectDocument, "marks" | "visible" | "shown" | "merges">;

/**
 * What is being reviewed and not yet approved (docs/designs/phased-workbench.md, section 1): the
 * number of the version it began from, absent for a first draft; what it began with; and the runs
 * of Auto in it.
 */
export interface Draft {
  readonly from?: number;
  readonly start: DraftStart;
  readonly runs: readonly Run[];
  /** The document went on to review with no run: by Skip, or by a first mark made by hand. */
  readonly skipped?: true;
}

export const versionFileKinds = ["redacted", "pseudonymised"] as const;

/** The kind of a version's file made in `mode`. */
export const fileKindOf = (mode: Mode): VersionFile["kind"] => (mode === "redact" ? "redacted" : "pseudonymised");

/** One file a version keeps, in its folder: its kind, its name there, its size in bytes and its SHA-256. */
export interface VersionFile {
  readonly kind: (typeof versionFileKinds)[number];
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}

/** What one approval fixed: its number, the folder its files are in, when, and its files. */
export interface Version {
  readonly number: number;
  /** The folder's name under `.localguard/versions/<document id>/`. */
  readonly folder: string;
  /** An ISO time. */
  readonly approved: string;
  readonly files: readonly VersionFile[];
}

/** The `project.json` a format-4 record was taken over from: its path in the project's folder and its SHA-256. */
export interface TakenFrom {
  readonly path: string;
  readonly sha256: string;
}

export interface ProjectDocument {
  readonly id: DocumentId;
  /** The original's file name in the project folder. */
  readonly file: string;
  readonly sha256: string;
  readonly pages: number;
  readonly marks: readonly Mark[];
  /** The places the user left readable, each kept as a mark is. They are never written. */
  readonly visible: readonly Mark[];
  /** The values merged as "only the values", each a row of several (docs/designs/phased-workbench.md, section 5). */
  readonly merges: readonly Merge[];
  /** Present while the document is in review. */
  readonly draft?: Draft;
  /** Its approvals, oldest first. */
  readonly versions: readonly Version[];
  /**
   * The number of the last version it had before it was removed, handed back as its file is added
   * again, so a number is not used twice; gone once it has a version of its own.
   */
  readonly lastVersion?: number;
  /**
   * Keys of hidden values the user keeps visible in this document: answered Keep visible at the
   * gate, with no row here (docs/designs/phased-workbench.md, section 9). Auto does not offer them.
   */
  readonly shown: readonly string[];
  /** What preparing it removed, by kind, as the approval dialog last listed it: a later approval lists only other kinds. */
  readonly removedSeen: readonly RemovalKind[];
  /** Keys of found values the user left unticked while they waited at the gate: Auto mode offers them again here, their rows unticked. */
  readonly rejected: readonly string[];
  /**
   * Set while the document is still being read: it takes no part in the project's work until its
   * reading ends and it joins (docs/designs/ocr-and-images.md, T1 and T2). Absent once joined.
   */
  readonly ocr?: "pending";
  /**
   * The format of an image file the document was made from; absent for a PDF. The image is wrapped
   * as a one-page PDF, and its cleaned file is written in this format (docs/designs/ocr-and-images.md, T38, T39).
   */
  readonly format?: ImageFormat;
}

/**
 * A value, or a part of an image, hidden across the project: set when a document that marks it is
 * approved, and proposed to the project's other documents (docs/designs/phased-workbench.md,
 * sections 1 and 9).
 */
export interface HiddenValue {
  /** A value's normalised form (engine/model/match.ts), which every spelling of it shares, or an image part's key (engine/model/images.ts). */
  readonly key: string;
  /** As it was marked, to show. */
  readonly text: string;
  readonly type: MarkType;
  /**
   * The documents whose latest approval hides it. A removed document's id stays, so the value is
   * still proposed; an empty list, as an earlier build can leave, is proposed to every document.
   */
  readonly hiddenBy: readonly DocumentId[];
  /** For a part of an image: the image and the part. */
  readonly image?: ImageAnchor;
}

/**
 * Values merged into one where they are hidden, each of them a hidden value too: the documents asked
 * about any are asked once, about all (docs/designs/phased-workbench.md, section 5). `hiddenBy` is as
 * a hidden value's.
 */
export interface HiddenMerge {
  readonly values: readonly { readonly key: string; readonly text: string }[];
  readonly type: MarkType;
  readonly hiddenBy: readonly DocumentId[];
}

/** A project's name as typed, without spaces at either end; undefined when nothing is left. Both renames take this rule. */
export function projectName(typed: string): string | undefined {
  const name = typed.trim();
  return name === "" ? undefined : name;
}

/** A file removed from a project: the SHA-256 of its bytes, and the id its document had (docs/designs/ocr-and-images.md, T43). */
export interface HeldFile {
  readonly sha256: string;
  readonly id: DocumentId;
  /** The number of its document's last version, handed back when the file is added again, so a number is not used twice. */
  readonly lastVersion?: number;
}

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly created: string;
  readonly archived: boolean;
  /** Read only through `joined`, `pending` and `everyDocument`, which a unit test holds every other file to (T3). */
  readonly documents: readonly ProjectDocument[];
  readonly hidden: readonly HiddenValue[];
  /** The hidden values that are one value where they are hidden, the merge approved last at the end. */
  readonly merged: readonly HiddenMerge[];
  /** The project's own choice of patterns; absent, the user's for all projects holds (`choicesOf`). */
  readonly profile?: Profile;
  /** The project's own choice for the model, saved with its patterns; absent, the user's holds, as in a project from before that choice. */
  readonly model?: ModelChoice;
  /** The files removed from the project, each of which takes its old id when it is added again; absent when there are none (T43). */
  readonly held?: readonly HeldFile[];
  /** The `project.json` this record was taken over from, while there is one to compare (docs/designs/phased-workbench.md, section 10). */
  readonly takenFrom?: TakenFrom;
}

// The documents list, as each kind of code needs it (docs/designs/ocr-and-images.md, T3). A project
// record never changes once made, so each list is worked out once per record, and the same array
// comes back for the same record.
const joinedOf = new WeakMap<Project, readonly ProjectDocument[]>();
const pendingOf = new WeakMap<Project, readonly ProjectDocument[]>();

function cached(cache: WeakMap<Project, readonly ProjectDocument[]>, project: Project, keep: (document: ProjectDocument) => boolean): readonly ProjectDocument[] {
  const known = cache.get(project);
  if (known !== undefined) return known;
  const documents = project.documents.filter(keep);
  cache.set(project, documents);
  return documents;
}

/** The documents that take part in the project's work: every one but those still being read. */
export const joined = (project: Project): readonly ProjectDocument[] => cached(joinedOf, project, (document) => document.ocr === undefined);

/** The documents still being read, in the order they were added. */
export const pending = (project: Project): readonly ProjectDocument[] => cached(pendingOf, project, (document) => document.ocr === "pending");

/** Every document, joined or still being read, in the order they were added: for code that keeps or lists them all. */
export const everyDocument = (project: Project): readonly ProjectDocument[] => project.documents;

/** `project` with `held` as its list of removed files, the field left out when the list is empty. */
function withHeld(project: Project, held: readonly HeldFile[]): Project {
  const { held: _was, ...rest } = project;
  return held.length === 0 ? rest : { ...rest, held };
}

/**
 * `project` without the document `held.id`, whose file joins the list of removed files. The hidden
 * values keep its id in their lists, so they are still proposed to the other documents
 * (docs/designs/phased-workbench.md, section 1).
 */
export function withoutDocument(project: Project, held: HeldFile): Project {
  const removed = project.documents.find(({ id }) => id === held.id);
  const lastVersion = removed?.versions.at(-1)?.number ?? removed?.lastVersion;
  const documents = project.documents.filter(({ id }) => id !== held.id);
  return withHeld({ ...project, documents }, [...(project.held ?? []), { ...held, ...(lastVersion !== undefined && { lastVersion }) }]);
}

/**
 * `project` with `added` after its documents, each id they take out of the list of removed files
 * (T43) and off every hidden value's list, so a file added again under its old id is asked about
 * the values it hid before.
 */
export function withDocuments(project: Project, added: readonly ProjectDocument[]): Project {
  const ids = new Set(added.map(({ id }) => id));
  const without = <T extends { readonly hiddenBy: readonly DocumentId[] }>(value: T): T => (value.hiddenBy.some((id) => ids.has(id)) ? { ...value, hiddenBy: value.hiddenBy.filter((id) => !ids.has(id)) } : value);
  const hidden = project.hidden.map(without);
  const merged = project.merged.map(without);
  // A file added again takes the number of its last version with its old id (docs/designs/phased-workbench.md, section 8).
  const handed = new Map((project.held ?? []).flatMap(({ id, lastVersion }) => (lastVersion === undefined ? [] : [[id, lastVersion] as const])));
  const joining = added.map((document) => {
    const lastVersion = handed.get(document.id);
    return lastVersion === undefined ? document : { ...document, lastVersion };
  });
  return withHeld({ ...project, documents: [...project.documents, ...joining], hidden, merged }, (project.held ?? []).filter(({ id }) => !ids.has(id)));
}

export const autoRuns = ["patterns", "patterns-and-model"] as const;
/** What a press of Auto runs: the pattern stage alone, or the model stage after it. */
type AutoRuns = (typeof autoRuns)[number];

/** Whether Auto runs the model, and the model's kinds switched on or off; a kind not listed follows the spec. */
export interface ModelChoice {
  readonly auto: AutoRuns;
  readonly kinds: Readonly<Partial<Record<KindId, boolean>>>;
}

/** What Auto looks for: its patterns, and whether the model runs and for which kinds. */
export interface AutoChoices extends ModelChoice {
  readonly profile: Profile;
}

export interface Settings extends ModelChoice {
  readonly appearance: Appearance;
  /** Mark types the user typed in, by name, offered on every later mark. */
  readonly customTypes: readonly string[];
  /** The user's patterns for all projects; absent until they choose, when what we ship holds. */
  readonly profile?: Profile;
  /** Whether scanned pages and pictures are read (docs/designs/ocr-and-images.md, T6). */
  readonly ocr: OcrSetting;
}

export const ocrSettings = ["on", "off"] as const;
export type OcrSetting = (typeof ocrSettings)[number];

export const defaultSettings: Settings = { appearance: { colour: "#000000", label: false }, customTypes: [], auto: "patterns-and-model", kinds: {}, ocr: "on" };

/** The patterns we ship, for a user who has chosen none (owner, 26 December 2026). */
const shippedProfile: Profile = { countries: ["in"], industries: ["finance", "legal"] };

/**
 * What Auto looks for in `project`: for the patterns and for the model alike, the project's own
 * choice, else the user's for all projects, else what we ship (docs/designs/phased-workbench.md,
 * section 2). A run given choices of its own uses those.
 */
export function choicesOf(project: Pick<Project, "profile" | "model"> | undefined, settings: Pick<Settings, "profile" | "auto" | "kinds">): AutoChoices {
  const { auto, kinds } = project?.model ?? settings;
  return { profile: project?.profile ?? settings.profile ?? shippedProfile, auto, kinds };
}

/**
 * Whether a document other than `document` hides the value, or its list is empty, as an earlier
 * build can leave it; false when `document` alone hides it, so it is not proposed there.
 */
export function hiddenElsewhere(value: Pick<HiddenValue, "hiddenBy">, document: DocumentId): boolean {
  return value.hiddenBy.length === 0 || value.hiddenBy.some((id) => id !== document);
}
