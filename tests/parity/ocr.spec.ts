// The OCR engine in the built app (docs/designs/ocr-and-images.md, slices S5, S3 and S9, G30, Q4),
// run by `pnpm parity` only: the real engine reads the phase 7 spike's synthetic pages, through the
// whole app, from add to join, and its words are compared with those the spike's own browser worker
// read of the same pictures; Auto's recall on those scanned forms is measured against the same forms
// as typed PDFs; and a page stored as strips is read against the same page as one picture. A
// difference is not a failure: the list is for the owner to read, as G30's measures are, which the
// run records beside it. README.md here says what the data folder holds.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { inflateSync } from "node:zlib";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import * as mupdf from "mupdf";
import { parseHits } from "../../engine/core/formats/findings";
import { parseModelHits } from "../../engine/core/formats/modelFindings";
import type { PackId } from "../../engine/model/detection";
import type { FindingChange, FindingPlace, Hit } from "../../engine/model/findings";
import type { PageIndex } from "../../engine/model/geometry";
import { isRecord } from "../../engine/model/guards";
import { resolve } from "../../engine/model/resolver";
import { addDocuments, documentId, explorer, firstProject, fixturePath, inExplorer, openApp, openPdf, projectFolder, READER, saved as allSaved, show, storedJson, storedText } from "../e2e/app";
import { choiceOf, chooseProfile, findingsFile, runButton, sectionHeader } from "../e2e/auto";

const data = process.env.REDACTORATOR_DATA ?? join(homedir(), "redactorator-data", "phase-6");
/** The phase 7 spike's data folder, or a link to it, inside the data folder. */
const ocrData = join(data, "ocr");
const out = join(data, "runs", "parity-ocr");
/** The two sets the spike's browser worker read, 40 pages each, and the folder of its readings. */
const sets = ["s1-t2", "s2-phone"] as const;
const spikeReadings = (set: string) => join(ocrData, "runs", "c2-ppocrv5-latin-web-wasm", set);
const picturePath = (set: string, stem: string) => join(ocrData, "sets", set, `${stem}.jpg`);
/** The sets' pictures are pages scanned at 300 dots an inch. */
const POINTS_PER_PIXEL = 72 / 300;
/** A word read by both, of the same text, whose corners are all this close in the picture's pixels, is the same word. */
const SAME_PLACE = 2;

const stems = (set: string) => (existsSync(spikeReadings(set)) ? readdirSync(spikeReadings(set)).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5)).sort() : []);

/** The spike's truth of each page of its sets: the typed form's words and labelled values, offsets in the form's page text (`tools/ocr-spike/auto.py`). */
const pagesFile = join(ocrData, "sets", "pages.json");
/** Each pixel of a page's picture labelled with its character's offset in the typed page's text, plus 1; 0 where no letter is. */
const inkPath = (set: string, stem: string) => join(ocrData, "sets", set, `${stem}.ink.png`);
/** The typed forms of phase 6, which the scans were made from. */
const formPath = (document: string) => join(data, "filled", `${document}.pdf`);

function missingFromData(): string[] {
  const needed = sets.flatMap((set) => (stems(set).length === 0 ? [`${spikeReadings(set)}/*.json`] : stems(set).flatMap((stem) => [picturePath(set, stem), inkPath(set, stem)])));
  const forms = existsSync(pagesFile) ? [...new Set(sets.flatMap((set) => stems(set).map((stem) => truthOf(stem).doc)))].map(formPath) : [pagesFile];
  return [...needed, ...forms, join(data, "models", "published")].filter((path) => path.endsWith("*.json") || !existsSync(path));
}

// ---------------------------------------------------------------------------------------------
// The documents

/** One page per picture, each picture drawn over the whole page at 300 dots an inch. */
function scanPdf(pictures: readonly string[], path: string): string {
  const document = new mupdf.PDFDocument();
  for (const picture of pictures) {
    const image = new mupdf.Image(readFileSync(picture));
    const [width, height] = [image.getWidth() * POINTS_PER_PIXEL, image.getHeight() * POINTS_PER_PIXEL];
    const resources = document.newDictionary();
    const xobjects = document.newDictionary();
    resources.put("XObject", xobjects);
    xobjects.put("Im0", document.addImage(image));
    document.insertPage(-1, document.addPage([0, 0, width, height], 0, resources, `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`));
  }
  writeFileSync(path, saved(document));
  return path;
}

/** The document's bytes, saved compressed; the document is let go. */
function saved(document: mupdf.PDFDocument): Uint8Array {
  const buffer = document.saveToBuffer("compress");
  const bytes = buffer.asUint8Array().slice();
  buffer.destroy();
  document.destroy();
  return bytes;
}

/** A typed letter of `pages` pages; with `logo`, its first page also draws a picture of 240 by 80 pixels, a logo's size, 90 by 30 points. */
function typedPdf(pages: number, logo: boolean): Uint8Array {
  const document = new mupdf.PDFDocument();
  const font = document.addSimpleFont(new mupdf.Font("Helvetica"));
  const lines = (page: number) => Array.from({ length: 30 }, (_, line) => `BT /F1 11 Tf 72 ${720 - line * 20} Td (Page ${page + 1}, line ${line + 1}: the quick brown fox jumps over the lazy dog.) Tj ET`).join("\n");
  const picture = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 240, 80], false);
  picture.clear(255);
  const samples = picture.getPixels();
  for (let at = 0; at < samples.length; at++) if (at % 240 < 40 || Math.floor(at / 240) % 20 < 6) samples[at] = 40;
  const logoImage = document.addImage(new mupdf.Image(picture));
  for (let page = 0; page < pages; page++) {
    const resources = document.newDictionary();
    const fonts = document.newDictionary();
    fonts.put("F1", font);
    resources.put("Font", fonts);
    let content = lines(page);
    if (logo && page === 0) {
      const xobjects = document.newDictionary();
      xobjects.put("Im0", logoImage);
      resources.put("XObject", xobjects);
      content += "\nq 90 0 0 30 460 740 cm /Im0 Do Q";
    }
    document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, resources, content));
  }
  return saved(document);
}

