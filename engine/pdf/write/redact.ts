import * as mupdf from "mupdf";
import type { Appearance, Edit, OcrRange, PageText, StretchPart, WrittenStandIn } from "../../model/document";
import type { Box, PageIndex, Quad } from "../../model/geometry";
import { rangeBoxes, rangeText } from "../../model/pageText";
import type { StandIn } from "../../model/standIns";
import { along, around, corners, dot, level, transform, type Point } from "../geometry";
import { centre, glyphsOf, inside, overlap, type PageGlyph } from "../glyphs";
import { READING_OPTIONS } from "../readingOptions";
import { naturalWidth, putReplacement, room, type ReplacementFont } from "../replace";
import { readText, withPage, type CharPlace } from "../text";
import { at, boxQuad, layerLetters, openPdf, paddedRegion, quadOverlaps, quadsOverlap, sub, WriteRefused, type OcrRemoval, type PageEdits, type Redaction, type StandInPlace, type StretchLines } from "./common";

// The label font is Helvetica in WinAnsiEncoding, which matches Latin-1 on these code points.
const inWinAnsi = (c: string) => {
  const code = c.charCodeAt(0);
  return c.length === 1 && ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff));
};

type PageReading = ReturnType<typeof readText>;

/**
 * A text edit's, or a stretch part's, box and ink band on each line. An edit whose letters are not
 * the page's at its offsets would remove other text and keep its own, so it is refused as lost (the
 * guard).
 */
function textAreas({ text, ink }: PageReading, edit: StretchPart): { box: Box; textArea: Box }[] {
  const fits = edit.end <= text.chars.length && rangeText(text, edit.start, edit.end) === edit.text;
  const boxes = fits ? rangeBoxes(text, edit.start, edit.end) : [];
  const bands = fits ? rangeBoxes(ink, edit.start, edit.end) : [];
  if (boxes.length === 0 || bands.length !== boxes.length) throw new WriteRefused("mark-lost", { page: edit.page });
  return boxes.map((box, line) => ({ box, textArea: bands[line] ?? box }));
}

/**
 * A text mark's box, trimmed above and below so that it covers none of the letters it leaves. On
 * lines set closer than their font's height, a line's full height reaches into the next line's
 * letters, and a box drawn over them would hide letters the file still holds. It is never trimmed
 * into the marked letters' own ink band: where their ink truly meets another line's, the check
 * still refuses.
 */
function trimmed({ box, textArea }: { box: Box; textArea: Box }, kept: readonly PageGlyph[]): Box {
  let { y0, y1 }: { y0: number; y1: number } = box;
  for (const { body } of kept) {
    const middle = (body.y0 + body.y1) / 2;
    // A letter on the marked line itself is beside the box, not above or below it.
    if (!overlap(box, body) || (middle > textArea.y0 && middle < textArea.y1)) continue;
    if (middle <= textArea.y0) y0 = Math.max(y0, body.y1);
    else y1 = Math.min(y1, body.y0);
  }
  return around([
    [box.x0, Math.min(y0, textArea.y0)],
    [box.x1, Math.max(y1, textArea.y1)],
  ]);
}

/** One page of a `standIn` edit, before its line boxes are trimmed. */
interface PartLines {
  readonly unit: number;
  readonly part: StretchPart;
  readonly lines: readonly { box: Box; textArea: Box }[];
}

/**
 * A page's redactions with each text mark's box trimmed clear of the letters no box removes, and
 * its stretches' line boxes trimmed the same way. A stretch's letters count as kept here: its stand-in
 * is written on its line, so no box may reach it.
 */
function trimmedOnPage(original: mupdf.Document, page: PageIndex, redactions: readonly Redaction[], fromText: ReadonlySet<Redaction>, parts: readonly PartLines[], ours: (glyph: PageGlyph) => boolean) {
  if (!redactions.some((redaction) => fromText.has(redaction)) && parts.length === 0) return { redactions: [...redactions], parts: [] };
  // Our layer's letters all go from the file (T34), so no box need stop short of them.
  const kept = withPage(original, page, (each) => glyphsOf(each, READING_OPTIONS)).filter(
    (glyph) => glyph.c.trim() !== "" && !ours(glyph) && !redactions.some(({ textArea }) => inside(textArea, centre(glyph.body))),
  );
  return {
    redactions: redactions.map((redaction) => (fromText.has(redaction) ? { ...redaction, box: trimmed(redaction, kept) } : redaction)),
    parts: parts.map((part) => ({ ...part, lines: part.lines.map((line) => ({ box: trimmed(line, kept), textArea: line.textArea })) })),
  };
}

