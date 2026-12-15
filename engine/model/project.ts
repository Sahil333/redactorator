import type { Brand } from "./brand";
import type { Profile } from "./detection";
import type { Appearance, RemovalKind } from "./document";
import type { ImageAnchor } from "./images";
import type { Mark } from "./marks";
import type { MarkType } from "./markTypes";
import type { KindId } from "./modelSpec";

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
  /** Keys of hidden values the user chose not to hide in this document ("Don't hide here"). */
  readonly shown: readonly string[];
  /** What preparing it removed, by kind, as the approval dialog last listed it: a later approval lists only other kinds. */
  readonly removedSeen: readonly RemovalKind[];
  /** Keys of values the user unticked in a confirmed findings review: Auto mode does not offer them again here. */
  readonly rejected: readonly string[];
  /**
   * Set while the document is still being read: it takes no part in the project's work until its
   * reading ends and it joins (docs/designs/ocr-and-images.md, T1 and T2). Absent once joined.
   */
  readonly ocr?: "pending";
}

/**
 * A value, or a part of an image, hidden in every document of the project; set when a document
 * that marks it is approved.
 */
export interface HiddenValue {
  /** A value's normalised form (engine/model/match.ts), which every spelling of it shares, or an image part's key (engine/model/images.ts). */
  readonly key: string;
  /** As it was marked, to show. */
  readonly text: string;
  readonly type: MarkType;
  /** The document whose approval set it. */
  readonly from: DocumentId;
  /** For a part of an image: the image and the part. */
  readonly image?: ImageAnchor;
}

/** A project's name as typed, without spaces at either end; undefined when nothing is left. Both renames take this rule. */
export function projectName(typed: string): string | undefined {
  const name = typed.trim();
  return name === "" ? undefined : name;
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