// ---------------------------------------------------------------------------------------------
// Memory, read from outside Chrome as the spike and M0 read it

const run = promisify(execFile);

interface Process {
  readonly pid: number;
  readonly type: string;
}

/** Chrome's processes under this test's worker, each with its type: the page's renderer, the graphics process and so on. */
async function chromeProcesses(): Promise<Process[]> {
  const { stdout } = await run("ps", ["-A", "-o", "pid=,ppid=,command="], { maxBuffer: 64 << 20 });
  const rows = stdout.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    return match === null ? [] : [{ pid: Number(match[1]), parent: Number(match[2]), command: match[3] ?? "" }];
  });
  const kept = new Set([process.pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const row of rows) {
      if (kept.has(row.pid) || !kept.has(row.parent)) continue;
      kept.add(row.pid);
      grew = true;
    }
  }
  return rows.filter(({ pid, command }) => pid !== process.pid && kept.has(pid) && command.includes("Chrome")).map(({ pid, command }) => ({ pid, type: / --type=([a-z-]+)/.exec(command)?.[1] ?? "browser" }));
}

/** The renderers' and the graphics process's footprints, in bytes, by macOS `footprint`. */
async function footprints(): Promise<{ readonly renderer: number; readonly gpu: number }> {
  const processes = await chromeProcesses();
  const { stdout } = await run("footprint", ["--noCategories", "-f", "bytes", ...processes.flatMap(({ pid }) => ["-p", String(pid)])], { maxBuffer: 64 << 20 });
  const sum = { renderer: 0, gpu: 0 };
  for (const match of stdout.matchAll(/\[(\d+)\]: [^\n]*Footprint: (\d+) B/g)) {
    const type = processes.find(({ pid }) => pid === Number(match[1]))?.type;
    if (type === "renderer") sum.renderer += Number(match[2]);
    if (type === "gpu-process") sum.gpu += Number(match[2]);
  }
  return sum;
}

