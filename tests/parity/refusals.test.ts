// The share of values refused in each mode on scans (docs/designs/ocr-and-images.md, G30, slice S7),
// run only by `pnpm parity`, under Node: the write-path probes' four sets of program-made scans
// (level, tilted 2 and 5 degrees, imitated phone photos), on the pages probes 8 and 9 ran, each value
// written alone in Redact and in Pseudonymise, and then every value of a page at once, as the app
// writes a document whose values are all marked. Each page is drawn into a PDF of its own, prepared by
// the PDF worker's handler, given the probes' OCR words as our layer by the OCR worker's layer step,
// opened, and applied by the handler, as the app's workers do it. A refusal is not a failure: the
// shares are for the owner to read, beside the probes'.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import type { Edit, OcrRange, PageText } from "../../engine/model/document";
import { isPageIndex, type Quad } from "../../engine/model/geometry";
import { isOffset, isRecord, isText, parseAll } from "../../engine/model/guards";
import { rangeText } from "../../engine/model/pageText";
import { isStandIn } from "../../engine/model/standIns";
import { layerStep } from "../../engine/ocr/layer";
import { handle } from "../../engine/pdf/handler";
import { setSend } from "../../engine/pdf/messages";
import type { PdfReply } from "../../engine/pdf-protocol/messages";

const data = process.env.REDACTORATOR_DATA ?? join(homedir(), "redactorator-data", "phase-6");
const ocrData = join(data, "ocr");
const out = join(data, "runs", "parity-refusals");
const SETS = ["s1-t0", "s1-t2", "s1-t5", "s2-phone"] as const;
const MODES = ["Redact", "Pseudonymise"] as const;
// The probes' pictures are 300 dots an inch, drawn at a quarter of their size, as the probes drew them.
const POINTS_A_PIXEL = 72 / 300;
const QUARTER = 4;

/** A page of the probes' readings: its size in pixels, its words with their quads in points, and each value's marked words. */
interface ProbePage {
  readonly size: readonly [number, number];
  readonly words: readonly { readonly text: string; readonly quad: Quad; readonly line: number }[];
  readonly values: readonly { readonly marked: readonly number[] }[];
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const pairOf = (value: unknown): readonly [number, number] | undefined => {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const [x, y]: unknown[] = value;
  return isNumber(x) && isNumber(y) ? [x, y] : undefined;
};
/** A quad of four corners in picture pixels, in points. */
function quadOf(value: unknown): Quad | undefined {
  const corners = parseAll(value, pairOf)?.map(([x, y]) => [x * POINTS_A_PIXEL, y * POINTS_A_PIXEL] as const);
  const [a, b, c, d, ...rest] = corners ?? [];
  return a === undefined || b === undefined || c === undefined || d === undefined || rest.length > 0 ? undefined : [a, b, c, d];
}

/** A page of the probes' readings, as `probe7_prep.py` wrote it; undefined when it is not one. */
function probePage(value: unknown): ProbePage | undefined {
  if (!isRecord(value)) return undefined;
  const size = pairOf(value.size);
  const words = parseAll(value.words, (word) => {
    if (!isRecord(word) || !isText(word.text) || !isOffset(word.line)) return undefined;
    const quad = quadOf(word.quad);
    return quad === undefined ? undefined : { text: word.text, quad, line: word.line };
  });
  const values = parseAll(value.values, (each) => {
    const marked = isRecord(each) ? parseAll(each.marked, (at) => (isOffset(at) ? at : undefined)) : undefined;
    return marked === undefined ? undefined : { marked };
  });
  return size === undefined || words === undefined || values === undefined ? undefined : { size, words, values };
}

/** The pages probes 8 and 9 ran of `set`: every third document. */
function sampled(set: string): string[] {
  const results = join(ocrData, "probe8", "results");
  const pages = new Set<string>();
  // `<set>-<first page>.jsonl`: the files of the first run, before any combination was run again.
  for (const name of readdirSync(results).filter((each) => new RegExp(`^${set}-\\d+\\.jsonl$`).test(each))) {
    for (const line of readFileSync(join(results, name), "utf8").split("\n")) {
      if (line.trim() === "") continue;
      const record: unknown = JSON.parse(line);
      if (typeof record === "object" && record !== null && "combo" in record && "page" in record && typeof record.page === "string") pages.add(record.page);
    }
  }
  return [...pages].toSorted();
}

/** The page's picture at a quarter of its size, in grey, and a PDF of one page that draws it over the whole page. */
function scanOf(set: string, stem: string, [width, height]: readonly [number, number]): Uint8Array<ArrayBuffer> {
  const image = new mupdf.Image(new Uint8Array(readFileSync(join(ocrData, "sets", set, `${stem}.jpg`))));
  const [w, h] = [Math.round(width / QUARTER), Math.round(height / QUARTER)];
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, w, h], false);
  const document = new mupdf.PDFDocument();
  try {
    pixmap.clear(255);
    const draw = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap);
    draw.fillImage(image, [w, 0, 0, h, 0, 0], 1);
    draw.close();
    draw.destroy();
    const picture = document.addRawStream(new Uint8Array(pixmap.getPixels()), { Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceGray", BitsPerComponent: 8 });
    const [pw, ph] = [width * POINTS_A_PIXEL, height * POINTS_A_PIXEL];
    document.insertPage(-1, document.addPage([0, 0, pw, ph], 0, document.addObject({ XObject: { Im: picture } }), `q ${pw} 0 0 ${ph} 0 0 cm /Im Do Q`));
    return document.saveToBuffer("compress").asUint8Array().slice();
  } finally {
    [document, pixmap, image].forEach((each) => each.destroy());
  }
}

