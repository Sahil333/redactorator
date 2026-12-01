// A project's table of stand-ins, `<folder>/.redactorator/stand-ins.json`. It sits beside the
// reader folders, not in one: a stand-in rests on a value's text and type, not on how a build
// reads a PDF, so every build reads the one file (docs/designs/pseudonyms-and-restore.md,
// Technical Plan, section 3).
import { emptyTable, type StandInTable } from "../../model/standIns";
import type { Store } from "../../storage/store";
import { parseStandIns } from "../formats/standIns";
import { recordsIn } from "./projects";

// Bytes that are not UTF-8 would read as other text, so they make the file unreadable.
const decoder = new TextDecoder("utf-8", { fatal: true });

export const standInsFile = (folder: string) => `${recordsIn(folder, "root")}/stand-ins.json`;

/**
 * The project's table: empty when it has no file; "unreadable" when the file is refused or can't
 * be read. An unreadable table is never taken for an empty one, which would give its stand-ins
 * to other values.
 */
export async function readStandIns(store: Store, folder: string): Promise<StandInTable | "unreadable"> {
  try {
    const file = await store.read(standInsFile(folder));
    if (file === undefined) return emptyTable;
    const table = parseStandIns(decoder.decode(file));
    return typeof table === "string" ? "unreadable" : table;
  } catch {
    return "unreadable";
  }
}