/** Samples the tab's memory each second until stopped: its peak, as the spike counted it, is its renderers plus the graphics process above what it held at `idle`. */
function memorySampler(idle: { readonly gpu: number }) {
  let peak = 0;
  let running = true;
  const sampling = (async () => {
    while (running) {
      const { renderer, gpu } = await footprints().catch(() => ({ renderer: 0, gpu: 0 }));
      peak = Math.max(peak, renderer + Math.max(0, gpu - idle.gpu));
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  })();
  return async () => {
    running = false;
    await sampling;
    return peak;
  };
}

// ---------------------------------------------------------------------------------------------
// Reading in the app

/** Records, from now on, each text a document's row in the explorer takes, with when it was first seen. */
async function recordRowTexts(page: Page, file: string): Promise<void> {
  await page.evaluate((name) => {
    const seen: { at: number; text: string }[] = [];
    Reflect.set(globalThis, "rowTexts", seen);
    new MutationObserver(() => {
      const row = [...document.querySelectorAll('nav[aria-label="Documents"] button')].find((button) => button.textContent.startsWith(name));
      const text = row?.textContent ?? "";
      if (text !== seen.at(-1)?.text) seen.push({ at: performance.now(), text });
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, file);
}

async function rowTexts(page: Page): Promise<{ readonly at: number; readonly text: string }[]> {
  const seen: unknown = await page.evaluate(() => Reflect.get(globalThis, "rowTexts"));
  return Array.isArray(seen) ? seen.flatMap((each: unknown) => (isRecord(each) && typeof each.at === "number" && typeof each.text === "string" ? [{ at: each.at, text: each.text }] : [])) : [];
}

/** Seconds from the first "Reading page n of" each page's row shows to the next's, for pages 2 to the last but one: the first holds the engine's load, the last the join. */
function pageSeconds(texts: readonly { readonly at: number; readonly text: string }[]): number[] {
  const started = new Map<number, number>();
  for (const { at, text } of texts) {
    const page = /Reading page (\d+) of/.exec(text)?.[1];
    if (page !== undefined && !started.has(Number(page))) started.set(Number(page), at);
  }
  const pages = [...started.keys()].sort((a, b) => a - b);
  return pages.slice(1, -1).flatMap((page) => {
    const [at, next] = [started.get(page), started.get(page + 1)];
    return at === undefined || next === undefined ? [] : [(next - at) / 1000];
  });
}

const median = (values: readonly number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? Number.NaN;

const joined = /Not started|In review|Approved/;

/** Waits until `file` has joined. */
const joins = (page: Page, file: string, minutes: number) => expect(inExplorer(page, file)).toContainText(joined, { timeout: minutes * 60_000 });

/** Makes T42's threads rule count `cores` cores: the engine's file, as the OCR worker asks for it, starts by saying so. */
async function withCores(page: Page, cores: number): Promise<void> {
  await page.route("**/assets/ocrEngine-*.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `Object.defineProperty(WorkerNavigator.prototype, "hardwareConcurrency", { get: () => ${cores} });\n${await response.text()}` });
  });
}

interface Word {
  readonly text: string;
  readonly quad: readonly (readonly [number, number])[];
}

const isQuad = (value: unknown): value is readonly (readonly [number, number])[] =>
  Array.isArray(value) && value.length === 4 && value.every((point: unknown) => Array.isArray(point) && point.length === 2 && point.every((n: unknown) => typeof n === "number"));

const parseWords = (value: unknown): Word[] =>
  isRecord(value) && Array.isArray(value.words) ? value.words.flatMap((word: unknown) => (isRecord(word) && typeof word.text === "string" && isQuad(word.quad) ? [{ text: word.text, quad: word.quad }] : [])) : [];

/** The words the app stored for page `index` of `file`, their corners in the pixels of a page scanned at `pointsPerPixel`. */
async function appWords(page: Page, file: string, index: number, pointsPerPixel = POINTS_PER_PIXEL): Promise<Word[]> {
  const folder = `${await projectFolder(page, firstProject)}/.redactorator/ocr/${await documentId(page, firstProject, file)}`;
  const inPixels = ([x, y]: readonly [number, number]): readonly [number, number] => [x / pointsPerPixel, y / pointsPerPixel];
  return parseWords(await storedJson(page, `${folder}/${index}.json`)).map(({ text, quad }) => ({ text, quad: quad.map(inPixels) }));
}

/** The spike's words of a page, in its pictures' pixels. */
const spikeWords = (set: string, stem: string): Word[] => parseWords(JSON.parse(readFileSync(join(spikeReadings(set), `${stem}.json`), "utf8")));

const farthest = (a: Word, b: Word) => Math.max(...a.quad.map(([x, y], at) => Math.hypot(x - (b.quad[at]?.[0] ?? Infinity), y - (b.quad[at]?.[1] ?? Infinity))));

/** The two readings of a page compared: words the same in text and place, the same text elsewhere, and words only one side read. */
function compare(app: readonly Word[], spike: readonly Word[]) {
  const left = [...spike];
  const counts = { app: app.length, spike: spike.length, same: 0, moved: 0, onlyApp: 0, onlySpike: 0 };
  const moved: number[] = [];
  for (const word of app) {
    const candidates = left.filter(({ text }) => text === word.text);
    const nearest = candidates.toSorted((a, b) => farthest(word, a) - farthest(word, b))[0];
    if (nearest === undefined) {
      counts.onlyApp++;
      continue;
    }
    left.splice(left.indexOf(nearest), 1);
    const distance = farthest(word, nearest);
    if (distance <= SAME_PLACE) {
      counts.same++;
    } else {
      counts.moved++;
      moved.push(distance);
    }
  }
  counts.onlySpike = left.length;
  return { counts, moved };
}

// ---------------------------------------------------------------------------------------------
// Auto's recall (G30): the scanned forms against the same forms as typed PDFs, scored as the
// spike's `tools/ocr-spike/auto.py` and `score.py` scored them (branch claude/awesome-jang-b7c44a,
// b80d1ba). A labelled value is found by a stage when a finding of that stage, of any type, overlaps
// it: on a typed form, its characters; on a scan, the characters of the read words on it. A read
// word is on a true word when its quad holds at least 25% of that word's ink, or that word's ink is
// at least half the true ink inside the quad; a value's read words are those on any true word it
// touches.

/** The packs the spike's pattern findings were made with. */
const recallPacks: readonly PackId[] = ["universal", "us", "in", "finance"];

interface LabelledValue {
  readonly id: string;
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

interface PageTruth {
  readonly doc: string;
  readonly page: number;
  readonly words: readonly { readonly start: number; readonly end: number }[];
  readonly values: readonly LabelledValue[];
}

const hasOffsets = (value: Record<string, unknown>): value is Record<string, unknown> & { readonly start: number; readonly end: number } => typeof value.start === "number" && typeof value.end === "number";

let truths: Map<string, PageTruth> | undefined;

/** The spike's truth of page `stem`. */
function truthOf(stem: string): PageTruth {
  truths ??= new Map(
    Object.entries(Object(JSON.parse(readFileSync(pagesFile, "utf8")))).flatMap(([name, page]): [string, PageTruth][] => {
      if (!isRecord(page) || typeof page.doc !== "string" || typeof page.page !== "number" || !Array.isArray(page.words) || !Array.isArray(page.values)) return [];
      const values = page.values.flatMap((value: unknown) => (isRecord(value) && hasOffsets(value) && typeof value.id === "string" && typeof value.type === "string" ? [{ id: value.id, type: value.type, start: value.start, end: value.end }] : []));
      const words = page.words.flatMap((word: unknown) => (isRecord(word) && hasOffsets(word) ? [{ start: word.start, end: word.end }] : []));
      return [[name, { doc: page.doc, page: page.page, words, values }]];
    }),
  );
  const truth = truths.get(stem);
  if (truth === undefined) throw new Error(`${stem} is not in ${pagesFile}`);
  return truth;
}

/** A PNG's size and its inflated image data; only a 16-bit greyscale picture without interlacing, as the spike's labels are stored. */
function pngData(path: string): { readonly width: number; readonly height: number; readonly raw: Buffer } {
  const file = readFileSync(path);
  const chunks: Buffer[] = [];
  let [width, height] = [0, 0];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      if (body[8] !== 16 || body[9] !== 0 || body[12] !== 0) throw new Error(`${path} is not a 16-bit greyscale PNG without interlacing`);
    }
    if (type === "IDAT") chunks.push(body);
    at += 12 + length;
  }
  return { width, height, raw: inflateSync(Buffer.concat(chunks)) };
}

/** PNG's Paeth predictor: whichever of the three bytes is nearest their guess. */
function paeth(left: number, up: number, corner: number): number {
  const guess = left + up - corner;
  const [toLeft, toUp, toCorner] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  if (toLeft <= toUp && toLeft <= toCorner) return left;
  return toUp <= toCorner ? up : corner;
}

/** The byte a row's `filter` predicts at `x` from the bytes already undone; two bytes a sample. */
function predicted(samples: Buffer, filter: number, at: number, stride: number, x: number): number {
  const left = x >= 2 ? (samples[at - 2] ?? 0) : 0;
  const up = at >= stride ? (samples[at - stride] ?? 0) : 0;
  const corner = at >= stride && x >= 2 ? (samples[at - stride - 2] ?? 0) : 0;
  return [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter] ?? 0;
}

/** A 16-bit greyscale PNG's samples, its filters undone. */
function labelsOf(path: string): { readonly width: number; readonly height: number; readonly at: (x: number, y: number) => number } {
  const { width, height, raw } = pngData(path);
  const stride = width * 2;
  const samples = Buffer.alloc(stride * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const at = row * stride + x;
      samples[at] = ((raw[row * (stride + 1) + 1 + x] ?? 0) + predicted(samples, filter, at, stride, x)) & 0xff;
    }
  }
  return { width, height, at: (x, y) => samples.readUInt16BE(y * stride + x * 2) };
}

type Point = readonly [number, number];

/** Whether pixel (x, y) lies inside the quad, its corners rounded as the spike's `fillPoly` takes them. */
function inside(quad: readonly Point[], x: number, y: number): boolean {
  let sign = 0;
  for (const [at, [ax, ay]] of quad.entries()) {
    const [bx, by] = quad[(at + 1) % quad.length] ?? [ax, ay];
    const cross = (Math.round(bx) - Math.round(ax)) * (y - Math.round(ay)) - (Math.round(by) - Math.round(ay)) * (x - Math.round(ax));
    if (cross === 0) continue;
    if (sign !== 0 && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

type Labels = ReturnType<typeof labelsOf>;

/** Each label's true word of `truth`, -1 for none: labels are 16-bit, a character's offset plus 1. */
function wordsOfLabels(truth: PageTruth): Int32Array {
  const words = new Int32Array(1 << 16).fill(-1);
  for (const [word, { start, end }] of truth.words.entries()) words.fill(word, start + 1, end + 1);
  return words;
}

/** The ink of each true word in the pixels `inBox` gives: all of a page's, or a quad's. */
function inkOf(labels: Labels, words: Int32Array, inBox: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }, keep: (x: number, y: number) => boolean): Map<number, number> {
  const ink = new Map<number, number>();
  for (let y = inBox.y0; y < inBox.y1; y++)
    for (let x = inBox.x0; x < inBox.x1; x++) {
      const word = words[labels.at(x, y)] ?? -1;
      if (word >= 0 && keep(x, y)) ink.set(word, (ink.get(word) ?? 0) + 1);
    }
  return ink;
}

/** The pixels around a quad, within the picture. */
function boxOf(quad: readonly Point[], labels: Labels) {
  const xs = quad.map(([x]) => x);
  const ys = quad.map(([, y]) => y);
  return {
    x0: Math.max(0, Math.floor(Math.min(...xs))),
    y0: Math.max(0, Math.floor(Math.min(...ys))),
    x1: Math.min(labels.width, Math.ceil(Math.max(...xs)) + 1),
    y1: Math.min(labels.height, Math.ceil(Math.max(...ys)) + 1),
  };
}

/** For each true word of a page, the read words on it, by the spike's rule. */
function readWordsOn(truth: PageTruth, labels: Labels, quads: readonly (readonly Point[])[]): Map<number, number[]> {
  const words = wordsOfLabels(truth);
  const wordInk = inkOf(labels, words, { x0: 0, y0: 0, x1: labels.width, y1: labels.height }, () => true);
  const on = new Map<number, number[]>();
  for (const [read, quad] of quads.entries()) {
    const counts = inkOf(labels, words, boxOf(quad, labels), (x, y) => inside(quad, x, y));
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    for (const [word, count] of counts) if (count >= 0.25 * (wordInk.get(word) ?? 0) || count >= 0.5 * total) on.set(word, [...(on.get(word) ?? []), read]);
  }
  return on;
}

type Found = Readonly<Record<"patterns" | "model", readonly FindingPlace[]>>;

/** Whether one of `places` on page `page` overlaps the range and holds one of `positions` (all of it when none are given). */
const overlaps = (places: readonly FindingPlace[], page: number, start: number, end: number, positions?: ReadonlySet<number>) =>
  places.some((place) => place.page === page && place.start < end && place.end > start && (positions === undefined || Array.from({ length: place.end - place.start }, (_, at) => place.start + at).some((at) => positions.has(at))));

interface Scored {
  readonly stem: string;
  readonly id: string;
  readonly type: string;
  readonly patterns: boolean;
  readonly model: boolean;
}

const scored = (stem: string, value: LabelledValue, found: (stage: keyof Found) => boolean): Scored => ({ stem, id: value.id, type: value.type, patterns: found("patterns"), model: found("model") });

/** The share of values each stage found, and either, over all and by type. */
function recallOf(scores: readonly Scored[]) {
  const shares = (of: readonly Scored[]) => ({
    values: of.length,
    patterns: of.filter((each) => each.patterns).length / of.length,
    model: of.filter((each) => each.model).length / of.length,
    either: of.filter((each) => each.patterns || each.model).length / of.length,
  });
  return { ...shares(scores), byType: Object.fromEntries([...Map.groupBy(scores, ({ type }) => type)].map(([type, of]) => [type, shares(of)])) };
}

/** Runs Auto on the document in front, answering the download question the first time, until its model stage has ended. */
async function runAuto(page: Page): Promise<void> {
  const ended = /^Model · (?!waiting$|starting$|reading page )/;
  const download = page.getByRole("dialog", { name: "Download the model?" });
  await expect(runButton(page)).toBeEnabled();
  await runButton(page).click();
  await expect(download.or(sectionHeader(page, "Model"))).toBeVisible();
  if (await download.isVisible()) {
    await download.getByRole("button", { name: "Download", exact: true }).click();
    // Nothing runs on the document when the download ends: Auto is pressed again.
    await expect(runButton(page)).toBeEnabled({ timeout: 30 * 60_000 });
    await runButton(page).click();
  }
  await expect(sectionHeader(page, "Model")).toHaveText(ended, { timeout: 30 * 60_000 });
  await allSaved(page);
}

/** The findings of each stage of the last run on `file`, at each of their places, as its review resolves them. */
async function foundIn(page: Page, file: string): Promise<Found> {
  const id = await documentId(page, firstProject, file);
  const resolved = (hits: readonly Hit[], owned?: Parameters<typeof resolve>[0]["owned"]) =>
    resolve({ hits, marks: [], rejected: [], changes: new Map<string, FindingChange>(), pages: new Map<PageIndex, string[]>(), ...(owned && { owned }) }).flatMap(({ places }) => places);
  const patterns = parseHits((await storedText(page, await findingsFile(page, id, "hits"))) ?? "")?.hits ?? [];
  const model = parseModelHits((await storedText(page, await findingsFile(page, id, "model.hits"))) ?? "");
  return { patterns: resolved(patterns), model: model === undefined ? [] : resolved(model.hits, model.owned) };
}

/** Each page's OCR words of `file` as its stored text holds them: their characters and their quads in the picture's pixels. */
async function ocrWordsOf(page: Page, file: string): Promise<{ readonly start: number; readonly end: number; readonly quad: readonly Point[] }[][]> {
  const stored = await storedJson(page, `${await projectFolder(page, firstProject)}/.redactorator/${READER}/text/${await documentId(page, firstProject, file)}.json`);
  const pages: unknown = isRecord(stored) ? stored.pages : undefined;
  return (Array.isArray(pages) ? pages : []).map((each: unknown) =>
    isRecord(each) && Array.isArray(each.ocrWords)
      ? each.ocrWords.flatMap((word: unknown) => (isRecord(word) && hasOffsets(word) && isQuad(word.quad) ? [{ start: word.start, end: word.end, quad: word.quad.map(([x, y]): Point => [x / POINTS_PER_PIXEL, y / POINTS_PER_PIXEL]) }] : []))
      : [],
  );
}

/** Scores each labelled value of `set`'s pages on the app's reading of its scan. */
async function scoreScan(page: Page, set: (typeof sets)[number], file: string): Promise<Scored[]> {
  const found = await foundIn(page, file);
  const words = await ocrWordsOf(page, file);
  return stems(set).flatMap((stem, index) => {
    const truth = truthOf(stem);
    const read = words[index] ?? [];
    const on = readWordsOn(truth, labelsOf(inkPath(set, stem)), read.map(({ quad }) => quad));
    return truth.values.map((value) => {
      const touched = truth.words.flatMap(({ start, end }, word) => (start < value.end && end > value.start ? [word] : []));
      const marked = [...new Set(touched.flatMap((word) => on.get(word) ?? []))];
      const positions = new Set(marked.flatMap((word) => Array.from({ length: (read[word]?.end ?? 0) - (read[word]?.start ?? 0) }, (_, at) => (read[word]?.start ?? 0) + at)));
      const [first, last] = [Math.min(...positions), Math.max(...positions)];
      return scored(stem, value, (stage) => positions.size > 0 && overlaps(found[stage], index, first, last + 1, positions));
    });
  });
}

const measures: Record<string, unknown> = {};

async function record(name: string, value: unknown): Promise<void> {
  measures[name] = value;
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "measures.json"), `${JSON.stringify(measures, null, 1)}\n`);
}

/** Opens the app with OCR on and, after it has rested, gives the graphics process's footprint. */
async function openWithOcr(page: Page): Promise<{ readonly gpu: number }> {
  await openApp(page, "/", { ocr: "on" });
  await new Promise((resolve) => setTimeout(resolve, 5000));
  return { gpu: (await footprints()).gpu };
}

async function readSet(page: Page, testInfo: TestInfo, set: (typeof sets)[number], threads: string): Promise<void> {
  const file = `${set}.pdf`;
  const pdf = scanPdf(stems(set).map((stem) => picturePath(set, stem)), testInfo.outputPath(file));
  const idle = await openWithOcr(page);
  await recordRowTexts(page, file);
  const sampler = memorySampler(idle);
  const added = Date.now();
  await openPdf(page, pdf);
  await joins(page, file, 30);
  const seconds = (Date.now() - added) / 1000;
  const peak = await sampler();
  const perPage = pageSeconds(await rowTexts(page));
  const pages = [];
  for (const [index, stem] of stems(set).entries()) pages.push({ stem, ...compare(await appWords(page, file, index), spikeWords(set, stem)) });
  const total = pages.reduce((sum, { counts }) => ({ app: sum.app + counts.app, spike: sum.spike + counts.spike, same: sum.same + counts.same, moved: sum.moved + counts.moved, onlyApp: sum.onlyApp + counts.onlyApp, onlySpike: sum.onlySpike + counts.onlySpike }), { app: 0, spike: 0, same: 0, moved: 0, onlyApp: 0, onlySpike: 0 });
  await writeFile(join(out, `${set}-${threads}-words.json`), `${JSON.stringify({ total, pages }, null, 1)}\n`);
  await record(`${set}, ${threads}`, { pages: pages.length, secondsFromAddToJoin: seconds, medianSecondsAPage: median(perPage), secondsAPage: perPage, tabPeakGB: peak / 1e9, words: total });
}

test.describe.configure({ mode: "serial" });

// ---------------------------------------------------------------------------------------------
// Q4, a scan stored as strips (slice S9; T8): fixtures/ocr-strips.pdf is one page stored as four
// pictures, one edge running through a line of writing; the same page as one picture is made here
// from the strips' own pixels. The real engine reads both, and each word of the page, as
// fixtures/ocr-strips.json gives it, is read, read with more on it, read as something else, or
// lost. Nothing of the data folder is read; the run writes into it as the other measures do.

interface StripWord {
  readonly text: string;
  readonly line: number;
  readonly box: readonly [number, number, number, number];
}

interface StripsTruth {
  readonly pointsAPixel: number;
  readonly edges: readonly number[];
  readonly words: readonly StripWord[];
}

const stripsFixture = fixturePath("fixtures/ocr-strips.pdf");

function stripsTruth(): StripsTruth {
  const truth: unknown = JSON.parse(readFileSync(fixturePath("fixtures/ocr-strips.json"), "utf8"));
  if (!isRecord(truth) || typeof truth.pointsAPixel !== "number" || !Array.isArray(truth.edges) || !Array.isArray(truth.words)) throw new Error("fixtures/ocr-strips.json is not as make_fixtures.py writes it");
  const words = truth.words.flatMap((word: unknown) => {
    if (!isRecord(word) || typeof word.text !== "string" || typeof word.line !== "number" || !Array.isArray(word.box)) return [];
    const [x0, y0, x1, y1] = word.box.map(Number);
    if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined) return [];
    const box: StripWord["box"] = [x0, y0, x1, y1];
    return [{ text: word.text, line: word.line, box }];
  });
  return { pointsAPixel: truth.pointsAPixel, edges: truth.edges.map(Number), words };
}

/** The strips' pixels stacked into one picture drawn over the whole page, as the same page scanned whole: a PDF at `path`. */
function onePicture(truth: StripsTruth, path: string): string {
  const strips = new mupdf.PDFDocument(readFileSync(stripsFixture));
  const pictures = strips.loadPage(0).getObject().get("Resources").get("XObject");
  const pixmaps = Array.from({ length: truth.edges.length + 1 }, (_, at) => strips.loadImage(pictures.get(`Im${at}`)).toPixmap());
  const width = pixmaps[0]?.getWidth() ?? 0;
  const whole = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, width, pixmaps.reduce((sum, strip) => sum + strip.getHeight(), 0)], false);
  const samples = whole.getPixels();
  let row = 0;
  for (const strip of pixmaps) {
    const [stride, pixels] = [strip.getStride(), strip.getPixels()];
    for (let y = 0; y < strip.getHeight(); y++, row++) samples.set(pixels.subarray(y * stride, y * stride + width), row * whole.getStride());
  }
  strips.destroy();
  const document = new mupdf.PDFDocument();
  const resources = document.newDictionary();
  const xobjects = document.newDictionary();
  resources.put("XObject", xobjects);
  xobjects.put("Im0", document.addImage(new mupdf.Image(whole)));
  document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, resources, "q 612 0 0 792 0 0 cm /Im0 Do Q"));
  writeFileSync(path, saved(document));
  return path;
}

