// Restore into an AI's PDF (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7, "A
// PDF"): each stand-in of the project found whole on one line is deleted and its value written in
// its place by MuPDF's redaction, through patch 0006. The stand-ins in its text fields' values and its
// links' addresses are restored too (decision 57). Nothing else of the file is cleaned or checked for
// structure: its tags, links, form fields, layers, scripts and actions stay.
import * as mupdf from "mupdf";
import type { DocumentModel } from "../../model/document";
import { isPageIndex, type Box, type PageIndex } from "../../model/geometry";
import type { ReaderErrorCode, RestoreErrorCode } from "../../model/errors";
import type { RestoreRecord } from "../../model/restore";
import { around } from "../geometry";
import { documentModel, load } from "../read";
import { putReplacement, type ReplacementFont } from "../replace";
import { readText, withPage } from "../text";
import { failures, ownRedactions } from "./check";
import { fieldFailures, fieldsIn, writeFields, type FieldValue } from "./fields";
import { standInsOn } from "./find";
import { advanceIn, codesOf, embedded, fontNameFor } from "./font";
import { linkFailures, linksIn, writeLinks, type LinkAddress } from "./links";
import { placeOf, type Placed } from "./place";

type RestoredFile =
  | { readonly document: mupdf.Document; readonly bytes: Uint8Array<ArrayBuffer>; readonly pages: DocumentModel; readonly count: number }
  | { readonly code: Extract<ReaderErrorCode, "encrypted" | "open-failed"> | RestoreErrorCode; readonly message?: string };

/** The stand-ins of `records` found on each page of `document`, placed; one whose value no font of the build writes is left out. */
function placesIn(document: mupdf.PDFDocument, records: readonly RestoreRecord[]): Placed[] {
  return Array.from({ length: document.countPages() }, (_, index) => index).flatMap((index) => {
    if (!isPageIndex(index)) return [];
    return withPage(document, index, (page) => {
      const reading = readText(page);
      const [x0, y0, x1, y1] = page.getBounds();
      const bounds = around([[x0, y0], [x1, y1]]);
      return standInsOn(reading.text, records).flatMap((found) => {
        const name = fontNameFor(found.text);
        const placed = name === undefined ? undefined : placeOf(found, index, reading, bounds, { name, advance: advanceIn(name) });
        return placed === undefined ? [] : [placed];
      });
    });
  });
}

/** What one attempt writes: the stand-ins of the page text, the text fields and the link addresses. */
interface Plan {
  readonly placed: readonly Placed[];
  readonly fields: readonly FieldValue[];
  readonly links: readonly LinkAddress[];
}

/** What of a plan fails restore's check. */
type Failed = { readonly [K in keyof Plan]: ReadonlySet<Plan[K][number]> };

const isEmpty = ({ placed, fields, links }: Plan) => placed.length + fields.length + links.length === 0;
const hasFailures = ({ placed, fields, links }: Failed) => placed.size + fields.size + links.size > 0;
const countOf = ({ placed, fields, links }: Plan) => placed.length + [...fields, ...links].reduce((sum, { count }) => sum + count, 0);

/**
 * Writes `placed` into the file in `bytes`: on each page, a Redact annotation over each stand-in
 * with patch 0006's keys, applied to text only. The annotations the page held besides Redact ones
 * are put back, as MuPDF's redaction deletes a link or a comment it touches. Then the fields and the
 * links, on the pages loaded again. Saved whole, so no earlier revision keeps a stand-in.
 */
