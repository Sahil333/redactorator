// MEASUREMENT ONLY (branch claude/affectionate-sammet-11cba6, not for merging): why a Pseudonymise is
// refused on scans. The same pages, values and calls as refusals.test.ts, with the check's probe
// (`check.ts:setStandInProbe`) recording what each clause of rule 4 saw, value by value; for the
// refused ones, the page drawn before and after writing. Everything goes to CAUSES_OUT, outside the
// repository.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import * as mupdf from "mupdf";
import { describe, test } from "vitest";
import type { Edit, OcrRange, PageText } from "../../engine/model/document";
import { isPageIndex, type Box, type Quad } from "../../engine/model/geometry";
import { rangeText } from "../../engine/model/pageText";
import { isStandIn } from "../../engine/model/standIns";
import { layerStep } from "../../engine/ocr/layer";
import { handle } from "../../engine/pdf/handler";
import { setSend } from "../../engine/pdf/messages";
import type { PdfReply } from "../../engine/pdf-protocol/messages";
import { setStandInProbe, type StandInSeen } from "../../engine/pdf/write/check";
import { paddedRegion } from "../../engine/pdf/write/common";
import type { PageGlyph } from "../../engine/pdf/glyphs";

const data = process.env.REDACTORATOR_DATA ?? join(homedir(), "redactorator-data", "phase-6");
const ocrData = join(data, "ocr");
const out = process.env.CAUSES_OUT ?? "";
const SETS = (process.env.CAUSES_SETS ?? "s1-t0,s1-t2,s1-t5,s2-phone").split(",");
const POINTS_A_PIXEL = 72 / 300;
const QUARTER = 4;
const SCALE = 3;

type Word = { text: string; quad: Quad; line: number };
type ProbePage = { size: [number, number]; words: Word[]; values: { marked: number[]; kind?: string; id?: string }[] };

function probePage(raw: any): ProbePage {
  const quad = (q: [number, number][]): Quad => q.map(([x, y]) => [x * POINTS_A_PIXEL, y * POINTS_A_PIXEL]) as unknown as Quad;
  return { size: raw.size, words: raw.words.map((w: any) => ({ text: w.text, quad: quad(w.quad), line: w.line })), values: raw.values };
}

function sampled(set: string): string[] {
  const results = join(ocrData, "probe8", "results");
  const pages = new Set<string>();
  for (const name of readdirSync(results).filter((each) => new RegExp(`^${set}-\\d+\\.jsonl$`).test(each))) {
    for (const line of readFileSync(join(results, name), "utf8").split("\n")) {
      if (line.trim() === "") continue;
      const record = JSON.parse(line);
      if (record && "combo" in record && typeof record.page === "string") pages.add(record.page);
    }
  }
  return [...pages].toSorted();
}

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

function runsOf(text: PageText, ranges: readonly OcrRange[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const { start, end } of ranges.toSorted((a, b) => a.start - b.start)) {
    const last = runs.at(-1);
    if (last !== undefined && start >= last[1] && rangeText(text, last[1], start) === "") last[1] = Math.max(last[1], end);
    else if (last === undefined || start >= last[1]) runs.push([start, end]);
  }
  return runs;
}