/** How many pictures preparation listed to read on the first page of `file`. */
async function picturesRead(page: Page, file: string): Promise<number> {
  const stored = await storedJson(page, `${await projectFolder(page, firstProject)}/.redactorator/${READER}/text/${await documentId(page, firstProject, file)}.json`);
  const pictures: unknown = isRecord(stored) && Array.isArray(stored.pictures) ? stored.pictures[0] : undefined;
  return Array.isArray(pictures) ? pictures.length : 0;
}

/** How much two upright boxes overlap, in square pixels. */
const overlap = ([ax0, ay0, ax1, ay1]: readonly number[], [bx0, by0, bx1, by1]: readonly number[]) =>
  Math.max(0, Math.min(ax1 ?? 0, bx1 ?? 0) - Math.max(ax0 ?? 0, bx0 ?? 0)) * Math.max(0, Math.min(ay1 ?? 0, by1 ?? 0) - Math.max(ay0 ?? 0, by0 ?? 0));

/**
 * Each word of the page, with the words the app read that lie on it, each counted on the word its
 * upright box overlaps most: "read" when that is its text alone; "read, with …" when more was read
 * on it besides, such as a piece of a cut line; "read as …" with what was read there, left to right,
 * when none has its text; "lost" when nothing was read there. With each word, what
 * was read on it and where, as upright boxes in the page's pixels; and the words read on no word.
 */
