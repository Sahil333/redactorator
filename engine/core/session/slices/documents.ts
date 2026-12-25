import type { DocumentStatus } from "../../../api/state";
import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import { without } from "./maps";

export type DocumentsPart = ReadonlyMap<DocumentId, DocumentStatus>;

export const firstDocuments: DocumentsPart = new Map();

/**
 * Per document, once its prepared files are read or made again, until it is removed: what
 * preparing removed, its lost marks and those of what its draft began with, and whether preparing it failed.
 */
export function documents(part: DocumentsPart, change: SessionChange): DocumentsPart {
  switch (change.type) {
    case "documentPrepared":
      return new Map(part).set(change.document, { removed: change.removed, lost: change.lost, ...(change.startLost !== undefined && change.startLost.length > 0 && { startLost: change.startLost }) });
    case "preparationFailed":
      return new Map(part).set(change.document, { removed: part.get(change.document)?.removed ?? [], lost: part.get(change.document)?.lost ?? [], failed: change.code });
    case "documentRemoved":
      return without(part, change.document);
    case "draftStarted":
    case "draftDiscarded": {
      // Discard lists as lost the marks the draft began with that could not be placed; a draft
      // begun since the document was placed began with its marks as they were, lost ones included.
      const status = part.get(change.document);
      if (status === undefined) return part;
      const { startLost, ...rest } = status;
      return new Map(part).set(change.document, change.type === "draftDiscarded" ? { ...rest, lost: startLost ?? status.lost } : rest);
    }
    default:
      return part;
  }
}