// Geometry, in points.
type P = readonly [number, number];
const centre = (b: Box): P => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
const boxQuad = (b: Box): Quad => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
/** Signed distance of a point inside a convex quad to its nearest side: positive inside, negative outside (by the worst side). */
function margin(quad: Quad, [x, y]: P): number {
  const area = quad.reduce((sum, [ax, ay], i) => {
    const [bx, by] = quad[(i + 1) % 4]!;
    return sum + ax * by - bx * ay;
  }, 0);
  const sign = area > 0 ? 1 : -1;
  return Math.min(
    ...quad.map(([ax, ay], i) => {
      const [bx, by] = quad[(i + 1) % 4]!;
      const len = Math.hypot(bx - ax, by - ay);
      return (sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax))) / len;
    }),
  );
}
/** How deep two convex quads overlap, by the separating axes, in points: positive overlapping. */
function depth(a: Quad, b: Quad): number {
  const axes = [a, b].flatMap((q) =>
    q.map(([ax, ay], i) => {
      const [bx, by] = q[(i + 1) % 4]!;
      const len = Math.hypot(bx - ax, by - ay);
      return [(ay - by) / len, (bx - ax) / len] as P;
    }),
  );
  return Math.min(
    ...axes.map(([nx, ny]) => {
      const pa = a.map(([x, y]) => x * nx + y * ny);
      const pb = b.map(([x, y]) => x * nx + y * ny);
      return Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    }),
  );
}
const boxDepth = (a: Box, b: Box) => Math.min(Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const insideMargin = (b: Box, [x, y]: P) => Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y);
/** A point's place in a stand-in's leaning box: along its line from its start and up from its baseline, in points. */
function placeIn(quad: Quad, [x, y]: P) {
  const [a, b, , d] = quad;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along: P = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const up: P = [a[0] - d[0], a[1] - d[1]];
  const size = Math.hypot(...up);
  const upUnit: P = [up[0] / size, up[1] / size];
  // The baseline is 0.25 of the size above the lower edge.
  const base: P = [d[0] + upUnit[0] * 0.25 * size, d[1] + upUnit[1] * 0.25 * size];
  return { s: (x - base[0]) * along[0] + (y - base[1]) * along[1], t: (x - base[0]) * upUnit[0] + (y - base[1]) * upUnit[1], length: len, size };
}
const tiltOf = (quad: Quad) => (Math.atan2(quad[1][1] - quad[0][1], quad[1][0] - quad[0][0]) * 180) / Math.PI;
const r2 = (n: number) => Math.round(n * 100) / 100;
const rb = (b: Box) => [r2(b.x0), r2(b.y0), r2(b.x1), r2(b.y1)];
const rq = (q: Quad) => q.map(([x, y]) => [r2(x), r2(y)]);
const HELVETICA: Record<string, number> = { P: 667, E: 667, R: 722, S: 667, O: 778, N: 722, _: 556 };
const natural = (s: string, size: number) => ([...s].reduce((sum, c) => sum + (HELVETICA[c] ?? 556), 0) / 1000) * size;

/** The gap, in points along the line, between the value's words and the nearest word before and after on the same line. */
function gaps(words: readonly Word[], marked: readonly number[]) {
  const mine = marked.map((at) => words[at]!).filter(Boolean);
  const line = mine[0]?.line;
  const [first] = mine;
  if (first === undefined) return {};
  const dir: P = (() => {
    const [a, b] = first.quad;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  })();
  const proj = (q: Quad) => q.map(([x, y]) => x * dir[0] + y * dir[1]);
  const start = Math.min(...mine.flatMap((w) => proj(w.quad)));
  const end = Math.max(...mine.flatMap((w) => proj(w.quad)));
  const others = words.filter((w, i) => w.line === line && !marked.includes(i));
  const before = others.map((w) => start - Math.max(...proj(w.quad))).filter((g) => g > -2);
  const after = others.map((w) => Math.min(...proj(w.quad)) - end).filter((g) => g > -2);
  return { before: before.length ? r2(Math.min(...before)) : null, after: after.length ? r2(Math.min(...after)) : null, valueLength: r2(end - start) };
}

function render(document: mupdf.Document, page: number, file: string) {
  const loaded = document.loadPage(page);
  try {
    const pixmap = loaded.toPixmap(mupdf.Matrix.scale(SCALE, SCALE), mupdf.ColorSpace.DeviceRGB, false, true);
    writeFileSync(file, pixmap.asPNG());
    pixmap.destroy();
  } finally {
    loaded.destroy();
  }
}

const glyphOut = (g: PageGlyph) => ({ c: g.c, box: rb(g.box), body: rb(g.body), origin: [r2(g.origin[0]), r2(g.origin[1])] });