/** A row of a stretch's characters on one line that no removal's box covers, measured along its line from its first character's origin. */
interface Run {
  readonly unit: number;
  readonly page: PageIndex;
  /** The stretch's line on the page the run starts on. */
  readonly line: number;
  readonly place: CharPlace;
  readonly width: number;
  /** The run's letters' ink, which says what is level with it. */
  readonly ink: Box;
}

// How far, in points, two runs' baselines may be apart and still be one baseline.
const SAME_BASELINE = 0.05;
// How far, in degrees, a line may be turned from a quarter turn and still be written as one.
const TURN_ALLOWED = 0.5;

/**
 * The runs of one part (step 3): its characters' rows on each line that no removal's box covers,
 * without white space at their ends. A character is covered when a box overlaps its ink or holds
 * its centre, the test the check uses. Two runs on one baseline with nothing between them are one.
 */
function runsOf({ text, ink, places }: PageReading, { unit, part }: PartLines, removals: readonly Box[]): Run[] {
  const runs: Run[] = [];
  let line = 0;
  let onLine = false;
  let row: number[] = [];
  let broken = false;
  const close = () => {
    const letters = row.filter((offset) => text.chars[offset]?.c.trim() !== "");
    row = [];
    const [first] = letters;
    const last = letters.at(-1);
    const place = first === undefined ? undefined : places[first];
    if (first === undefined || last === undefined || place === undefined) return;
    const span = Array.from({ length: last - first + 1 }, (_, at) => first + at);
    const boxes = span.flatMap((offset) => text.chars[offset]?.box ?? []);
    const inks = span.flatMap((offset) => ink.chars[offset]?.box ?? []);
    const previous = runs.at(-1);
    const normal: Point = [-place.direction[1], place.direction[0]];
    const sameBaseline = previous !== undefined && Math.abs(dot([place.origin[0] - previous.place.origin[0], place.origin[1] - previous.place.origin[1]], normal)) <= SAME_BASELINE;
    const from = previous !== undefined && sameBaseline && !broken ? previous : undefined;
    const start = from?.place ?? place;
    const width = Math.max(from?.width ?? 0, ...boxes.map((box) => along(box, start.origin, start.direction)[1]));
    const inkBox = around([...(from === undefined ? [] : corners(from.ink)), ...inks.flatMap(corners)]);
    if (from === undefined) runs.push({ unit, page: part.page, line, place, width, ink: inkBox });
    else runs[runs.length - 1] = { ...from, width, ink: inkBox };
    broken = false;
  };
  for (let offset = part.start; offset < part.end; offset++) {
    const box = text.chars[offset]?.box;
    const band = ink.chars[offset]?.box;
    if (box === undefined || band === undefined) {
      close();
      // Lines are counted as `rangeBoxes` counts them: a line ends once it has a character.
      if (onLine) line++;
      onLine = false;
      continue;
    }
    onLine = true;
    if (removals.some((removal) => overlap(removal, band) || inside(removal, centre(box)))) {
      close();
      broken = true;
      continue;
    }
    row.push(offset);
  }
  close();
  return runs;
}

/** The turn of a line away from the nearest quarter turn, in degrees. */
function offQuarter([x, y]: Point): number {
  const degrees = (Math.atan2(y, x) * 180) / Math.PI;
  return Math.abs(degrees - Math.round(degrees / 90) * 90);
}

/** The box a stand-in written `width` wide at the run's start is drawn in, as tall as the run's line box across its line (D5). */
function drawnBox({ place }: Run, width: number, lineBox: Box): Box {
  const [ox, oy] = place.origin;
  const [dx, dy] = place.direction;
  const end: Point = [ox + dx * width, oy + dy * width];
  // A line that runs along the page's x axis spans the line box's height; one along its y axis, its width.
  if (Math.abs(dx) >= Math.abs(dy)) return around([[ox, lineBox.y0], [end[0], lineBox.y1]]);
  return around([[lineBox.x0, oy], [lineBox.x1, end[1]]]);
}

// The font stand-ins are written in: Helvetica, not embedded, with the widths labels are fitted by.
const standInAdvance = (c: string) => HELVETICA_WIDTHS[c] ?? 600;

/** A page's removals and its parts of `standIn` edits, their boxes trimmed. */
interface PageLines {
  readonly redactions: readonly Redaction[];
  readonly parts: readonly PartLines[];
}

/**
 * D21: a run whose line is turned off a quarter turn, which MuPDF's deletion cannot follow, or whose
 * first letter has no origin, refuses the file before anything is written.
 */
