// Giving stand-ins when a pseudonymised file is made, and the save rule that keeps a stand-in from
// being given twice (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 3, and D13).
import type { Result } from "../../../api/errors";
import type { PageText } from "../../../model/document";
import { isPageIndex, type PageIndex } from "../../../model/geometry";
import type { DocumentId, ProjectDocument } from "../../../model/project";
import { give, type StandInTable } from "../../../model/standIns";
import { needsPageText, stretchValues, type StretchValue } from "../../../model/stretches";
import { standInsJson } from "../../formats/standIns";
import { standInsFile } from "../../stored/standIns";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { storedTexts, type ReadingSource } from "./readings";

/** What giving stand-ins needs: the project's store and folder, the saver, and the dispatcher. */
export interface Giving {
  readonly source: Pick<ReadingSource, "store" | "folder">;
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
 * The values of a ready document's stretches, in the order stand-ins are given in, or undefined
 * when the document is not ready: its marks are not yet placed, preparing it failed, or it has two
 * marks that partly overlap and its stored page text cannot be read. Marks that lost their
 * position are left out.
 */
async function valuesOf(view: SessionView, source: Giving["source"], document: ProjectDocument): Promise<readonly StretchValue[] | undefined> {
  const status = view.parts.documents.get(document.id);
  if (status === undefined || status.failed !== undefined) return undefined;
  const marks = document.marks.filter((mark) => !status.lost.includes(mark.id));
  const texts = needsPageText(marks) ? await textsOf(source, document) : { ok: true as const, value: new Map<PageIndex, PageText>() };
  if (!texts.ok) return undefined;
  const values = stretchValues(marks, texts.value);
  return typeof values === "string" ? undefined : values;
}

/**
 * Steps 2 to 5 of "When a stand-in is given", for the state the gate allowed: every value of every
 * ready document gets a record if it has none, in the order of the documents, then their pages,
 * then their stretches. The table, if it gained one, is queued for saving; then every queued save
 * must land, also when nothing was added, since an earlier save may have failed. The table and its
 * revision, or `save-failed`.
 */
export async function giveStandIns(view: SessionView, giving: Giving): Promise<Result<{ readonly table: StandInTable; readonly revision: number }>> {
  const { table, revision } = view.parts.standIns;
  if (table === "unreadable") return { ok: false, error: { code: "stand-ins-unreadable" } };
  const found = new Map<DocumentId, readonly StretchValue[]>();
  for (const document of view.parts.record.present.project.documents) {
    const values = await valuesOf(view, giving.source, document);
    if (values !== undefined) found.set(document.id, values);
  }
  const given = give(table, [...found.values()].flat());
  giving.dispatch({ type: "standInsGiven", table: given, found });
  if (given !== table) giving.file(standInsFile(giving.source.folder), standInsJson(given));
  if (!(await giving.flush())) return { ok: false, error: { code: "save-failed" } };
  return { ok: true, value: { table: given, revision: revision + given.given.length - table.given.length } };
}
