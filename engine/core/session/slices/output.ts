import type { DocumentHandle } from "../../../api/state";
import type { Mode, WrittenStandIn } from "../../../model/document";
import type { DocumentId } from "../../../model/project";
import type { OutputTag, SessionChange } from "../changes";

/** A cleaned file that passed the check, and what it was written from. */
export interface OutputPart {
  readonly tag: OutputTag;
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** What the state shows of it while it is the open document's valid output. */
  readonly shown: DocumentHandle;
  /** The stand-ins it holds. */
  readonly written: readonly WrittenStandIn[];
  /** For a document made from an image file, the cleaned file in its format, which is downloaded; `bytes` is the PDF it was drawn from, which is shown. */
  readonly image?: Uint8Array<ArrayBuffer>;
}

const partOf = ({ tag, bytes, shown, written, image }: Extract<SessionChange, { readonly type: "applied" | "keptShown" }>): OutputPart => ({
  tag,
  bytes,
  shown,
  written,
  ...(image !== undefined && { image }),
});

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
      return part.has(change.document) ? keptWith(part, change.document, undefined) : part;
    case "updateStarted":
      return part.size === 0 ? part : new Map();
    default:
      return part;
  }
}