function refuseUnwritable(runs: readonly Run[], byPage: ReadonlyMap<PageIndex, PageLines>): void {
  const unwritable = runs.find((run) => offQuarter(run.place.direction) > TURN_ALLOWED || !run.place.origin.every(Number.isFinite));
  if (unwritable === undefined) return;
  const lineBox = byPage.get(unwritable.page)?.parts.find((part) => part.unit === unwritable.unit)?.lines[unwritable.line]?.box;
  throw new WriteRefused("stand-in-missing", { page: unwritable.page, ...(lineBox === undefined ? {} : { boxes: [lineBox] }) });
}

/** Each stretch's widest run of all its parts; the first of equal ones. */
function widestRuns(runs: readonly Run[]): Map<number, Run> {
  const widest = new Map<number, Run>();
  for (const run of runs) if (run.width > (widest.get(run.unit)?.width ?? -1)) widest.set(run.unit, run);
  return widest;
}

/**
 * How far along its line from `run`'s start the first thing ahead of it is: a kept letter whose ink
 * is level with the run's, a removal's box, or the next stand-in's run. Undefined with none.
 */
function nextAhead(run: Run, reading: PageReading, { redactions, parts }: PageLines, widest: ReadonlyMap<number, Run>): number | undefined {
  const { origin, direction } = run.place;
  const ahead = (box: Box) => {
    const [start] = along(box, origin, direction);
    return level(box, run.ink, direction) && start > 0 ? [start] : [];
  };
  const deleted = (offset: number) => parts.some(({ part }) => offset >= part.start && offset < part.end);
  const removed = (box: Box) => redactions.some(({ textArea }) => overlap(textArea, box) || inside(textArea, centre(box)));
  const keptInk = reading.ink.chars.flatMap((char, offset) => (char.box === undefined || char.c.trim() === "" || deleted(offset) || removed(char.box) ? [] : [char.box]));
  // The next stand-in's space starts where its run starts.
  const nextRuns = [...widest.values()].flatMap((each) =>
    each !== run && each.page === run.page && level(each.ink, run.ink, direction) ? [dot([each.place.origin[0] - origin[0], each.place.origin[1] - origin[1]], direction)].filter((start) => start > 0) : [],
  );
  const next = Math.min(...keptInk.flatMap(ahead), ...redactions.flatMap(({ box }) => ahead(box)), ...nextRuns);
  return Number.isFinite(next) ? next : undefined;
}

/**
 * Where each stretch's stand-in is written (steps 3 and 4): once, at the start of its widest run of
 * all its parts, with the room up to the first thing ahead of it on its line, or to the page's edge.
 * A stretch with no run writes none.
 */
function placesOf(original: mupdf.Document, readings: ReadonlyMap<PageIndex, PageReading>, byPage: ReadonlyMap<PageIndex, PageLines>, units: readonly StandIn[]) {
  const runs = [...byPage].flatMap(([page, { redactions, parts }]) => {
    const reading = readings.get(page);
    return reading === undefined ? [] : parts.flatMap((part) => runsOf(reading, part, redactions.map(({ box }) => box)));
  });
  refuseUnwritable(runs, byPage);
  const widest = widestRuns(runs);
  const places = new Map<number, StandInPlace>();
  for (const [unit, run] of widest) {
    const lines = byPage.get(run.page);
    const reading = readings.get(run.page);
    const lineBox = lines?.parts.find((part) => part.unit === unit)?.lines[run.line]?.box;
    const standIn = units[unit];
    // A stretch with a run always takes its stand-in; with nowhere to write it, the file is refused.
    if (lines === undefined || reading === undefined || lineBox === undefined || standIn === undefined) throw new WriteRefused("stand-in-missing", { page: run.page });
    const { origin, direction, size } = run.place;
    const [x0, y0, x1, y1] = withPage(original, run.page, (page) => page.getBounds());
    const [, edge] = along(around([[x0, y0], [x1, y1]]), origin, direction);
    const width = room(run.width, nextAhead(run, reading, lines, widest), edge, size);
    const written = Math.min(width, naturalWidth(standInAdvance, standIn, size));
    places.set(unit, { at: origin, line: run.line, room: width, box: drawnBox(run, written, lineBox) });
  }
  return { places, pageOf: new Map([...widest].map(([unit, run]) => [unit, run.page])) };
}

