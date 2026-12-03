// Restore into the text fields of an AI's PDF (docs/designs/pseudonyms-and-restore.md, Technical
// Plan, section 7, "Form fields and link addresses", and decision 57). A field's value gets its
// stand-ins' values, and MuPDF makes the field's appearance again so the value shows on the page.
import * as mupdf from "mupdf";
import { restoreText, type RestoreRecord } from "../../model/restore";
import { READING_OPTIONS } from "../readingOptions";
import { withPdfPage } from "../text";
import { fontNameFor } from "./font";

/** A text field to restore: its full name, the value it was read with, that value with the stand-ins restored, and how many it restores. */
export interface FieldValue {
  readonly name: string;
  readonly was: string;
  readonly value: string;
  readonly count: number;
}

// A rich text field keeps its formatted value apart from /V; a comb field spreads its value over a
// fixed number of cells; a password or file-select field holds no text to show. Each is left.
const LEFT_FLAGS = mupdf.PDFWidget.TX_FIELD_IS_RICH_TEXT | mupdf.PDFWidget.TX_FIELD_IS_COMB | mupdf.PDFWidget.TX_FIELD_IS_PASSWORD | mupdf.PDFWidget.TX_FIELD_IS_FILE_SELECT;

const isPlainText = (widget: mupdf.PDFWidget) => widget.isText() && (widget.getFieldFlags() & LEFT_FLAGS) === 0;

function eachWidget(document: mupdf.PDFDocument, use: (widget: mupdf.PDFWidget) => void): void {
  for (let index = 0; index < document.countPages(); index++) withPdfPage(document, index, (page) => page.getWidgets().forEach(use));
}

/**
 * The text fields of `document` whose value holds a stand-in of `records` that a font of the build
 * can write, as on the page (`fontNameFor`); a field whose restored value is longer than its
 * `MaxLen` is left. A widget is known by its field's full name, so one with no name is left.
 */
export function fieldsIn(document: mupdf.PDFDocument, records: readonly RestoreRecord[]): FieldValue[] {
  const writable = records.filter(({ text }) => fontNameFor(text) !== undefined);
  const fields = new Map<string, FieldValue>();
  eachWidget(document, (widget) => {
    const name = widget.getName();
    if (name === "" || fields.has(name) || !isPlainText(widget)) return;
    const was = widget.getValue();
    const { text, count } = restoreText(was, writable);
    const maxLength = widget.getMaxLen();
    if (count > 0 && (maxLength === 0 || [...text].length <= maxLength)) fields.set(name, { name, was, value: text, count });
  });
  return [...fields.values()];
}

/**
 * Sets each field's value and makes the appearance of each of its widgets again. The widgets of
 * one field share its value, so a later one may already hold the new value. A widget of the same
 * name that holds another value, which a well-formed form never has, is not written, so the check
 * fails its field.
 */
export function writeFields(document: mupdf.PDFDocument, fields: readonly FieldValue[]): void {
  const byName = new Map(fields.map((field) => [field.name, field]));
  eachWidget(document, (widget) => {
    const field = byName.get(widget.getName());
    const current = widget.getValue();
    if (field === undefined || (current !== field.was && current !== field.value)) return;
    if (current === field.was) widget.setTextValue(field.value);
    widget.update();
  });
}

/** The text a widget's appearance draws, white space aside, as MuPDF reads it. */
function shown(widget: mupdf.PDFWidget): string {
  const list = widget.toDisplayList();
  try {
    const text = list.toStructuredText(READING_OPTIONS);
    try {
      return text.asText().replace(/\s/g, "");
    } finally {
      text.destroy();
    }
  } finally {
    list.destroy();
  }
}

/**
 * The fields of `fields` that fail restore's check in `restored`: on some widget of the field, the
 * value is not the restored value, or the appearance does not read as it. A value a narrow field
 * clips, or one the font MuPDF chose cannot draw, fails.
 */
export function fieldFailures(restored: mupdf.PDFDocument, fields: readonly FieldValue[]): Set<FieldValue> {
  const byName = new Map(fields.map((field) => [field.name, field]));
  const failed = new Set<FieldValue>();
  eachWidget(restored, (widget) => {
    const field = byName.get(widget.getName());
    if (field !== undefined && (widget.getValue() !== field.value || shown(widget) !== field.value.replace(/\s/g, ""))) failed.add(field);
  });
  return failed;
}