function scoreWords(truth: StripsTruth, read: readonly Word[]) {
  const found = truth.words.map((): { readonly text: string; readonly box: readonly number[] }[] => []);
  const elsewhere: { readonly text: string; readonly box: readonly number[] }[] = [];
  for (const { text, quad } of read) {
    const xs = quad.map(([x]) => Math.round(x));
    const ys = quad.map(([, y]) => Math.round(y));
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const areas = truth.words.map((word) => overlap(box, word.box));
    const at = areas.indexOf(Math.max(...areas));
    if ((areas[at] ?? 0) === 0) elsewhere.push({ text, box });
    else found[at]?.push({ text, box });
  }
  const placed = found.map((there) => there.toSorted((a, b) => (a.box[0] ?? 0) - (b.box[0] ?? 0)));
  const outcomes = truth.words.map(({ text }, at) => {
    const there = (placed[at] ?? []).map((each) => each.text);
    if (there.length === 0) return "lost";
    if (!there.includes(text)) return `read as ${there.join(" ")}`;
    return there.length === 1 ? "read" : `read, with ${there.filter((each, index) => each !== text || index !== there.indexOf(text)).join(" ")}`;
  });
  const counted = (outcome: (each: string) => boolean) => outcomes.filter(outcome).length;
  return { outcomes, counts: { words: truth.words.length, read: counted((each) => each === "read"), readWithMore: counted((each) => each.startsWith("read, with")), readWrongly: counted((each) => each.startsWith("read as")), lost: counted((each) => each === "lost"), readOnNoWord: elsewhere.length }, placed, elsewhere };
}