/** The edits by page, before boxes are trimmed: each removal's areas, and each part of a `standIn` edit with its lines; `units` are the stand-ins, by edit. */
function collected(original: mupdf.Document, edits: readonly Edit[], ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>) {
  const readings = new Map<PageIndex, PageReading>();
  const reading = (page: PageIndex) => {
    if (page >= original.countPages()) throw new WriteRefused("apply-failed");
    const read = readings.get(page) ?? withPage(original, page, readText);
    readings.set(page, read);
    return read;
  };
  const standIns = edits.flatMap((edit) => (edit.kind === "standIn" ? [edit] : []));
  const units = standIns.map(({ standIn }) => standIn);
  const parts = standIns.flatMap((edit, unit) => edit.parts.map((part): PartLines => ({ unit, part, lines: textAreas(reading(part.page), part) })));
  const removals = edits.flatMap((edit) => (edit.kind === "standIn" ? [] : [{ edit, ...removalOf(original, edit, reading, ocr.get(edit.page) ?? []) }]));
  const flat = removals.flatMap(({ edit, redactions }) => redactions.map((redaction) => ({ edit, redaction })));
  const fromText = new Set(flat.flatMap(({ edit, redaction }) => (edit.kind === "text" ? [redaction] : [])));
  const redactionsOf = new Map([...Map.groupBy(flat, ({ edit }) => edit.page)].map(([page, each]) => [page, each.map(({ redaction }) => redaction)]));
  const ocrOf = new Map([...Map.groupBy(removals, ({ edit }) => edit.page)].map(([page, each]) => [page, each.flatMap(({ words }) => words)]));
  return { redactionsOf, ocrOf, partsOf: Map.groupBy(parts, ({ part }) => part.page), readings, reading, fromText, units };
}

/** Whether `offset` of a page's text is a letter of one of our layer's words. */
const inWords = (ranges: readonly OcrRange[], offset: number) => ranges.some(({ start, end }) => offset >= start && offset < end);

/**
 * The parts of a text edit, by offsets, that lie on no word of our layer: each run of its other
 * characters, white space at its ends left out. Today's rules write them.
 */
function typedRuns(text: PageText, edit: Extract<Edit, { kind: "text" }>, ranges: readonly OcrRange[]): Extract<Edit, { kind: "text" }>[] {
  const runs: Extract<Edit, { kind: "text" }>[] = [];
  let from: number | undefined;
  const close = (to: number) => {
    if (from === undefined) return;
    let [start, end] = [from, to];
    from = undefined;
    while (start < end && (text.chars[start]?.c.trim() ?? "") === "") start++;
    while (end > start && (text.chars[end - 1]?.c.trim() ?? "") === "") end--;
    if (start < end) runs.push({ ...edit, start, end, text: rangeText(text, start, end) });
  };
  for (let offset = edit.start; offset < edit.end; offset++) {
    if (inWords(ranges, offset)) close(offset);
    else from ??= offset;
  }
  close(edit.end);
  return runs;
}

/**
 * A text edit's letters on our layer's words (T26), one removal a word it touches: an area for
 * each of its letters there, and the word's padded region from its stored quad.
 */
function ocrRemovalsOf({ ink }: PageReading, edit: Extract<Edit, { kind: "text" }>, ranges: readonly OcrRange[], printed: string): OcrRemoval[] {
  return ranges
    .filter(({ start, end }) => start < edit.end && end > edit.start)
    .map(({ start, end, quad }) => {
      const region = paddedRegion(quad);
      if (region === undefined) throw new WriteRefused("apply-failed");
      const letters = ink.chars.slice(Math.max(start, edit.start), Math.min(end, edit.end)).flatMap((char) => (char.box === undefined || char.c.trim() === "" ? [] : [char.box]));
      return { letters, slices: region.slices, word: quad, quad: region.quad, printed };
    });
}

/**
 * A removal's redactions: one per line of a text edit, read on the page, or a box edit's box; each
 * with its label. A text edit's letters on our layer's words are removed as T26 says instead.
 */
function removalOf(
  original: mupdf.Document,
  edit: Exclude<Edit, { kind: "standIn" }>,
  reading: (page: PageIndex) => PageReading,
  ranges: readonly OcrRange[],
): { redactions: Redaction[]; words: OcrRemoval[] } {
  if (edit.page >= original.countPages()) throw new WriteRefused("apply-failed");
  const printed = `[${[...edit.label.toUpperCase()].map((c) => (inWinAnsi(c) ? c : "?")).join("")}]`;
  if (edit.kind === "box") return { redactions: [{ box: edit.box, textArea: edit.box, printed }], words: [] };
  const read = reading(edit.page);
  // The guard, over the whole edit, before it is split.
  const touches = ranges.some(({ start, end }) => start < edit.end && end > edit.start);
  if (!touches) return { redactions: textAreas(read, edit).map((area) => ({ ...area, printed })), words: [] };
  if (edit.end > read.text.chars.length || rangeText(read.text, edit.start, edit.end) !== edit.text) throw new WriteRefused("mark-lost", { page: edit.page });
  return {
    redactions: typedRuns(read.text, edit, ranges).flatMap((run) => textAreas(read, run).map((area) => ({ ...area, printed }))),
    words: ocrRemovalsOf(read, edit, ranges, printed),
  };
}

