import type { StandInTable } from "../../../model/standIns";
import type { StretchValue } from "../../../model/stretches";
import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import { without } from "./maps";

export interface StandInsPart {
  /** The project's table of stand-ins; "unreadable" when its file can't be used, and then nothing gives a stand-in. */
  readonly table: StandInTable | "unreadable";
  /** Goes up by one with each new record, each link and each split. Not stored. */
  readonly revision: number;
  /**
   * The values of each document's stretches as found the last time stand-ins were given to it. The
   * Stand-ins tab reads a value made of partly overlapping marks from here, since it reads no page.
   */
  readonly found: ReadonlyMap<DocumentId, readonly StretchValue[]>;
}

export const firstStandIns = (table: StandInTable | "unreadable"): StandInsPart => ({ table, revision: 0, found: new Map() });

export function standIns(part: StandInsPart, change: SessionChange): StandInsPart {
  switch (change.type) {
    case "standInsGiven": {
      if (part.table === "unreadable") return part;
      const added = change.table.given.length - part.table.given.length;
      return { table: change.table, revision: part.revision + added, found: new Map([...part.found, ...change.found]) };
    }
    case "standInsLinked":
    case "standInSplit":
      return part.table === "unreadable" ? part : { ...part, table: change.table, revision: part.revision + 1 };
    // The table keeps every record; only what this Session found in the removed document goes, so a
    // file added again under its id reads none of it (docs/designs/ocr-and-images.md, T40).
    case "documentRemoved": {
      const found = without(part.found, change.document);
      return found === part.found ? part : { ...part, found };
    }
    default:
      return part;
  }
}
