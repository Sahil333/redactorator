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
  readonly documents: readonly ProjectDocument[];
  readonly hidden: readonly HiddenValue[];
  /** What Auto mode looks for; absent until the user chooses. */
  readonly profile?: Profile;
}

export const autoRuns = ["patterns", "patterns-and-model"] as const;
/** What a press of Auto runs: the pattern stage alone, or the model stage after it. */
export type AutoRuns = (typeof autoRuns)[number];

export interface Settings {
  readonly appearance: Appearance;
  /** Mark types the user typed in, by name, offered on every later mark. */
  readonly customTypes: readonly string[];
  readonly auto: AutoRuns;
  /** The model's kinds the user switched, on or off; a kind not listed follows the spec. */
  readonly kinds: Readonly<Partial<Record<KindId, boolean>>>;
}

export const defaultSettings: Settings = { appearance: { colour: "#000000", label: false }, customTypes: [], auto: "patterns-and-model", kinds: {} };