/** The boxes of every character of our layer on a page: each word's letters and the space the layer writes after it (T23). */
function layerAreas(text: PageText, ranges: readonly OcrRange[]): Box[] {
  return ranges.flatMap(({ start, end }) => {
    const after = text.chars[end];
    const space = after?.box !== undefined && after.c.trim() === "" ? [after.box] : [];
    return [...text.chars.slice(start, end).flatMap((char) => (char.box === undefined ? [] : [char.box])), ...space];
  });
}

/**
 * Each page's removals and stretches: text edits turned into one box per line from the original's
 * own text, box edits as they are, each `standIn` edit's parts into line boxes, ink bands and, on
 * the page of its widest run, where its stand-in is written; and each page's letters on our OCR
 * layer (`ocr`, the stored ranges by page): the marked ones as T26 says, and all of them to be taken
 * out (T34) unless `hadLayer` (T33).
 */
export function editsByPage(original: mupdf.Document, edits: readonly Edit[], ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>, hadLayer: boolean): Map<PageIndex, PageEdits> {
  const { redactionsOf, ocrOf, partsOf, readings, reading, fromText, units } = collected(original, edits, ocr);
  const layered = [...ocr].filter(([, ranges]) => ranges.length > 0).map(([page]) => page);
  const trimmedByPage = new Map<PageIndex, PageLines>();
  for (const page of new Set([...redactionsOf.keys(), ...partsOf.keys()])) {
    const ours = layerLetters(reading(page).text, ocr.get(page) ?? []);
    const { redactions, parts } = trimmedOnPage(original, page, redactionsOf.get(page) ?? [], fromText, partsOf.get(page) ?? [], ours);
    trimmedByPage.set(page, { redactions: typesInTheClear(redactions, ocrOf.get(page) ?? []), parts });
  }
  for (const [page, ranges] of ocr) {
    const { length } = reading(page).text.chars;
    // Ranges that do not fit the page's text are not this working copy's: the layer could not be found.
    if (ranges.some(({ start, end }) => start >= end || end > length)) throw new WriteRefused("apply-failed");
  }
  const { places, pageOf } = placesOf(original, readings, trimmedByPage, units);
  const byPage = new Map<PageIndex, PageEdits>();
  for (const page of new Set([...trimmedByPage.keys(), ...ocrOf.keys(), ...layered])) {
    const { redactions, parts } = trimmedByPage.get(page) ?? { redactions: [], parts: [] };
    const stretches = parts.map(({ unit, lines }): StretchLines => {
      const place = pageOf.get(unit) === page ? places.get(unit) : undefined;
      const standIn = units[unit];
      if (standIn === undefined) throw new WriteRefused("apply-failed");
      return { standIn, lineBoxes: lines.map(({ box }) => box), inkBands: lines.map(({ textArea }) => textArea), ...(place === undefined ? {} : { place }) };
    });
    const ranges = ocr.get(page) ?? [];
    // When the original had another program's layer, ours stays without the marked words (T33).
    const layer = hadLayer || ranges.length === 0 ? [] : layerAreas(reading(page).text, ranges);
    byPage.set(page, { redactions, stretches, ocr: wordTypesInTheClear(ocrOf.get(page) ?? [], redactions), layer });
  }
  return byPage;
}