type StripsReading = ReturnType<typeof scoreWords>;

/** For each edge between two strips, the lines it runs through and the nearest above and below it: each word, its ink box, and what each reading read on it and where. */
function atEdges(truth: StripsTruth, strips: StripsReading, whole: StripsReading) {
  const reading = (scored: StripsReading, at: number) => ({ outcome: scored.outcomes[at], read: scored.placed[at] });
  const lines = Map.groupBy(truth.words.map((word, at) => ({ ...word, strips: reading(strips, at), whole: reading(whole, at) })), ({ line }) => line);
  const ink = [...lines].map(([line, words]) => ({ line, top: Math.min(...words.map(({ box }) => box[1])), bottom: Math.max(...words.map(({ box }) => box[3])), words }));
  return truth.edges.map((row) => {
    const through = ink.filter(({ top, bottom }) => top < row && row < bottom);
    const above = ink.filter(({ bottom }) => bottom <= row).at(-1);
    const below = ink.find(({ top }) => top >= row);
    return {
      row,
      runsThroughALine: through.length > 0,
      lines: [above, ...through, below].flatMap((each) => (each === undefined ? [] : [{ line: each.line, words: each.words.map(({ text, box, strips: inStrips, whole: inWhole }) => ({ text, box, strips: inStrips, whole: inWhole })) }])),
    };
  });
}