const keyOf = (quad: Quad) => JSON.stringify(quad);

/** The PDF worker's answer to `request`, as its handler posts it. */
const replies: PdfReply[] = [];
setSend((reply) => replies.push(reply));
function ask(request: Record<string, unknown>): PdfReply {
  replies.length = 0;
  handle(request);
  const [reply, ...more] = replies;
  if (reply === undefined || more.length > 0) throw new Error(`The handler answered ${request.type} with ${replies.length} replies`);
  return reply;
}
const FILE = 1;


/** A value's marked words' ranges, joined where only white space lies between them, as the probes joined them. */
function runsOf(text: PageText, ranges: readonly OcrRange[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const { start, end } of ranges.toSorted((a, b) => a.start - b.start)) {
    const last = runs.at(-1);
    if (last !== undefined && start >= last[1] && rangeText(text, last[1], start) === "") last[1] = Math.max(last[1], end);
    else if (last === undefined || start >= last[1]) runs.push([start, end]);
  }
  return runs;
}

/** Each mark's edit in `mode`: a text mark of the type Person, or a stand-in of its own, PERSON_1 and on. */
function editsOf(text: PageText, runs: readonly [number, number][], mode: (typeof MODES)[number]): Edit[] {
  const page = 0;
  if (!isPageIndex(page)) throw new Error("Not a page");
  return runs.map(([start, end], at) => {
    if (mode === "Redact") return { kind: "text", page, start, end, text: rangeText(text, start, end), label: "Person" };
    const each = `PERSON_${at + 1}`;
    if (!isStandIn(each)) throw new Error("Not a stand-in");
    return { kind: "standIn", standIn: each, parts: [{ page, start, end, text: rangeText(text, start, end) }] };
  });
}

/**
 * The refusal code of writing `edits` on the open file: the code of the check's first finding, which
 * refused the file until every rule warned (docs/designs/warn-never-refuse.md), or the error's when
 * no file was written; undefined when the file is written and the check found nothing.
 */
function refusalOf(edits: readonly Edit[]): string | undefined {
  const reply = ask({ type: "apply", file: FILE, edits, appearance: { colour: "#000000", label: false }, hadLayer: false });
  if (reply.type === "applied") return reply.warnings.findings[0]?.code;
  return reply.type === "error" ? reply.error.code : reply.type;
}

type Tally = { values: number; refused: number; codes: Record<string, number>; pages: Set<string>; refusedPages: Set<string>; documents: Set<string>; refusedDocuments: Set<string> };
const tally = (): Tally => ({ values: 0, refused: 0, codes: {}, pages: new Set(), refusedPages: new Set(), documents: new Set(), refusedDocuments: new Set() });
const share = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((1000 * part) / whole) / 10);

/** Counts one write of a page of `stem`: its values, or all of a page's at once, refused with `code` or written. */
function count(counts: Tally, stem: string, code: string | undefined): void {
  const document = stem.replace(/-p\d+$/, "");
  counts.values++;
  counts.pages.add(stem);
  counts.documents.add(document);
  if (code === undefined) return;
  counts.refused++;
  counts.codes[code] = (counts.codes[code] ?? 0) + 1;
  counts.refusedPages.add(stem);
  counts.refusedDocuments.add(document);
}

