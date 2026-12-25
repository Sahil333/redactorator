import type { Brand } from "./brand";
import type { Profile } from "./detection";
import type { Appearance, ImageFormat, RemovalKind } from "./document";
import type { ImageAnchor } from "./images";
import type { Mark } from "./marks";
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

export const reviewStates = ["not-started", "in-review", "approved"] as const;
/** How far the user has got in checking a document's marks. A mark puts it in review. */
export type ReviewState = (typeof reviewStates)[number];

export const downloadStates = ["none", "downloaded", "changed"] as const;
/**
 * Whether a cleaned file was downloaded, and whether the marks changed since, as earlier builds
 * recorded it. Nothing sets it any more: a project keeps the value it was read with.
 */
export type DownloadState = (typeof downloadStates)[number];

export interface ProjectDocument {
  readonly id: DocumentId;
  /** The original's file name in the project folder. */
  readonly file: string;
  readonly sha256: string;
  readonly pages: number;
  readonly marks: readonly Mark[];
  readonly review: ReviewState;
  readonly download: DownloadState;
  /**
   * Keys of hidden values the user keeps visible in this document: answered Keep visible at the
   * gate, or whose marks were removed here (docs/designs/phased-workbench.md, section 9).
   */
  readonly shown: readonly string[];
  /** What preparing it removed, by kind, as the approval dialog last listed it: a later approval lists only other kinds. */
  readonly removedSeen: readonly RemovalKind[];
  /** Keys of values the user left unticked at an Accept: Auto mode offers them again here, their rows unticked. */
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

/** A project's name as typed, without spaces at either end; undefined when nothing is left. Both renames take this rule. */
export function projectName(typed: string): string | undefined {
  const name = typed.trim();
  return name === "" ? undefined : name;
}

/** A file removed from a project: the SHA-256 of its bytes, and the id its document had (docs/designs/ocr-and-images.md, T43). */
export interface HeldFile {
  readonly sha256: string;
  readonly id: DocumentId;
}

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly created: string;
  readonly archived: boolean;
  /** Read only through `joined`, `pending` and `everyDocument`, which a unit test holds every other file to (T3). */
  readonly documents: readonly ProjectDocument[];
  readonly hidden: readonly HiddenValue[];
  /** What Auto mode looks for; absent until the user chooses. */
  readonly profile?: Profile;
  /** The files removed from the project, each of which takes its old id when it is added again; absent when there are none (T43). */
  readonly held?: readonly HeldFile[];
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
  const documents = project.documents.filter(({ id }) => id !== held.id);
  return withHeld({ ...project, documents }, [...(project.held ?? []), held]);
}

/**
 * `project` with `added` after its documents, each id they take out of the list of removed files
 * (T43) and off every hidden value's list, so a file added again under its old id is asked about
 * the values it hid before.
 */
export function withDocuments(project: Project, added: readonly ProjectDocument[]): Project {
  const ids = new Set(added.map(({ id }) => id));
  const hidden = project.hidden.map((value) => (value.hiddenBy.some((id) => ids.has(id)) ? { ...value, hiddenBy: value.hiddenBy.filter((id) => !ids.has(id)) } : value));
  return withHeld({ ...project, documents: [...project.documents, ...added], hidden }, (project.held ?? []).filter(({ id }) => !ids.has(id)));
}

export const autoRuns = ["patterns", "patterns-and-model"] as const;
/** What a press of Auto runs: the pattern stage alone, or the model stage after it. */
type AutoRuns = (typeof autoRuns)[number];

export interface Settings {
  readonly appearance: Appearance;
  /** Mark types the user typed in, by name, offered on every later mark. */
  readonly customTypes: readonly string[];
  readonly auto: AutoRuns;
  /** The model's kinds the user switched, on or off; a kind not listed follows the spec. */
  readonly kinds: Readonly<Partial<Record<KindId, boolean>>>;
  /** Whether scanned pages and pictures are read (docs/designs/ocr-and-images.md, T6). */
  readonly ocr: OcrSetting;
}

export const ocrSettings = ["on", "off"] as const;
export type OcrSetting = (typeof ocrSettings)[number];

export const defaultSettings: Settings = { appearance: { colour: "#000000", label: false }, customTypes: [], auto: "patterns-and-model", kinds: {}, ocr: "on" };