test("Q4: a page stored as four strips, one edge through a line, read by the real engine against the same page as one picture", async ({ page }, testInfo) => {
  test.setTimeout(15 * 60_000);
  const truth = stripsTruth();
  const whole = onePicture(truth, testInfo.outputPath("ocr-strips-whole.pdf"));
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, stripsFixture);
  await joins(page, "ocr-strips.pdf", 10);
  await addDocuments(page, whole);
  await joins(page, "ocr-strips-whole.pdf", 10);
  // Read strip by strip: four pictures, against one.
  expect([await picturesRead(page, "ocr-strips.pdf"), await picturesRead(page, "ocr-strips-whole.pdf")]).toEqual([truth.edges.length + 1, 1]);
  const strips = scoreWords(truth, await appWords(page, "ocr-strips.pdf", 0, truth.pointsAPixel));
  const one = scoreWords(truth, await appWords(page, "ocr-strips-whole.pdf", 0, truth.pointsAPixel));
  const differ = truth.words.flatMap(({ text, line }, at) => (strips.outcomes[at] === one.outcomes[at] ? [] : [{ text, line, strips: strips.outcomes[at], whole: one.outcomes[at] }]));
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "strips-words.json"), `${JSON.stringify({ edges: atEdges(truth, strips, one), differ }, null, 1)}\n`);
  await record("Q4, a page stored as strips", { strips: strips.counts, onePicture: one.counts, wordsThatDiffer: differ, readOnNoWord: { strips: strips.elsewhere, onePicture: one.elsewhere } });
});

test("the data folder holds the spike's sets and its browser readings", () => {
  expect(missingFromData(), `Missing from the data folder (${data}); tests/parity/README.md says how to make them`).toEqual([]);
});

for (const set of sets) {
  test(`the built app reads ${set} with the threads T42 gives this machine`, async ({ page }, testInfo) => {
    test.setTimeout(40 * 60_000);
    await mkdir(out, { recursive: true });
    await readSet(page, testInfo, set, "default threads");
  });
}

test("the built app reads s1-t2 with two threads", async ({ page }, testInfo) => {
  test.setTimeout(40 * 60_000);
  await withCores(page, 4);
  await readSet(page, testInfo, "s1-t2", "two threads");
  // The override is shown to have worked by its effect: two threads read slower than four.
  const seconds = (name: string) => Number(Reflect.get(Object(measures[name]), "medianSecondsAPage"));
  expect(seconds("s1-t2, two threads")).toBeGreaterThan(seconds("s1-t2, default threads") * 1.1);
});