describe.runIf(process.env.PARITY !== undefined && out !== "")("why Pseudonymise is refused on the probes' scans", () => {
  test("each value in each mode, with what rule 4 saw", { timeout: 6 * 60 * 60 * 1000 }, async () => {
    const page = 0;
    if (!isPageIndex(page)) throw new Error("Not a page");
    mkdirSync(join(out, "render"), { recursive: true });
    setFlagsFromString("--expose-gc");
    const collect: unknown = runInNewContext("gc");
    for (const set of SETS) {
      const records = join(out, `${set}.jsonl`);
      writeFileSync(records, "");
      const only = process.env.CAUSES_STEMS?.split(",");
      for (const stem of sampled(set).slice(0, Number(process.env.CAUSES_LIMIT ?? 100000)).filter((each) => only === undefined || only.includes(`${set}/${each}`))) {
        if (typeof collect === "function") collect();
        await new Promise((resolve) => setImmediate(resolve));
        const raw = JSON.parse(readFileSync(join(ocrData, "probe7", set, `${stem}.json`), "utf8"));
        const probe = probePage(raw);
        const prepared = ask({ type: "prepare", preparation: 1, bytes: scanOf(set, stem, probe.size).buffer });
        if (prepared.type !== "prepared") throw new Error(`${set} ${stem} was not prepared`);
        const words = probe.words.map((word) => ({ ...word, score: 1 }));
        const layered = layerStep(new Uint8Array(prepared.preparedBytes), [words]);
        const text = layered?.texts[0];
        if (layered === undefined || text === undefined) throw new Error(`${set} ${stem}: the layer step failed`);
        const ranges = text.ocrWords ?? [];
        const byQuad = new Map(ranges.map((range) => [keyOf(range.quad), range]));
        if (ask({ type: "open", file: FILE, bytes: layered.bytes.slice().buffer, ocr: [ranges] }).type !== "opened") throw new Error(`${set} ${stem} did not open`);
        let renderedInput = false;
        for (const [index, value] of probe.values.entries()) {
          const markedAt = value.marked.filter((at) => {
            const word = words[at];
            return word !== undefined && byQuad.has(keyOf(word.quad));
          });
          const marked = markedAt.map((at) => byQuad.get(keyOf(words[at]!.quad))!);
          if (marked.length === 0) continue;
          const runs = runsOf(text, marked);
          const result: Record<string, unknown> = {};
          let seen: StandInSeen | undefined;
          let picture: string | undefined;
          for (const mode of ["Redact", "Pseudonymise"] as const) {
            const edits: Edit[] = runs.map(([start, end], at) => {
              if (mode === "Redact") return { kind: "text", page, start, end, text: rangeText(text, start, end), label: "Person" };
              const each = `PERSON_${at + 1}`;
              if (!isStandIn(each)) throw new Error("Not a stand-in");
              return { kind: "standIn", standIn: each, parts: [{ page, start, end, text: rangeText(text, start, end) }] };
            });
            setStandInProbe(
              mode === "Redact"
                ? undefined
                : (each) => {
                    seen = each;
                    if (each.findings.length > 0 || each.refusedAt !== undefined) {
                      picture = `${set}__${stem}__v${index}`;
                      render(each.output, page, join(out, "render", `${picture}__out.png`));
                      if (process.env.CAUSES_SAVE !== undefined) writeFileSync(join(out, "render", `${picture}__out.pdf`), each.output.saveToBuffer("").asUint8Array());
                    }
                  },
            );
            const reply = ask({ type: "apply", file: FILE, edits, appearance: { colour: "#000000", label: false }, hadLayer: false });
            result[mode] = reply.type === "applied" ? "written" : reply.type === "error" ? reply.error.code : reply.type;
          }
          setStandInProbe(undefined);
          if (picture !== undefined && !renderedInput) {
            const input = mupdf.Document.openDocument(layered.bytes.slice(), "application/pdf");
            render(input, page, join(out, "render", `${set}__${stem}__in.png`));
            if (process.env.CAUSES_SAVE !== undefined) writeFileSync(join(out, "render", `${set}__${stem}__in.pdf`), layered.bytes);
            input.destroy();
            renderedInput = true;
          }
          const record: Record<string, unknown> = {
            set,
            stem,
            value: index,
            kind: value.kind,
            id: value.id,
            text: runs.map(([s, e]) => rangeText(text, s, e)),
            marked: markedAt,
            redact: result.Redact,
            pseudonymise: result.Pseudonymise,
            tilt: r2(tiltOf(words[markedAt[0]!]!.quad)),
            gaps: gaps(probe.words, markedAt),
            picture,
          };
          const s = seen as StandInSeen | undefined;
          if (s !== undefined) {
            record.stretches = s.edits.stretches.map((stretch, at) => {
              const own = s.own[at];
              const place = stretch.place;
              const quad = place?.quad;
              const size = quad === undefined ? undefined : Math.hypot(quad[0][0] - quad[3][0], quad[0][1] - quad[3][1]);
              return {
                standIn: stretch.standIn,
                written: own !== undefined,
                room: place === undefined ? null : r2(place.room),
                boxLength: quad === undefined ? null : r2(Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1])),
                natural: size === undefined ? null : r2(natural(stretch.standIn, size)),
                size: size === undefined ? null : r2(size),
                quad: quad === undefined ? null : rq(quad),
                lineBoxes: stretch.lineBoxes.map(rb),
                inkBands: stretch.inkBands.map(rb),
                slices: (stretch.slices ?? []).map(rb),
                // Each stand-in letter: where its centre lies in the leaning box (along, up from the baseline), how far inside it (points, negative outside).
                letters: (own ?? []).map((g) => {
                  const c = centre(g.box);
                  const at = quad === undefined ? undefined : placeIn(quad, c);
                  return {
                    ...glyphOut(g),
                    s: at === undefined ? null : r2(at.s),
                    t: at === undefined ? null : r2(at.t),
                    margin: quad === undefined ? null : r2(margin(quad, c)),
                    bodyDepth: quad === undefined ? null : r2(depth(quad, boxQuad(g.body))),
                    inLineBox: stretch.lineBoxes.some((b) => insideMargin(b, c) > 0),
                  };
                }),
              };
            });
            record.paddedWords = markedAt.map((at) => rq(paddedRegion(words[at]!.quad)?.quad ?? words[at]!.quad));
            record.otherGlyphs = s.cleaned.filter((g) => g.c.trim() !== "" && !s.own.some((each) => each?.includes(g))).map(glyphOut);
            record.findings = s.findings.map((f) => {
              const stretch = s.edits.stretches[f.stretch];
              const quad = stretch?.place?.quad;
              const c = centre(f.glyph.box);
              const ownOf = s.own.findIndex((each) => each?.includes(f.glyph));
              return {
                stretch: f.stretch,
                clause: f.clause,
                ...glyphOut(f.glyph),
                ofLayer: f.ofLayer,
                wasThere: f.wasThere,
                ownLetter: f.ownLetter,
                letterOfStandIn: ownOf === -1 ? null : s.edits.stretches[ownOf]?.standIn,
                centreMargin: quad === undefined ? null : r2(margin(quad, c)),
                bodyDepth: quad === undefined ? null : r2(depth(quad, boxQuad(f.glyph.body))),
                lineBox: f.lineBox === undefined ? null : rb(f.lineBox),
                lineBoxCentreMargin: f.lineBox === undefined ? null : r2(insideMargin(f.lineBox, c)),
                lineBoxBodyDepth: f.lineBox === undefined ? null : r2(boxDepth(f.lineBox, f.glyph.body)),
              };
            });
            const firstStretch = s.findings[0]?.stretch;
            const inFirst = s.findings.filter((f) => f.stretch === firstStretch).map((f) => f.clause);
            record.firstRule = inFirst.includes("no letter left") ? "no letter left" : inFirst.includes("other ink") ? "other ink" : inFirst[0] ?? null;
            record.rules = [...new Set(s.findings.map((f) => f.clause))];
            record.checkRefused = s.refusedAt !== undefined;
          }
          if (picture !== undefined) {
            record.words = probe.words.map((w, i) => ({ i, text: w.text, line: w.line, quad: rq(w.quad) }));
          }
          appendFileSync(records, `${JSON.stringify(record)}\n`);
        }
      }
    }
  });
});