// Helvetica advance widths (AFM, 1/1000 em) for fitting a label into its box; others count as 600.
const HELVETICA_WIDTHS: Readonly<Record<string, number>> = {
  ...Object.fromEntries([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((c, i) =>
    [c, [667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611][i] ?? 600])),
  ...Object.fromEntries([..."0123456789"].map((c) => [c, 556])),
  " ": 278, "[": 278, "]": 278, "-": 333, "_": 556, ".": 278,
};

/** Where a box's type is printed: the letters' size, their left end and baseline, and how far they run. */
function typePlace(box: Box, printed: string) {
  const em = [...printed].reduce((sum, c) => sum + (HELVETICA_WIDTHS[c] ?? 600), 0) / 1000;
  const size = Math.min((box.y1 - box.y0) * 0.7, ((box.x1 - box.x0) * 0.9) / em);
  return { size, x: (box.x0 + box.x1 - em * size) / 2, baseline: (box.y0 + box.y1) / 2 + size * 0.35, width: em * size };
}

// How far Helvetica's brackets, which every type has, reach above and below the baseline, as a
// share of the letters' size. The centre of a letter's font box, where the check reads it, is between.
const INK_ABOVE = 0.74;
const INK_BELOW = 0.2;

/**
 * A page's redactions, each without its type where another box lies over the letters the type
 * would print. Marks may overlap: a type printed there would be painted over by the other box, or
 * be text under it, which the check refuses.
 */
function typesInTheClear(redactions: readonly Redaction[], words: readonly OcrRemoval[]): Redaction[] {
  return redactions.map((redaction) => {
    const { size, x, baseline, width } = typePlace(redaction.box, redaction.printed);
    const letters = around([
      [x, baseline - size * INK_ABOVE],
      [x + width, baseline + size * INK_BELOW],
    ]);
    const covered = redactions.some((other) => other !== redaction && overlap(other.box, letters)) || words.some(({ quad }) => quadOverlaps(quad, letters));
    return covered ? { ...redaction, printed: "" } : redaction;
  });
}


/**
 * Where the type of a box over a word of our layer is printed (author, 15 December 2026): along
 * its line, centred in the box, at the size `typePlace` would give an upright box as long as the
 * word and as high as it. `along` and `down` are unit vectors in page space; `start` is where the
 * baseline starts; `letters` is the area the type's letters reach.
 */
function leaningType({ word, printed }: OcrRemoval) {
  const [start, end, , lowerStart] = word;
  const length = Math.hypot(...sub(end, start));
  const height = Math.hypot(...sub(lowerStart, start));
  const along: Point = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
  const down: Point = [(lowerStart[0] - start[0]) / height, (lowerStart[1] - start[1]) / height];
  const em = [...printed].reduce((sum, c) => sum + (HELVETICA_WIDTHS[c] ?? 600), 0) / 1000;
  const size = Math.min(height * 0.7, (length * 0.9) / em);
  const width = em * size;
  // The word's middle is the padded box's middle too, as it is grown evenly.
  const middle = at(start, along, length / 2, down, height / 2);
  const baseline = at(middle, along, -width / 2, down, size * 0.35);
  const letters: Quad = [at(baseline, along, 0, down, -size * INK_ABOVE), at(baseline, along, width, down, -size * INK_ABOVE), at(baseline, along, width, down, size * INK_BELOW), at(baseline, along, 0, down, size * INK_BELOW)];
  return { size, along, down, baseline, letters };
}

/** The boxes over words of our layer, each without its type where another box lies over the letters the type would print, as `typesInTheClear` says. */
function wordTypesInTheClear(words: readonly OcrRemoval[], redactions: readonly Redaction[]): OcrRemoval[] {
  return words.map((word) => {
    if (word.printed === "") return word;
    const { letters } = leaningType(word);
    const covered = redactions.some(({ box }) => quadsOverlap(boxQuad(box), letters)) || words.some((other) => other !== word && quadsOverlap(other.quad, letters));
    return covered ? { ...word, printed: "" } : word;
  });
}

// A hex string: the stream's text is stored as UTF-8, so a literal string would garble any byte above 0x7f.
const pdfString = (text: string) => `<${[...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("")}>`;

function rgb(colour: string): [number, number, number] {
  const value = Number.parseInt(colour.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** A path round a four-cornered area, filled. */
const quadPath = (quad: Quad) => `${quad.map(([x, y], index) => `${x.toFixed(3)} ${y.toFixed(3)} ${index === 0 ? "m" : "l"}`).join(" ")} h f\n`;

/** The content that draws our boxes and their types, in page space through the inverse of the page transform; the boxes over marked words of our layer lean with their lines. */
function boxesContent(page: mupdf.PDFPage, redactions: readonly Redaction[], words: readonly OcrRemoval[], appearance: Appearance): string {
  const [r, g, b] = rgb(appearance.colour);
  const fill = `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`;
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? "0 g" : "1 g";
  const inverse = mupdf.Matrix.invert(page.getTransform());
  let content = `q ${inverse.map((n) => n.toFixed(6)).join(" ")} cm ${fill}\n`;
  for (const { box, printed } of redactions) {
    content += `${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0} re f\n`;
    if (!appearance.label || printed === "") continue;
    const { size, x, baseline } = typePlace(box, printed);
    content += `BT ${ink} /RedactLabel ${size.toFixed(3)} Tf 1 0 0 -1 ${x.toFixed(3)} ${baseline.toFixed(3)} Tm ${pdfString(printed)} Tj ET ${fill}\n`;
  }
  for (const word of words) {
    content += quadPath(word.quad);
    if (!appearance.label || word.printed === "") continue;
    const { size, along, down, baseline } = leaningType(word);
    // The letters run along the line, and up is against `down`, in page space.
    const matrix = [along[0], along[1], -down[0], -down[1], baseline[0], baseline[1]].map((n) => n.toFixed(6)).join(" ");
    content += `BT ${ink} /RedactLabel ${size.toFixed(3)} Tf ${matrix} Tm ${pdfString(word.printed)} Tj ET ${fill}\n`;
  }
  content += "Q\n";
  return content;
}

/** Our own boxes and labels, drawn after the page's content, which is wrapped so its state cannot move them. */
function drawBoxes(document: mupdf.PDFDocument, page: mupdf.PDFPage, redactions: readonly Redaction[], words: readonly OcrRemoval[], appearance: Appearance) {
  const content = boxesContent(page, redactions, words, appearance);
  const pageObject = page.getObject();
  if (appearance.label) {
    let resources = pageObject.getInheritable("Resources");
    if (resources.isNull()) {
      resources = document.newDictionary();
      pageObject.put("Resources", resources);
    }
    let fonts = resources.get("Font");
    if (fonts.isNull()) {
      fonts = document.newDictionary();
      resources.put("Font", fonts);
    }
    const font = document.newDictionary();
    font.put("Type", document.newName("Font"));
    font.put("Subtype", document.newName("Type1"));
    font.put("BaseFont", document.newName("Helvetica"));
    font.put("Encoding", document.newName("WinAnsiEncoding"));
    fonts.put("RedactLabel", document.addObject(font));
  }
  // Wrap the existing content in q/Q so a graphics state it leaves set cannot move our boxes.
  const contents = document.newArray();
  contents.push(document.addStream("q\n", {}));
  const existing = pageObject.get("Contents");
  if (existing.isArray()) {
    for (let i = 0; i < existing.length; i++) contents.push(existing.get(i));
  } else if (!existing.isNull()) {
    contents.push(existing);
  }
  contents.push(document.addStream(`Q\n${content}`, {}));
  pageObject.put("Contents", contents);
}

/** One Helvetica font dictionary for every stand-in of a document, not embedded, with the widths the room is measured with (D8). */
function standInFont(document: mupdf.PDFDocument): ReplacementFont {
  const codes = Array.from({ length: 95 }, (_, at) => String.fromCharCode(32 + at));
  const object = document.addObject({
    Type: "Font",
    Subtype: "Type1",
    BaseFont: "Helvetica",
    Encoding: "WinAnsiEncoding",
    FirstChar: 32,
    LastChar: 126,
    Widths: codes.map(standInAdvance),
  });
  return { object, advance: standInAdvance };
}

/** The boxes on a page that images and image masks are drawn over. An image that cannot be placed stops the write. */
function imageBoxes(page: mupdf.Page): Box[] {
  const boxes: Box[] = [];
  // A throw inside MuPDF's callback could leave it half run, so a failure is only noted there.
  let failed = false;
  const place = (_image: mupdf.Image, ctm: mupdf.Matrix) => {
    try {
      boxes.push(around(([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map((corner) => transform(ctm, corner))));
    } catch {
      failed = true;
    }
  };
  const device = new mupdf.Device({ fillImage: place, fillImageMask: place, clipImageMask: place });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  if (failed) throw new WriteRefused("apply-failed");
  return boxes;
}

// MuPDF's text removal that takes only text not drawn: render mode 3, or no opacity. Our layer is
// such text, and a stand-in written inside it is drawn, so this pass takes the one and keeps the
// other (Q10, way 3). MuPDF.js names no constant for it.
const REDACT_TEXT_REMOVE_INVISIBLE = 2;

/** A Redact annotation over `area`. */
function markArea(page: mupdf.PDFPage, area: Box): mupdf.PDFAnnotation {
  const made = page.createAnnotation("Redact");
  made.setRect([area.x0, area.y0, area.x1, area.y1]);
  return made;
}

/**
 * The text pass: every removal's text area, every marked letter of our layer, and each stretch's ink
 * bands in one pass, in which MuPDF writes each stand-in (patch 0006). The stand-ins it wrote.
 */
function textPass(document: mupdf.PDFDocument, page: mupdf.PDFPage, index: PageIndex, { redactions, stretches, ocr }: PageEdits, font: () => ReplacementFont): WrittenStandIn[] {
  if (redactions.length === 0 && stretches.length === 0 && ocr.length === 0) return [];
  const written: WrittenStandIn[] = [];
  for (const { textArea } of redactions) markArea(page, textArea);
  for (const { letters } of ocr) for (const letter of letters) markArea(page, letter);
  for (const { standIn, inkBands, place } of stretches) {
    inkBands.forEach((band, line) => {
      const made = markArea(page, band);
      if (place?.line !== line) return;
      putReplacement(document, page, made, { text: standIn, font: font(), at: place.at, width: place.room });
      written.push({ page: index, box: place.box, standIn });
    });
  }
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  return written;
}

/**
 * Takes our layer out (T34), after the other text passes, so a stand-in written inside it is
 * already drawn: one annotation holds an area a character, as quad points, which MuPDF takes each as
 * an area of its own, and only text not drawn goes.
 */
function takeLayerOut(page: mupdf.PDFPage, layer: readonly Box[]): void {
  if (layer.length === 0) return;
  page.createAnnotation("Redact").setQuadPoints(layer.map(({ x0, y0, x1, y1 }): mupdf.Quad => [x0, y0, x1, y0, x0, y1, x1, y1]));
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, REDACT_TEXT_REMOVE_INVISIBLE);
}

/** One page's passes (steps 5 to 8): the stand-ins written on it, with the font it is given once a stand-in needs one. */
function writePage(document: mupdf.PDFDocument, index: PageIndex, edits: PageEdits, appearance: Appearance, font: () => ReplacementFont): WrittenStandIn[] {
  const { redactions, stretches, ocr, layer } = edits;
  const page = document.loadPage(index);
  let written: WrittenStandIn[];
  try {
    const apply = (areas: readonly Box[], image: number, text: number) => {
      if (areas.length === 0) return;
      for (const area of areas) markArea(page, area);
      page.applyRedactions(false, image, mupdf.PDFPage.REDACT_LINE_ART_NONE, text);
    };
    written = textPass(document, page, index, edits, font);
    if (redactions.length > 0) {
      for (const { box } of redactions) markArea(page, box);
      page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_NONE);
    }
    // The padded regions of marked words of our layer, as pixel-only regions (T26, T29).
    apply(ocr.flatMap(({ slices }) => slices), mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_TEXT_NONE);
    // Images under a stretch are blanked; no drawing or text is touched, so the stand-ins stay.
    const images = stretches.length > 0 ? imageBoxes(page) : [];
    apply(stretches.flatMap(({ lineBoxes }) => lineBoxes).filter((box) => images.some((image) => overlap(image, box))), mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_TEXT_NONE);
    takeLayerOut(page, layer);
    // Applying takes the Redact annotations out of /Annots but leaves the empty array, which
    // the working copy never had and the outside checker's structure check rejects.
    const annotations = page.getObject().get("Annots");
    if (annotations.isArray() && annotations.length === 0) page.getObject().delete("Annots");
    if (redactions.length > 0 || ocr.length > 0) drawBoxes(document, page, redactions, ocr, appearance);
  } finally {
    page.destroy();
  }
  return written;
}

/**
 * Writes the file: on each page, deletes the text of every removal and stretch in one pass, in which
 * MuPDF writes each stand-in where it drops its run's first character (patch 0006); blanks images and
 * removes wholly covered drawings under the removals' boxes; blanks images under the stretches' line
 * boxes; and draws the removals' boxes and labels. A page with no stretch is written exactly as Redact
 * wrote it before stand-ins.
 */
export function redact(bytes: Uint8Array, byPage: ReadonlyMap<PageIndex, PageEdits>, appearance: Appearance): { bytes: Uint8Array<ArrayBuffer>; written: WrittenStandIn[] } {
  const document = openPdf(bytes);
  try {
    let made: ReplacementFont | undefined;
    const font = () => (made ??= standInFont(document));
    const written = [...byPage].flatMap(([index, edits]) => writePage(document, index, edits, appearance, font));
    const trailer = document.getTrailer();
    trailer.delete("Info");
    trailer.get("Root").delete("Metadata");
    for (let index = 0; index < document.countPages(); index++) {
      document.findPage(index).delete("Metadata");
    }
    // A full rewrite: one revision, and garbage collection drops every object nothing refers to.
    // Without encryption, which MuPDF would otherwise keep from the original, lock and all.
    const saved = document.saveToBuffer("garbage=4,compress,encrypt=none").asUint8Array();
    const copy = new Uint8Array(saved.length);
    copy.set(saved);
    return { bytes: copy, written };
  } finally {
    document.destroy();
  }
}