function write(bytes: Uint8Array, { placed, fields, links }: Plan): Uint8Array<ArrayBuffer> {
  const document = mupdf.Document.openDocument(bytes.slice(), "application/pdf");
  if (!(document instanceof mupdf.PDFDocument)) {
    document.destroy();
    throw new Error("Not a PDF");
  }
  try {
    const fonts = new Map<string, ReplacementFont>();
    for (const [name, each] of Map.groupBy(placed, ({ font }) => font)) fonts.set(name, embedded(document, name, each.map(({ value }) => value)));
    for (const [index, onPage] of Map.groupBy(placed, ({ page }) => page)) {
      const page = document.loadPage(index);
      try {
        const annotations = page.getObject().get("Annots");
        const kept = annotations.isArray() ? Array.from({ length: annotations.length }, (_, at) => annotations.get(at)).filter((each) => each.get("Subtype").asName() !== "Redact") : [];
        for (const { area, value, font, at, room } of onPage) {
          const annotation = page.createAnnotation("Redact");
          annotation.setRect([area.x0, area.y0, area.x1, area.y1]);
          const replacement = fonts.get(font);
          if (replacement === undefined) throw new Error("No font for a value");
          putReplacement(document, page, annotation, { text: value, font: replacement, at, width: room });
          annotation.getObject().put("ReplaceCodes", document.newByteString(codesOf(font, value)));
        }
        page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
        if (kept.length > 0) page.getObject().put("Annots", kept);
        else page.getObject().delete("Annots");
      } finally {
        page.destroy();
      }
    }
    writeFields(document, fields);
    writeLinks(document, links);
    return document.saveToBuffer("garbage=1,compress").asUint8Array().slice();
  } finally {
    document.destroy();
  }
}

/** The file written with `plan`, opened, and what of `plan` fails its check. */
function attempt(original: mupdf.PDFDocument, bytes: Uint8Array, plan: Plan, own: ReadonlyMap<PageIndex, readonly Box[]>) {
  const written = isEmpty(plan) ? bytes.slice() : write(bytes, plan);
  const document = mupdf.Document.openDocument(written.slice(), "application/pdf");
  try {
    if (!(document instanceof mupdf.PDFDocument)) throw new Error("Not a PDF");
    const failed: Failed = { placed: failures(original, document, plan.placed, own), fields: fieldFailures(document, plan.fields), links: linkFailures(document, plan.links) };
    return { written, document, failed };
  } catch (error) {
    document.destroy();
    throw error;
  }
}

/**
 * Restores the AI's PDF in `bytes`: the restored file, kept open for its pages to be drawn, its
 * pages and how many stand-ins it restored; or why not. A file that needs a password, or that does
 * not open, is refused with the reader's own sentence. When some stand-ins fail the check, the file
 * is written once more without every one that failed; if that fails too, or the file cannot be
 * written, the refusal is `restore-failed`.
 */
export function restorePdf(bytes: Uint8Array<ArrayBuffer>, records: readonly RestoreRecord[]): RestoredFile {
  const loaded = load(bytes.slice().buffer);
  if ("code" in loaded) return loaded;
  const original = loaded.document;
  let result: ReturnType<typeof attempt> | undefined;
  try {
    const plan: Plan = { placed: placesIn(original, records), fields: fieldsIn(original, records), links: linksIn(original, records) };
    const own = new Map(plan.placed.map(({ page }) => [page, ownRedactions(original, page)]));
    result = attempt(original, bytes, plan, own);
    const { failed } = result;
    if (!hasFailures(failed)) return finished(result, countOf(plan));
    result.document.destroy();
    result = undefined;
    const kept: Plan = {
      placed: plan.placed.filter((each) => !failed.placed.has(each)),
      fields: plan.fields.filter((each) => !failed.fields.has(each)),
      links: plan.links.filter((each) => !failed.links.has(each)),
    };
    result = attempt(original, bytes, kept, own);
    if (hasFailures(result.failed)) throw new Error("A stand-in failed restore's check twice");
    return finished(result, countOf(kept));
  } catch {
    result?.document.destroy();
    return { code: "restore-failed" };
  } finally {
    original.destroy();
  }
}

function finished({ written, document }: ReturnType<typeof attempt>, count: number): RestoredFile {
  const pages = documentModel(document);
  if (pages === undefined) throw new Error("The restored file has no pages");
  return { document, bytes: written, pages, count };
}
