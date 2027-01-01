import type { Result } from "../../../api/errors";
import { checkRules, withFindings } from "../../../model/check";
import { hadForeignLayer, type Appearance, type Edit, type PageText, type WrittenStandIn } from "../../../model/document";
import type { CheckReport } from "../../../model/check";
import type { DocumentHandle } from "../../../api/state";
import { firstPage, toEdits, type Mark } from "../../../model/marks";
import { rangeText } from "../../../model/pageText";
import type { Stage } from "../../../model/detection";
import { joined, type DocumentId, type ProjectDocument } from "../../../model/project";
import { writtenWith } from "../../../model/standIns";
import { stretchesOf } from "../../../model/stretches";
import type { PdfClient } from "../../pdf-client/client";
import type { ImageCodec, LoadRuler } from "../../ports";
import type { OutputTag, SessionChange } from "../changes";
import { keptFile } from "../selectors";
import type { OutputPart } from "../slices/output";
import type { SessionView } from "../gate";
import { cleanedImage } from "./cleanedImage";
import { settledDocument, settledOn } from "../settled";
import { staleHandle } from "./open";
import { storedRemoved, storedTexts } from "./readings";
import { giveStandIns, textsOf, type Giving, type StandInsGiven } from "./standIns";
import { writeTextFile } from "./textFile";

/** What making a file needs: the PDF worker, the host's image codecs for an image file and its ruler for a text, and for Pseudonymise the project's store and its saver. */
type ApplyHost = Omit<Giving, "dispatch"> & { readonly client: Pick<PdfClient, "apply" | "show" | "encode" | "cutProfile">; readonly codec: ImageCodec; readonly ruler: LoadRuler; unreadable(document: DocumentId, stages: readonly Stage[]): void };

const applyFailed: Result<never> = { ok: false, error: { code: "apply-failed" } };

/**
 * The open document's edits in Pseudonymise: each removal as a text or box edit, and each stretch as
 * a `standIn` edit with one part for each page it covers, written with the stand-in `table` gives
 * its value. Its exact ranges are read on its stored page text.
 */
async function pseudonymised(host: Pick<ApplyHost, "source">, document: ProjectDocument, marks: readonly Mark[], { table, merges }: StandInsGiven): Promise<Result<Edit[]>> {
  const texts = await textsOf(host.source, document);
  if (!texts.ok) return texts;
  const found = stretchesOf(marks, merges, texts.value);
  if (found === "page-text-missing") return { ok: false, error: { code: "busy-updating" } };
  if (found === "mark-lost") return { ok: false, error: { code: "mark-lost" } };
  const edits: Edit[] = found.removals.flatMap(toEdits);
  for (const stretch of found.stretches) {
    const standIn = writtenWith(table, stretch);
    // Every ready document's values were just given a record; one without is no value this build can number.
    if (standIn === undefined) return applyFailed;
    const [first, ...rest] = stretch.ranges.map(({ page, start, end }) => ({ page, start, end, text: rangeText({ chars: texts.value.get(page)?.chars ?? [] }, start, end) }));
    if (first === undefined) return applyFailed;
    edits.push({ kind: "standIn", standIn, parts: [first, ...rest] });
  }
  return { ok: true, value: edits };
}

/**
 * Shows again the file kept for the open document: the PDF worker opens it as the output, unless it
 * is a text, and nothing is written. Its pages are the same object as when it was made, so the app sees the same
 * file and says nothing new about it (docs/designs/pseudonyms-and-restore.md, decision 61).
 */
async function showKept(kept: OutputPart, format: ProjectDocument["format"], client: Pick<PdfClient, "show">, dispatch: (change: SessionChange) => void): Promise<Result<void>> {
  const refused = format === "text" ? undefined : await client.show(kept.bytes);
  if (refused !== undefined) return { ok: false, error: refused };
  dispatch({ type: "keptShown", tag: kept.tag, bytes: kept.bytes, shown: kept.shown, marks: kept.marks, written: kept.written, ...(kept.image !== undefined && { image: kept.image }) });
  return { ok: true, value: undefined };
}

/** A file written and checked: the PDF, or a text document's text, its pages, the stand-ins it writes, what its check found, and an image document's file in its format. */
export interface WrittenFile {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly pages: DocumentHandle["pages"];
  /** A text document's cleaned text as laid out. */
  readonly sheet?: PageText;
  readonly written: readonly WrittenStandIn[];
  readonly warnings: CheckReport;
  readonly image?: Uint8Array<ArrayBuffer>;
}

/** What a file is made from: the marks it hides, and to pseudonymise them what gives their stand-ins. */
interface Hiding {
  readonly marks: readonly Mark[];
  readonly given?: StandInsGiven;
}

/**
 * Has the PDF worker write and check `document`'s file from `marks` with `appearance`, the
 * document open in it, and for an image document writes its file in its format, checked too. A
 * text document's is written from its text, without the worker (`writeTextFile`).
 */