/** A tally as the measures file records it; `values` counts writes, one a page when a page's values are written at once. */
function reported({ values, refused, codes, pages, refusedPages, documents, refusedDocuments }: Tally) {
  return {
    values,
    refused,
    codes,
    pages: pages.size,
    documents: documents.size,
    "refused per value (%)": share(refused, values),
    "refused per page (%)": share(refusedPages.size, pages.size),
    "refused per document (%)": share(refusedDocuments.size, documents.size),
  };
}

describe.runIf(process.env.PARITY !== undefined)("the share of values refused on the probes' scans", () => {
  test("the data folder holds the probes' pages", () => {
    const missing = [join(ocrData, "probe7"), join(ocrData, "probe8", "results"), join(ocrData, "sets")].filter((path) => !existsSync(path));
    expect(missing).toEqual([]);
  });

  test("each value is written alone, and every value of a page at once, in each mode, and the shares refused are recorded", { timeout: 6 * 60 * 60 * 1000 }, async () => {
    const measures: Record<string, Record<string, unknown>> = {};
    // MuPDF's objects are freed when JavaScript collects them, and thousands of writes leave little
    // for JavaScript's own heap to collect, so MuPDF's runs out first unless collection is asked for;
    // the objects collected are freed once the event loop turns.
    setFlagsFromString("--expose-gc");
    const collect: unknown = runInNewContext("gc");
    for (const set of SETS) {
      const tallies = { Redact: tally(), Pseudonymise: tally() };
      const atOnce = { Redact: tally(), Pseudonymise: tally() };
      let unmapped = 0;
      for (const stem of sampled(set)) {
        if (typeof collect === "function") collect();
        await new Promise((resolve) => setImmediate(resolve));
        const probe = probePage(JSON.parse(readFileSync(join(ocrData, "probe7", set, `${stem}.json`), "utf8")));
        if (probe === undefined) throw new Error(`${set} ${stem} is not a page of the probes' readings`);
        const prepared = ask({ type: "prepare", preparation: 1, bytes: scanOf(set, stem, probe.size).buffer });
        if (prepared.type !== "prepared") throw new Error(`${set} ${stem} was not prepared`);
        const words = probe.words.map((word) => ({ ...word, score: 1 }));
        const layered = layerStep(new Uint8Array(prepared.preparedBytes), [words]);
        const text = layered?.texts[0];
        if (layered === undefined || text === undefined) throw new Error(`${set} ${stem}: the layer step failed`);
        const ranges = text.ocrWords ?? [];
        const byQuad = new Map(ranges.map((range) => [keyOf(range.quad), range]));
        if (ask({ type: "open", file: FILE, bytes: layered.bytes.slice().buffer, ocr: [ranges] }).type !== "opened") throw new Error(`${set} ${stem} did not open`);
        /** The ranges in our layer of the probe's words at `marked`. */
        const markedOf = (marked: readonly number[]) =>
          marked.flatMap((at) => {
            const word = words[at];
            const range = word === undefined ? undefined : byQuad.get(keyOf(word.quad));
            return range === undefined ? [] : [range];
          });
        for (const value of probe.values) {
          const marked = markedOf(value.marked);
          if (marked.length === 0) {
            unmapped++;
            continue;
          }
          const runs = runsOf(text, marked);
          for (const mode of MODES) count(tallies[mode], stem, refusalOf(editsOf(text, runs, mode)));
        }
        // Every value's runs at once, each run a mark of its own; runs of different values with only
        // white space between them are joined, which the app would keep as two marks.
        const all = runsOf(text, [...new Map(markedOf(probe.values.flatMap(({ marked }) => marked)).map((range) => [range.start, range])).values()]);
        if (all.length === 0) continue;
        for (const mode of MODES) count(atOnce[mode], stem, refusalOf(editsOf(text, all, mode)));
      }
      measures[set] = {
        ...Object.fromEntries(MODES.map((mode) => [mode, reported(tallies[mode])])),
        "every value of a page at once": Object.fromEntries(MODES.map((mode) => [mode, reported(atOnce[mode])])),
        "values with no word in the layer": unmapped,
      };
    }
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "measures.json"), `${JSON.stringify(measures, null, 1)}\n`);
  });
});
