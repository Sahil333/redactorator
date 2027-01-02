import type { StandIn, StandInTable } from "../../../model/standIns";
import type { StretchValue } from "../../../model/stretches";
import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import { without } from "./maps";

/** The stand-ins of each version's kept pseudonymised file, one for each place, by its document and its number. They have gone out. */
export type KeptStandIns = ReadonlyMap<DocumentId, ReadonlyMap<number, readonly StandIn[]>>;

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
  /** Read as the project opens, and added to as a file is made; one whose record can't be read is left out. */
  readonly kept: KeptStandIns;
}

/** `kept` with those of `document`'s versions `versions`, over what it has of them. */
const withKept = (kept: KeptStandIns, document: DocumentId, versions: Iterable<readonly [number, readonly StandIn[]]>): KeptStandIns => new Map([...kept, [document, new Map([...(kept.get(document) ?? []), ...versions])]]);

export const firstStandIns = (table: StandInTable | "unreadable"): StandInsPart => ({ table, revision: 0, found: new Map(), kept: new Map() });

export function standIns(part: StandInsPart, change: SessionChange): StandInsPart {
  switch (change.type) {
    case "standInsGiven": {
      if (part.table === "unreadable") return part;
      const added = change.table.given.length - part.table.given.length;
      return { ...part, table: change.table, revision: part.revision + added, found: new Map([...part.found, ...change.found]) };
    }
    case "standInsLinked":
    case "standInSplit":
      return part.table === "unreadable" ? part : { ...part, table: change.table, revision: part.revision + 1 };
    // The table keeps every record; only what this Session found in the removed document goes, and its versions' files, so a
    // file added again under its id reads none of it (docs/designs/ocr-and-images.md, T40).
    case "documentRemoved": {
      const found = without(part.found, change.document);
      const kept = without(part.kept, change.document);
      return found === part.found && kept === part.kept ? part : { ...part, found, kept };
    }
    case "standInsRead": {
      let { kept } = part;
      for (const [document, versions] of change.kept) kept = withKept(kept, document, versions);
      return { ...part, kept };
    }
    case "versionFileKept":
      return { ...part, kept: withKept(part.kept, change.document, [[change.number, change.standIns]]) };
    default:
      return part;
  }
}