test("the tab's peak with OCR off, the same s1-t2 file added: what the app holds without the engine", async ({ page }, testInfo) => {
  test.setTimeout(10 * 60_000);
  const pdf = scanPdf(stems("s1-t2").map((stem) => picturePath("s1-t2", stem)), testInfo.outputPath("s1-t2.pdf"));
  await openApp(page, "/", { ocr: "off" });
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const sampler = memorySampler({ gpu: (await footprints()).gpu });
  await openPdf(page, pdf);
  await joins(page, "s1-t2.pdf", 5);
  // As long as a page takes to read, so the samples see the app at rest with the file as well.
  await new Promise((resolve) => setTimeout(resolve, 10_000));
  await record("s1-t2, OCR off", { tabPeakGB: (await sampler()) / 1e9 });
});

test("the wait for a typed letter whose only picture is one small logo, against the same letter without it", async ({ page }, testInfo) => {
  test.setTimeout(5 * 60_000);
  await openApp(page, "/", { ocr: "on" });
  const plain = testInfo.outputPath("letter.pdf");
  const logo = testInfo.outputPath("letter-logo.pdf");
  await writeFile(plain, typedPdf(1, false));
  await writeFile(logo, typedPdf(1, true));
  let at = Date.now();
  await openPdf(page, plain);
  await joins(page, "letter.pdf", 2);
  const withoutLogo = (Date.now() - at) / 1000;
  at = Date.now();
  await addDocuments(page, logo);
  await joins(page, "letter-logo.pdf", 2);
  await record("the wait for one small logo", { secondsWithoutLogo: withoutLogo, secondsWithLogo: (Date.now() - at) / 1000 });
});

/** Milliseconds from asking for page `number` of the document in front to its image on screen. */
async function drawMilliseconds(page: Page, number: number): Promise<number> {
  return page.evaluate(async (pageNumber) => {
    const frame = document.querySelector(`#page-${pageNumber}`);
    if (frame === null) throw new Error(`No page ${pageNumber}`);
    const start = performance.now();
    frame.scrollIntoView();
    while (frame.querySelector('canvas[role="img"]') === null) await new Promise((resolve) => requestAnimationFrame(resolve));
    return performance.now() - start;
  }, number);
}

test("how long a page view takes to draw while a reading runs, against while none does", async ({ page }, testInfo) => {
  test.setTimeout(20 * 60_000);
  const letter = testInfo.outputPath("long-letter.pdf");
  await writeFile(letter, typedPdf(30, false));
  const scan = scanPdf(stems("s1-t2").slice(0, 10).map((stem) => picturePath("s1-t2", stem)), testInfo.outputPath("scan.pdf"));
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, letter);
  await joins(page, "long-letter.pdf", 2);
  await show(page, "long-letter.pdf");
  const idle = [];
  // Every third page, so that no page asked for was drawn as a neighbour of the one before.
  for (const number of [4, 7, 10, 13, 16]) idle.push(await drawMilliseconds(page, number));
  await addDocuments(page, scan);
  await expect(explorer(page)).toContainText("Reading page 2 of 10", { timeout: 2 * 60_000 });
  const reading = [];
  for (const number of [19, 22, 25, 28, 30]) reading.push(await drawMilliseconds(page, number));
  await joins(page, "scan.pdf", 15);
  await record("a page view's draw", { millisecondsAtRest: idle, millisecondsWhileReading: reading, medianAtRest: median(idle), medianWhileReading: median(reading) });
});

test("Auto's recall on the same forms as typed PDFs, OCR off: the measure the scans are set against (G30)", async ({ page }) => {
  test.setTimeout(120 * 60_000);
  const forms = Map.groupBy(stems("s1-t2"), (stem) => truthOf(stem).doc);
  await openApp(page, "/", { auto: "model", ocr: "off" });
  const scores: Scored[] = [];
  for (const [index, [form, formStems]] of [...forms].entries()) {
    const file = `${form}.pdf`;
    if (index === 0) await openPdf(page, formPath(form));
    else await addDocuments(page, formPath(form));
    await joins(page, file, 2);
    await show(page, file);
    await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible({ timeout: 60_000 });
    if (index === 0) await chooseProfile(page, recallPacks.flatMap(choiceOf));
    await runAuto(page);
    const found = await foundIn(page, file);
    for (const stem of formStems) {
      const truth = truthOf(stem);
      scores.push(...truth.values.map((value) => scored(stem, value, (stage) => overlaps(found[stage], truth.page, value.start, value.end))));
    }
  }
  await record("Auto's recall, typed forms", recallOf(scores));
});

for (const set of sets) {
  test(`Auto's recall on ${set}, read by the app, against the same forms as typed PDFs (G30)`, async ({ page }, testInfo) => {
    test.setTimeout(90 * 60_000);
    const file = `${set}-auto.pdf`;
    const pdf = scanPdf(stems(set).map((stem) => picturePath(set, stem)), testInfo.outputPath(file));
    await openApp(page, "/", { auto: "model", ocr: "on" });
    await openPdf(page, pdf);
    await joins(page, file, 30);
    await show(page, file);
    // The chooser closes when the document's view opens under it: the page is drawn first.
    await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible({ timeout: 60_000 });
    await chooseProfile(page, recallPacks.flatMap(choiceOf));
    await runAuto(page);
    await record(`Auto's recall, ${set}`, recallOf(await scoreScan(page, set, file)));
  });
}