// Every value of a page written at once, each run its own stand-in, as the app writes a document whose
// values are all marked (the measure above writes each value alone).
describe.runIf(process.env.PARITY !== undefined && out !== "" && process.env.CAUSES_PAGE !== undefined)("every value of a page at once", () => {
  test("each page in each mode", { timeout: 6 * 60 * 60 * 1000 }, async () => {
    const page = 0;
    if (!isPageIndex(page)) throw new Error("Not a page");
    setFlagsFromString("--expose-gc");
    const collect: unknown = runInNewContext("gc");
    mkdirSync(out, { recursive: true });
    for (const set of SETS) {
      const records = join(out, `page-${set}.jsonl`);
      writeFileSync(records, "");
      for (const stem of sampled(set)) {
        if (typeof collect === "function") collect();
        await new Promise((resolve) => setImmediate(resolve));
        const probe = probePage(JSON.parse(readFileSync(join(ocrData, "probe7", set, `${stem}.json`), "utf8")));
        const prepared = ask({ type: "prepare", preparation: 1, bytes: scanOf(set, stem, probe.size).buffer });
        if (prepared.type !== "prepared") throw new Error(`${set} ${stem} was not prepared`);
        const words = probe.words.map((word) => ({ ...word, score: 1 }));
        const layered = layerStep(new Uint8Array(prepared.preparedBytes), [words]);
        const text = layered?.texts[0];
        if (layered === undefined || text === undefined) throw new Error(`${set} ${stem}: the layer step failed`);
        const ranges = text.ocrWords ?? [];
        const byQuad = new Map(ranges.map((range) => [keyOf(range.quad), range]));
        if (ask({ type: "open", file: FILE, bytes: layered.bytes.slice().buffer, ocr: [ranges] }).type !== "opened") throw new Error(`${set} ${stem} did not open`);
        // Runs of all values, overlapping ones joined, as one mark each.
        const marked = probe.values.flatMap((value) => value.marked.flatMap((at) => (words[at] === undefined ? [] : [byQuad.get(keyOf(words[at]!.quad))].filter((r): r is OcrRange => r !== undefined))));
        const runs = runsOf(text, [...new Map(marked.map((r) => [r.start, r])).values()]);
        if (runs.length === 0) continue;
        const result: Record<string, unknown> = {};
        let seen: StandInSeen | undefined;
        for (const mode of ["Redact", "Pseudonymise"] as const) {
          const edits: Edit[] = runs.map(([start, end], at) => {
            if (mode === "Redact") return { kind: "text", page, start, end, text: rangeText(text, start, end), label: "Person" };
            const each = `PERSON_${at + 1}`;
            if (!isStandIn(each)) throw new Error("Not a stand-in");
            return { kind: "standIn", standIn: each, parts: [{ page, start, end, text: rangeText(text, start, end) }] };
          });
          setStandInProbe(mode === "Redact" ? undefined : (each) => (seen = each));
          const reply = ask({ type: "apply", file: FILE, edits, appearance: { colour: "#000000", label: false }, hadLayer: false });
          result[mode] = reply.type === "applied" ? "written" : reply.type === "error" ? reply.error.code : reply.type;
        }
        setStandInProbe(undefined);
        const s = seen as StandInSeen | undefined;
        const findings = (s?.findings ?? []).map((f) => ({
          clause: f.clause,
          stretch: s?.edits.stretches[f.stretch]?.standIn,
          letterOf: s?.own.findIndex((each) => each?.includes(f.glyph)) === -1 ? null : s?.edits.stretches[s.own.findIndex((each) => each?.includes(f.glyph))]?.standIn,
          ownLetter: f.ownLetter,
          ofLayer: f.ofLayer,
          wasThere: f.wasThere,
        }));
        appendFileSync(records, `${JSON.stringify({ set, stem, runs: runs.length, values: probe.values.length, redact: result.Redact, pseudonymise: result.Pseudonymise, findings })}\n`);
      }
    }
  });
});
