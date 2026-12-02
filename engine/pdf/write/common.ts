import * as mupdf from "mupdf";
import type { WriterErrorCode } from "../../model/errors";
import type { Box, PageIndex } from "../../model/geometry";
import type { StandIn } from "../../model/standIns";
import type { Point } from "../geometry";

/** Where a refusal applies, never what the document says. */
interface RefusalData {
  readonly page?: PageIndex;
  readonly boxes?: readonly Box[];
}

/** Thrown inside apply to block the export; the app says why from its code. */
export class WriteRefused extends Error {
  constructor(
    readonly code: WriterErrorCode,
    readonly data?: RefusalData,
  ) {
    super(code);
  }
}

export interface Redaction {
  /** The box drawn, and the area whose images and drawings are removed. */
  readonly box: Box;
  /**
   * The area text is removed from. For marked text it is the letters' ink, not their whole
   * height: MuPDF removes any letter whose font box an area overlaps, and the font boxes of
   * closely set lines overlap, so the whole height would remove letters from the next line.
   */
  readonly textArea: Box;
  /** What the box prints when labels are on, like `[PERSON]`; empty where another box lies over the place it would print it. */
  readonly printed: string;
}

/** Where a stretch's stand-in is written: on the page of its widest run only. */
export interface StandInPlace {
  /** The origin of the run's first character, in page space: the patch writes the stand-in there. */
  readonly at: Point;
  /** Which of the stretch's lines on the page the run is on: the ink band whose annotation carries the patch's keys. */
  readonly line: number;
  /** The width the stand-in may take, in points (D5). */
  readonly room: number;
  /** The box it is drawn in: from the run's start, as wide as it is written, as tall as the run's line box. */
  readonly box: Box;
}

/** One stretch on one page (docs/designs/pseudonyms-and-restore.md, D19). */
export interface StretchLines {
  readonly standIn: StandIn;
  /** One box per line the stretch covers on the page, trimmed as a text mark's box is. */
  readonly lineBoxes: readonly Box[];
  /** The ink band of each line: the area its text is deleted from. */
  readonly inkBands: readonly Box[];
  readonly place?: StandInPlace;
}

/** What a page's edits remove and write. A page is listed when it has a removal or a part of a `standIn` edit. */
export interface PageEdits {
  readonly redactions: readonly Redaction[];
  readonly stretches: readonly StretchLines[];
}

export function openPdf(bytes: Uint8Array): mupdf.PDFDocument {
  const document = mupdf.Document.openDocument(bytes.slice(0), "application/pdf");
  if (document instanceof mupdf.PDFDocument) return document;
  document.destroy();
  throw new WriteRefused("apply-failed");
}
