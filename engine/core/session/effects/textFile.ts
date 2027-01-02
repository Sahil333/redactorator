// A text document's cleaned file (docs/designs/text-documents.md, sections 3 and 7), which no worker
// writes: the text outside the hidden ranges, read back and checked, then laid out to be shown.
import type { Result } from "../../../api/errors";
import type { DocumentHandle } from "../../../api/state";
import { noFindings, withFindings } from "../../../model/check";
import type { Appearance, WrittenStandIn } from "../../../model/document";
import type { Mark } from "../../../model/marks";
import type { DocumentId, ProjectDocument } from "../../../model/project";
import { readings } from "../../../model/pageText";
import { writtenWith, type StandIn } from "../../../model/standIns";
import { stretchesOf, type Stretch } from "../../../model/stretches";
import { sheetPage } from "../../../model/textSheet";
import { READER_TAG } from "../../../pdf-protocol/messages";
import { checkText } from "../../../text/check";
import { standInsOn } from "../../../text/standIns";
import { cutsOf, pseudonymisedPuts, redactedPuts, writeText } from "../../../text/write";
import type { LoadRuler } from "../../ports";
import { readWorking } from "../../stored/projects";
import { readAgain, sheetHandle, sheetOf } from "../../textDocument";
import type { WrittenFile } from "./apply";
import type { ReadingSource } from "./readings";
import { textsOf, type StandInsGiven } from "./standIns";

const applyFailed: Result<never> = { ok: false, error: { code: "apply-failed" } };
const markLost: Result<never> = { ok: false, error: { code: "mark-lost" } };
const busyUpdating: Result<never> = { ok: false, error: { code: "busy-updating" } };

const encoder = new TextEncoder();

/** A cleaned text laid out to be shown: its sheet, and where the stand-ins `written` in it stand; undefined when `bytes` are no plain text. */
export async function shownText(document: DocumentId, bytes: Uint8Array, written: Iterable<StandIn>, ruler: LoadRuler): Promise<{ readonly handle: DocumentHandle; readonly standIns: readonly WrittenStandIn[] } | undefined> {
  const sheet = await sheetOf(bytes, ruler);
  const handle = sheet && sheetHandle(document, sheet.text);
  return handle && { handle, standIns: standInsOn(sheet.read, sheet.text, written) };
}

/**
 * `document`'s text cleaned of `marks`: each hidden range redacted, or with `given` pseudonymised with the stand-ins it
 * gives. Nothing is written from a working copy that is not the text its marks were made on, from a mark that no longer
 * reads there, or with a drawn box, which hides no range of a text.
 */
export async function writeTextFile(
  { source, ruler }: { readonly source: Pick<ReadingSource, "store" | "folder">; readonly ruler: LoadRuler },
  document: ProjectDocument,
  marks: readonly Mark[],
  given: StandInsGiven | undefined,
  appearance: Appearance,
): Promise<Result<WrittenFile>> {
  const texts = await textsOf(source, document);
  if (!texts.ok) return texts;
  const working = await readWorking(source.store, source.folder, READER_TAG, document);
  const sheet = texts.value.get(sheetPage);
  const read = working && readAgain(working, sheet);
  if (sheet === undefined || read === undefined) return busyUpdating;
  const targets = marks.map(({ target }) => target);
  if (targets.some(({ kind }) => kind === "box")) return applyFailed;
  if (!targets.every((target) => target.kind === "text" && target.pieces.every(({ start, end, text }) => readings(sheet, start, end).includes(text)))) return markLost;

  const written = new Set<StandIn>();
  const standInOf = (stretch: Stretch) => {
    const standIn = given && writtenWith(given.table, stretch);
    if (standIn !== undefined) written.add(standIn);
    return standIn;
  };
  const found = given === undefined ? undefined : stretchesOf(marks, given.merges, texts.value);
  if (typeof found === "string") return markLost;
  const puts = found === undefined ? redactedPuts(marks, appearance.label) : pseudonymisedPuts(read, found, standInOf, appearance.label);
  // Every value was just given a stand-in; one without is no value this build can number.
  if (puts === undefined) return applyFailed;

  const cuts = cutsOf(read, puts);
  const bytes = encoder.encode(writeText(read, cuts));
  const shown = await shownText(document.id, bytes, written, ruler);
  if (shown === undefined) return applyFailed;
  const warnings = withFindings(noFindings, checkText(read.source, cuts, bytes));
  const { pages, sheet: cleaned } = shown.handle;
  return { ok: true, value: { bytes, pages, ...(cleaned && { sheet: cleaned }), written: shown.standIns, warnings } };
}