export async function writeFile(
  host: Pick<ApplyHost, "source" | "codec" | "ruler"> & { readonly client: Pick<PdfClient, "apply" | "encode" | "cutProfile"> },
  document: ProjectDocument, { marks, given }: Hiding, appearance: Appearance): Promise<Result<WrittenFile>> {
  // Ranges that don't fit the text, or a font that can't be loaded, throw: no file is given out.
  if (document.format === "text") return writeTextFile(host, document, marks, given, appearance).catch(() => applyFailed);
  const edits: Result<readonly Edit[]> = given === undefined ? { ok: true, value: marks.flatMap(toEdits) } : await pseudonymised(host, document, marks, given);
  if (!edits.ok) return edits;
  // Whether our OCR layer stays in the file (T33), from what preparation removed.
  const removed = await storedRemoved(host.source, document);
  if (!removed.ok) return removed;
  const applied = await host.client.apply(edits.value, appearance, hadForeignLayer(removed.value));
  if ("code" in applied) return { ok: false, error: applied };
  const image = document.format === undefined ? undefined : await cleanedImage(document.format, host.client, host.codec, checkRules);
  if (image?.ok === false) return image;
  // The image file's own finding joins the PDF's, so both reach the user (docs/designs/warn-never-refuse.md).
  const warnings = withFindings(applied.warnings, image?.value.findings ?? []);
  return { ok: true, value: { bytes: applied.bytes, pages: applied.model.pages, written: applied.written, warnings, ...(image !== undefined && { image: image.value.bytes }) } };
}

/**
 * Writes and checks the open document's cleaned file in the Session's mode, from its marks and what
 * its ticked findings settle to as they are now, as an approval would (`settled.ts`), tagged with
 * what it was written from, so a change made while it is written leaves it out of date. A document
 * with a lost mark that no ticked finding marks again is refused as `mark-lost` without writing, and
 * one with findings that no longer read in its text as `findings-dropped`, once `unreadable` has
 * dropped them. In Pseudonymise
 * the stand-ins are given and the table saved first, and the edits are made from the same state
 * (D13). A file kept for the document that still matches what it would be made from is shown
 * again instead, and nothing is written. `view` is the Session as the gate allowed the apply, with
 * a document open.
 */
export function applyOutput(view: SessionView, host: ApplyHost, dispatch: (change: SessionChange, ...effects: (() => void)[]) => void): Promise<Result<void>> {
  const { handle } = view.parts.viewer;
  const { project, edits } = view.parts.record.present;
  const found = joined(project).find(({ id }) => id === handle?.document);
  if (found === undefined) return Promise.resolve(staleHandle);
  const recorded = found;
  // A lost mark's offsets point at other letters, so the worker is not asked; its guard would refuse too.
  const lost = view.parts.documents.get(recorded.id)?.lost ?? [];
  const lostMark = settledDocument(view.parts, recorded).marks.find((mark) => lost.includes(mark.id));
  if (lostMark !== undefined) return Promise.resolve({ ok: false, error: { code: "mark-lost", ...(recorded.format !== "text" && { data: { page: firstPage(lostMark.target) } }) } });
  const kept = keptFile(view);
  if (kept !== undefined) return showKept(kept, recorded.format, host.client, dispatch);
  const { mode } = view.parts;
  const tagOf = (revision: number, others: OutputTag["others"] = []): OutputTag => ({ document: recorded.id, edits: edits.get(recorded.id) ?? 0, reviewed: view.parts.reviewed.get(recorded.id) ?? 0, appearance: view.settings.appearance, mode, revision, others });

  /** The document as its findings settle on its stored page texts, read now. */
  async function settled(): Promise<Result<ProjectDocument>> {
    if (!view.parts.findings.present.has(recorded.id)) return { ok: true, value: recorded };
    const texts = await storedTexts(host.source, recorded);
    if (!texts.ok) return texts;
    const open = settledOn(view.parts, recorded, texts.value);
    if (open === undefined || open.settled.unreadable.length === 0) return { ok: true, value: open?.document ?? recorded };
    host.unreadable(recorded.id, open.settled.unreadable);
    return { ok: false, error: { code: "findings-dropped" } };
  }

  async function prepared(): Promise<Result<Hiding & { readonly tag: OutputTag; readonly from: ProjectDocument }>> {
    const from = await settled();
    if (!from.ok) return from;
    const document = from.value;
    const { marks } = document;
    if (mode === "redact") return { ok: true, value: { tag: tagOf(0), from: document, marks } };
    // The open document's marks must have been placed, so that its values were given stand-ins.
    if (view.parts.documents.get(document.id) === undefined) return { ok: false, error: { code: "busy-updating" } };
    const given = await giveStandIns(view, { ...host, dispatch }, document, marks.filter((mark) => !lost.includes(mark.id)));
    return given.ok ? { ok: true, value: { tag: tagOf(given.value.revision, given.value.merges.others), from: document, marks, given: given.value } } : given;
  }

  async function run(): Promise<Result<void>> {
    const made = await prepared();
    if (!made.ok) {
      dispatch({ type: "applyFailed" });
      return made;
    }
    const { tag, from, marks } = made.value;
    const file = await writeFile(host, from, made.value, tag.appearance);
    if (!file.ok) {
      dispatch({ type: "applyFailed" });
      return file;
    }
    const { bytes, pages, sheet, written: standIns, warnings, image } = file.value;
    dispatch({ type: "applied", tag, bytes, shown: { document: tag.document, pages, ...(sheet && { sheet }) }, marks, written: standIns, warnings, ...(image !== undefined && { image }) });
    return { ok: true, value: undefined };
  }
  return new Promise((resolve) => dispatch({ type: "applyStarted" }, () => resolve(run())));
}
