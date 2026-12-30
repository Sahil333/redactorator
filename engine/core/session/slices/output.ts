import type { DocumentHandle } from "../../../api/state";
import type { FileWarnings } from "../../../model/check";
import type { Mode, WrittenStandIn } from "../../../model/document";
import type { Mark } from "../../../model/marks";
import type { DocumentId } from "../../../model/project";
import type { OutputTag, SessionChange } from "../changes";
import { without } from "./maps";

/** A cleaned file that was written and given out, and what it was written from. */
export interface OutputPart {
  readonly tag: OutputTag;
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** What the state shows of it while it is the open document's valid output. */
  readonly shown: DocumentHandle;
  /** The marks it was written from, the document's ticked findings among them. */
  readonly marks: readonly Mark[];
  /** The stand-ins it holds. */
  readonly written: readonly WrittenStandIn[];
  /** For a document made from an image file, the cleaned file in its format, which is downloaded; `bytes` is the PDF it was drawn from, which is shown. */
  readonly image?: Uint8Array<ArrayBuffer>;
}

const partOf = ({ tag, bytes, shown, marks, written, image }: Extract<SessionChange, { readonly type: "applied" | "keptShown" }>): OutputPart => ({
  tag,
  bytes,
  shown,
  marks,
  written,
  ...(image !== undefined && { image }),
});

/**
 * The pages of a version's kept file while the PDF worker holds it as its output
 * (docs/designs/phased-workbench.md, section 8): anything else the worker opens or writes, or a
 * change of the document's record, ends it.
 */
export type ShownVersionPart = DocumentHandle | undefined;

export function shownVersion(part: ShownVersionPart, change: SessionChange): ShownVersionPart {
  switch (change.type) {
    case "versionShown":
      return change.shown;
    case "opening":
    case "applyStarted":
    case "applied":
    case "keptShown":
    case "outputDropped":
    case "versionWriting":
    case "updateStarted":
    case "draftStarted":
    case "draftDiscarded":
    case "approved":
      return undefined;
    case "reanchored":
    case "documentRemoved":
      return part?.document === change.document ? undefined : part;
    default:
      return part;
  }
}

/** The last file made for each document, oldest first, so that coming back to a document need not make it again. */
export type KeptPart = ReadonlyMap<DocumentId, OutputPart>;

/** How many documents' files are kept. Each can be as large as its document. */
const KEPT_FILES = 4;

/** The mode files are made in: Redact when a project opens, and never stored. */
export const mode = (part: Mode, change: SessionChange): Mode => (change.type === "modeSet" ? change.mode : part);

/**
 * The latest cleaned file; another document opening, a new apply, or preparing
 * the documents again, which can change the working copy it was written from, drops it, and so
 * does placing its document's marks again, which changes them without raising the edit count, or
 * removing its document.
 */
export function output(part: OutputPart | undefined, change: SessionChange): OutputPart | undefined {
  switch (change.type) {
    case "applied":
    case "keptShown":
      return partOf(change);
    case "opening":
    case "applyStarted":
    case "updateStarted":
    case "outputDropped":
    case "versionWriting":
      return undefined;
    case "reanchored":
    case "documentRemoved":
      return part?.tag.document === change.document ? undefined : part;
    default:
      return part;
  }
}

/** `kept` with `document`'s file last, or left out, and no more than `KEPT_FILES`. */
function keptWith(kept: KeptPart, document: DocumentId, file: OutputPart | undefined): KeptPart {
  const next = new Map(kept);
  next.delete(document);
  if (file !== undefined) next.set(document, file);
  for (const oldest of next.keys()) {
    if (next.size <= KEPT_FILES) break;
    next.delete(oldest);
  }
  return next;
}

/**
 * The files kept for coming back to their documents. Preparing the documents again, or placing a
 * document's marks again (as the project opens, or in an update), can change what a file was made
 * from without its tag showing it, so their files are dropped.
 */
export function kept(part: KeptPart, change: SessionChange): KeptPart {
  switch (change.type) {
    case "applied":
    case "keptShown":
      return keptWith(part, change.tag.document, partOf(change));
    case "reanchored":
    case "documentRemoved":
    case "approved":
    case "draftDiscarded":
      return part.has(change.document) ? keptWith(part, change.document, undefined) : part;
    case "updateStarted":
      return part.size === 0 ? part : new Map();
    default:
      return part;
  }
}

/**
 * For each document, how often its findings changed what a file made from it hides
 * (docs/designs/phased-workbench.md, section 6): a tick, a type, an edge or a merge, or the undo of
 * one, a type that came from another document's approval, and a stage of a run that ended. Not a page read: a long run would have its file made again
 * at each. None yet is 0.
 */
export type ReviewedPart = ReadonlyMap<DocumentId, number>;

export const firstReviewed: ReviewedPart = new Map();

export function reviewed(part: ReviewedPart, change: SessionChange): ReviewedPart {
  switch (change.type) {
    case "findingChanged":
    case "reviewUndo":
    case "reviewRedo":
    case "findingsClosed":
      return new Map(part).set(change.document, (part.get(change.document) ?? 0) + 1);
    case "findingsResolved":
      return change.isRetyped ? new Map(part).set(change.document, (part.get(change.document) ?? 0) + 1) : part;
    case "findingsOpened":
      return change.ended === undefined ? part : new Map(part).set(change.document, (part.get(change.document) ?? 0) + 1);
    case "documentRemoved":
      return without(part, change.document);
    default:
      return part;
  }
}

/** For each document, what the check found in the last file written for it, while it found anything. */
export type WarningsPart = ReadonlyMap<DocumentId, FileWarnings>;

/**
 * The warnings each document's last file brought: a new file replaces them, and they go with the
 * document. A change to the marks leaves them, so they stay until the file is written again
 * (docs/designs/warn-never-refuse.md). A kept file shown again is the same file, and changes nothing.
 */
export function warnings(part: WarningsPart, change: SessionChange): WarningsPart {
  const document = change.type === "applied" ? change.tag.document : change.type === "documentRemoved" ? change.document : undefined;
  if (document === undefined) return part;
  const next = new Map(part);
  next.delete(document);
  // A version's file warns through its download (`versions.file`): this entry is the preview's.
  const found = change.type === "applied" ? { mode: change.tag.mode, report: change.warnings } : undefined;
  if (found !== undefined && (found.report.findings.length > 0 || found.report.more > 0)) next.set(document, { mode: found.mode, ...found.report });
  return next.size === 0 && part.size === 0 ? part : next;
}
