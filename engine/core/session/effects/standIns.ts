// Giving stand-ins when a pseudonymised file is made, the save rule that keeps a stand-in from
// being given twice, and linking and splitting off (docs/designs/pseudonyms-and-restore.md,
// Technical Plan, section 3, and D13).
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { PageText } from "../../../model/document";
import { isPageIndex, type PageIndex } from "../../../model/geometry";
import type { DocumentId, ProjectDocument } from "../../../model/project";
import { give, link, split, type LinkRefusal, type StandInTable } from "../../../model/standIns";
import type { Mark } from "../../../model/marks";
import { sharedValues } from "../../../model/acrossFiles";
import type { OneValue } from "../../../model/oneValues";
import { needsPageText, stretchValues, type StretchValue } from "../../../model/stretches";
import { standInsJson } from "../../formats/standIns";
import { standInsFile } from "../../stored/standIns";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import type { StandInsPart } from "../slices/standIns";
import { storedTexts, type ReadingSource } from "./readings";

/** What giving stand-ins needs: the project's store and folder, the table as it is now, the saver, and the dispatcher. */
export interface Giving {
  readonly source: Pick<ReadingSource, "store" | "folder">;
  /** The table and its revision as they are now; undefined once the Session is closed. */
  latest(): StandInsPart | undefined;
  /** Queues a file to be written (the saver's `file`). */
  file(path: string, content: string | undefined): void;
  /** Resolves once every queued save has finished: true if they all landed. */
  flush(): Promise<boolean>;
  dispatch(change: SessionChange): void;
}

/** A document's stored page texts, by page, or why they cannot be read now. */
export async function textsOf(source: Giving["source"], document: ProjectDocument): Promise<Result<ReadonlyMap<PageIndex, PageText>>> {
  const texts = await storedTexts(source, document);
  return texts.ok ? { ok: true, value: new Map(texts.value.flatMap((text, page) => (isPageIndex(page) ? [[page, text] as const] : []))) } : texts;
}

/**
 * The values of the stretches `marks` make in a ready document, in the order stand-ins are given
 * in, or undefined when the document is not ready: its marks are not yet placed, preparing it
 * failed, or it has two marks that partly overlap and its stored page text cannot be read.
 */
async function valuesOf(view: SessionView, source: Giving["source"], document: ProjectDocument, marks: readonly Mark[], merges: readonly OneValue[]): Promise<readonly StretchValue[] | undefined> {
  const status = view.parts.documents.get(document.id);
  if (status === undefined || status.failed !== undefined) return undefined;
  const texts = needsPageText(marks) ? await textsOf(source, document) : { ok: true as const, value: new Map<PageIndex, PageText>() };
  if (!texts.ok) return undefined;
  const values = stretchValues(marks, merges, texts.value);
  return typeof values === "string" ? undefined : values;
}

/** What a pseudonymised file is written by: the table of stand-ins, and the one value merges that say which a value has. */
export interface StandInsGiven {
  readonly table: StandInTable;
  readonly merges: readonly OneValue[];
}

/**
 * Steps 2 to 5 of "When a stand-in is given", for the values `marks` make in `document`: each gets a
 * record if it has none, in the order of its pages, then its stretches. Only that document's values
 * are given, not the project's (docs/designs/phased-workbench.md, slice 2). The records are added to
 * the table as it is once the values are found, so a link or a split made meanwhile is kept. The
 * table, if it gained one, is queued for saving; then every queued save must land, also when nothing
 * was added, since an earlier save may have failed. The table, its revision and the merges the values were worked out by, or `save-failed`.
 */
export async function giveStandIns(view: SessionView, giving: Giving, document: ProjectDocument, marks: readonly Mark[]): Promise<Result<StandInsGiven & { readonly revision: number }>> {
  const found = new Map<DocumentId, readonly StretchValue[]>();
  const merges = sharedValues(view.parts.record.present.project, document);
  const values = await valuesOf(view, giving.source, document, marks, merges);
  if (values !== undefined) found.set(document.id, values);
  const now = giving.latest();
  if (now === undefined) return { ok: false, error: { code: "session-closed" } };
  const { table, revision } = now;
  if (table === "unreadable") return { ok: false, error: { code: "stand-ins-unreadable" } };
  const given = give(table, [...found.values()].flat());
  giving.dispatch({ type: "standInsGiven", table: given, found });
  if (given !== table) giving.file(standInsFile(giving.source.folder), standInsJson(given));
  if (!(await giving.flush())) return { ok: false, error: { code: "save-failed" } };
  return { ok: true, value: { table: given, merges, revision: revision + given.given.length - table.given.length } };
}

/** What linking needs: the gate, the project's folder, the saver's `file`, and the dispatcher. */
interface Linking {
  allowed(command: "standIns"): Result<SessionView>;
  readonly folder: string;
  file(path: string, content: string | undefined): void;
  dispatch(change: SessionChange): void;
}

/**
 * `standIns.link` and `standIns.split`: each makes the table's new links from the table as it is,
 * raises its revision and queues it for saving. A pseudonymised file is made only once the table
 * it was made from is on disk (`giveStandIns`), so a link is saved before any file writes it.
 */
export function linkingOf({ allowed, folder, file, dispatch }: Linking): Session["standIns"] {
  function changeTable(type: "standInsLinked" | "standInSplit", make: (table: StandInTable) => StandInTable | LinkRefusal): Result<void> {
    const at = allowed("standIns");
    if (!at.ok) return at;
    const { table } = at.value.parts.standIns;
    if (table === "unreadable") return { ok: false, error: { code: "stand-ins-unreadable" } };
    const made = make(table);
    if (typeof made === "string") return { ok: false, error: { code: made } };
    if (made !== table) {
      dispatch({ type, table: made });
      file(standInsFile(folder), standInsJson(made));
    }
    return { ok: true, value: undefined };
  }
  return {
    link: (survivor, others) => changeTable("standInsLinked", (table) => link(table, survivor, others)),
    split: (type, key) => changeTable("standInSplit", (table) => split(table, { type, key })),
  };
}
