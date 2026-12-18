// The third parity tier (docs/designs/model-stage.md, Technical Plan, section 14): the built app,
// with the real download and the real model worker, over the spike's synthetic documents. Its
// model findings, left as the panel leaves them, are compared with the spike's settled rows. A
// difference is not a failure (goal G28): the run passes when every document ran and the list of
// differences was written into the data folder. README.md here says what the data folder holds.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { parseModelHits, parseModelRun } from "../../engine/core/formats/modelFindings";
import type { PackId } from "../../engine/model/detection";
import type { FindingChange, FindingPlace } from "../../engine/model/findings";
import { isPageIndex, type PageIndex } from "../../engine/model/geometry";
import { isName, isOffset, isRecord, parseAll } from "../../engine/model/guards";
import { modelSpec, type KindId } from "../../engine/model/modelSpec";
import { resolve } from "../../engine/model/resolver";
import { addDocuments, documentId, firstProject, openApp, openPdf, saved, show, storedText } from "../e2e/app";
import { choiceOf, chooseProfile, findingsFile, runButton, sectionHeader } from "../e2e/auto";

const data = process.env.REDACTORATOR_DATA ?? join(homedir(), "redactorator-data", "phase-6");
const rowsFile = join(data, "runs", "settled-rows.jsonl");
const out = join(data, "runs", "parity");
const filled = (document: string) => join(data, "filled", `${document}.pdf`);

/** The packs the spike's pattern findings were made with. */
const packs: readonly PackId[] = ["universal", "us", "in", "finance"];

/** One model finding at one place: what the comparison of TP 14 compares. */
interface Row {
  readonly document: string;
  readonly page: PageIndex;
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

const rowId = ({ document, page, type, start, end }: Row) => `${document} ${page} ${type} ${start} ${end}`;

/**
 * The kinds the rows file covers, and no other: the kinds on by default when the spike made it.
 * The run switches these on and every other kind off (owner, 19 December 2026).
 */
const kindsRun: readonly string[] = ["person", "address", "company", "tax-id"] satisfies KindId[];
const switched = Object.fromEntries(modelSpec.kinds.map(({ id }) => [id, kindsRun.includes(id)]));

function parseRow(line: string, at: number): Row {
  const value: unknown = JSON.parse(line);
  if (isRecord(value)) {
    const { document, page, type, start, end } = value;
    if (isName(document) && isPageIndex(page) && typeof type === "string" && kindsRun.includes(type) && isOffset(start) && isOffset(end) && start < end) return { document, page, type, start, end };
  }
  throw new Error(`${rowsFile}, line ${at + 1}, is not a row of a kind the run looks for`);
}

const spikeRows = existsSync(rowsFile) ? (await readFile(rowsFile, "utf8")).split("\n").filter((line) => line !== "").map(parseRow) : [];
const documents = [...new Set(spikeRows.map(({ document }) => document))].sort();

function missingFromData(): string[] {
  if (documents.length === 0) return [`${rowsFile}, with at least one row`];
  const pieces = modelSpec.files.flatMap((file) => file.pieces.map((_, piece) => join(data, "models", "published", file.sha256, String(piece))));
  return [...documents.map(filled), ...pieces].filter((path) => !existsSync(path));
}

/** A text the header of the model stage's section took, and when it was first seen, in milliseconds since the epoch. */
interface HeaderText {
  readonly at: number;
  readonly name: string;
}

const parseHeaderText = (value: unknown): HeaderText | undefined =>
  isRecord(value) && typeof value.at === "number" && typeof value.name === "string" ? { at: value.at, name: value.name } : undefined;

/** Records, from now on, each text the header of the model stage's section takes; `takeHeaderTexts` gives those since its last call. */
async function recordHeaderTexts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: HeaderText[] = [];
    Reflect.set(globalThis, "modelHeaderTexts", seen);
    new MutationObserver(() => {
      const headers = document.querySelectorAll('[aria-label="Findings"] h3');
      const name = [...headers].map((header) => header.textContent).find((text) => text.startsWith("Model · "));
      if (name && name !== seen.at(-1)?.name) seen.push({ at: Date.now(), name });
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}

async function takeHeaderTexts(page: Page): Promise<HeaderText[]> {
  const seen = await page.evaluate(() => {
    const names: unknown = Reflect.get(globalThis, "modelHeaderTexts");
    return Array.isArray(names) ? names.splice(0) : [];
  });
  const names = parseAll(seen, parseHeaderText);
  if (names === undefined) throw new Error("The recorded texts of the model stage's header could not be read");
  return names;
}

interface Timing {
  readonly document: string;
  readonly pages: number;
  /** From the press of Auto to the end of the model stage. */
  readonly seconds: number;
  /** From the model stage's start to its first page: the worker started, the model loaded and the self-test run. */
  readonly loadSeconds: number;
}

/** A text of the model stage's header once the stage has ended, however it ended (docs/designs/model-stage.md, appendix C, C5). */
const ended = /^Model · (?!waiting$|starting$|reading page )/;

function timingOf(document: string, pages: number, pressed: number, names: readonly HeaderText[]): Timing {
  const starting = names.find(({ name }) => name === "Model · starting")?.at;
  const reading = names.find(({ name }) => name.startsWith("Model · reading page 1 of "))?.at;
  const end = names.findLast(({ name }) => ended.test(name))?.at;
  if (starting === undefined || reading === undefined || end === undefined) throw new Error(`${document}: the model stage's header did not show its start, its first page and its end`);
  return { document, pages, seconds: (end - pressed) / 1000, loadSeconds: (reading - starting) / 1000 };
}

/**
 * What the model stage stored, without the text of a value: the spans the guards dropped, the
 * pattern stage's places, and the hits with their labels. The core deletes the hits file of a
 * stage whose review would have no row, and the places and hits with it.
 */
interface StageRecord {
  readonly document: string;
  readonly dropped: number;
  readonly owned?: readonly FindingPlace[];
  readonly hits?: readonly { readonly page: PageIndex; readonly start: number; readonly end: number; readonly type: string; readonly label: string }[];
}

/**
 * Runs Auto on the document in front and waits until its model stage has read every page; then
 * gives its model findings at each place, without what the pattern stage owns, as the panel shows
 * them: every place typed as its row.
 */
async function runDocument(page: Page, document: string): Promise<{ readonly rows: Row[]; readonly stage: StageRecord; readonly timing: Timing }> {
  const id = await documentId(page, firstProject, `${document}.pdf`);
  const runFile = await findingsFile(page, id, "model.run");
  await expect(runButton(page)).toBeEnabled();
  await takeHeaderTexts(page);
  const pressed = Date.now();
  await runButton(page).click();
  // The stage's files are written through a queue: they are read once its end is shown and saved.
  await expect(sectionHeader(page, "Model")).toHaveText(ended, { timeout: 15 * 60_000 });
  await saved(page);
  const record = parseModelRun((await storedText(page, runFile)) ?? "");
  expect(record && { ended: record.ended, code: record.code, notRead: record.notRead }, `${document}: the model stage did not read every page`).toEqual({ ended: "finished", code: undefined, notRead: [] });
  const pages = record?.pages ?? 0;
  const hitsText = await storedText(page, await findingsFile(page, id, "model.hits"));
  if (hitsText === undefined) {
    await expect(sectionHeader(page, "Model")).toHaveText("Model · nothing found");
    return { rows: [], stage: { document, dropped: record?.dropped ?? 0 }, timing: timingOf(document, pages, pressed, await takeHeaderTexts(page)) };
  }
  const stored = parseModelHits(hitsText);
  if (stored === undefined) throw new Error(`${document}: the stored model hits could not be read`);
  const findings = resolve({ hits: stored.hits, owned: stored.owned, marks: [], rejected: [], changes: new Map<string, FindingChange>(), pages: new Map<PageIndex, string[]>() });
  await expect(sectionHeader(page, "Model")).toHaveText(`Model · ${findings.length}`);
  const rows = findings.flatMap(({ type, places }) => places.map(({ page: at, start, end }) => ({ document, page: at, type, start, end })));
  const hits = stored.hits.map(({ page: at, start, end, identifier, rule }) => ({ page: at, start, end, type: identifier, label: rule }));
  const stage = { document, dropped: stored.dropped, owned: stored.owned.places, hits };
  return { rows, stage, timing: timingOf(document, pages, pressed, await takeHeaderTexts(page)) };
}

/** Unmatched rows of one page that a chain of shared characters joins: one place, with each side's rows there. */
interface Place {
  readonly app: Row[];
  readonly spike: Row[];
}

function placesOf(app: readonly Row[], spike: readonly Row[]): Place[] {
  const sideOf = (side: keyof Place) => (row: Row) => ({ row, side });
  const sides = [...app.map(sideOf("app")), ...spike.map(sideOf("spike"))];
  sides.sort((a, b) => a.row.document.localeCompare(b.row.document) || a.row.page - b.row.page || a.row.start - b.row.start || a.row.end - b.row.end);
  const places: Place[] = [];
  let place: Place = { app: [], spike: [] };
  let reach: Row | undefined;
  for (const { row, side } of sides) {
    if (reach === undefined || row.document !== reach.document || row.page !== reach.page || row.start >= reach.end) {
      place = { app: [], spike: [] };
      places.push(place);
      reach = row;
    } else if (row.end > reach.end) reach = { ...reach, end: row.end };
    place[side].push(row);
  }
  return places;
}

const noCounts = () => ({ spike: 0, app: 0, matched: 0, onlyApp: 0, onlySpike: 0, otherRangeOrTypeApp: 0, otherRangeOrTypeSpike: 0 });

type Counts = ReturnType<typeof noCounts>;

const differenceOf = ({ app, spike }: Place) => (spike.length === 0 ? "only in the app" : app.length === 0 ? "only in the spike" : "another range or type");

/**
 * The comparison of TP 14: two rows match when their document, page, mark type, start and end
 * are equal. Every other row is listed: only in the app, only in the spike, or at a place where
 * the other side has a row with another range or type.
 */
function compare(app: readonly Row[], spike: readonly Row[]) {
  const appIds = new Set(app.map(rowId));
  const spikeIds = new Set(spike.map(rowId));
  const places = placesOf(
    app.filter((row) => !spikeIds.has(rowId(row))),
    spike.filter((row) => !appIds.has(rowId(row))),
  );
  const counts = noCounts();
  const byType = new Map(kindsRun.map((type) => [type, noCounts()]));
  const count = (rows: readonly Row[], field: keyof Counts) => {
    for (const row of rows) {
      counts[field] += 1;
      const ofType = byType.get(row.type);
      if (ofType !== undefined) ofType[field] += 1;
    }
  };
  count(spike, "spike");
  count(app, "app");
  count(
    app.filter((row) => spikeIds.has(rowId(row))),
    "matched",
  );
  for (const place of places) {
    const difference = differenceOf(place);
    count(place.app, difference === "another range or type" ? "otherRangeOrTypeApp" : "onlyApp");
    count(place.spike, difference === "another range or type" ? "otherRangeOrTypeSpike" : "onlySpike");
  }
  const at = ({ type, start, end }: Row) => ({ type, start, end });
  const differences = places.map((place) => {
    const [first] = [...place.app, ...place.spike];
    return { difference: differenceOf(place), document: first?.document, page: first?.page, app: place.app.map(at), spike: place.spike.map(at) };
  });
  return { counts, byType: Object.fromEntries(byType), otherRangeOrTypePlaces: differences.filter(({ difference }) => difference === "another range or type").length, differences };
}

const median = (sorted: readonly number[]) => sorted[Math.floor(sorted.length / 2)];

test.describe.configure({ mode: "serial" });

let page: Page;
const appRows: Row[] = [];
const timings: Timing[] = [];
const stages: StageRecord[] = [];
const started = Date.now();
let downloadSeconds = 0;

test("the data folder holds what the run needs, and the model downloads from the test server", async ({ browser }) => {
  test.setTimeout(30 * 60_000);
  expect(missingFromData(), `The data folder ${data} lacks what tests/parity/README.md says it must hold`).toEqual([]);
  page = await (await browser.newContext()).newPage();
  await openApp(page, "/", { auto: "model", kinds: switched });
  await openPdf(page, filled(documents[0] ?? ""));
  await chooseProfile(page, packs.flatMap(choiceOf));
  await recordHeaderTexts(page);
  const asked = Date.now();
  await runButton(page).click();
  await page.getByRole("dialog", { name: "Download the model?" }).getByRole("button", { name: "Download", exact: true }).click();
  // Nothing runs on the document when the download ends: the first document's run presses Auto again.
  await expect(runButton(page)).toBeEnabled({ timeout: 30 * 60_000 });
  downloadSeconds = (Date.now() - asked) / 1000;
});

for (const [index, document] of documents.entries()) {
  test(document, async () => {
    test.setTimeout(20 * 60_000);
    if (index > 0) {
      await addDocuments(page, filled(document));
      await show(page, `${document}.pdf`);
    }
    const { rows, stage, timing } = await runDocument(page, document);
    appRows.push(...rows);
    stages.push(stage);
    timings.push(timing);
  });
}

test.afterAll(async () => {
  const ran = new Set(timings.map(({ document }) => document));
  // A run in which no document ran leaves the last run's list as it was.
  if (ran.size === 0) return;
  const compared = compare(
    appRows,
    spikeRows.filter(({ document }) => ran.has(document)),
  );
  const seconds = timings.map((each) => each.seconds).sort((a, b) => a - b);
  const loads = timings.map((each) => each.loadSeconds).sort((a, b) => a - b);
  const slowest = timings.find((each) => each.seconds === seconds.at(-1));
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "differences.json"), `${JSON.stringify({ rowsFile, documents: ran.size, notRun: documents.filter((each) => !ran.has(each)), ...compared }, null, 1)}\n`);
  await writeFile(join(out, "app-rows.jsonl"), appRows.map((row) => `${JSON.stringify(row)}\n`).join(""));
  await writeFile(join(out, "app-hits.jsonl"), stages.map((stage) => `${JSON.stringify(stage)}\n`).join(""));
  const summary = {
    wholeRunSeconds: (Date.now() - started) / 1000,
    downloadSeconds,
    documentSeconds: { smallest: seconds[0], median: median(seconds), largest: seconds.at(-1), slowest: slowest?.document, slowestPages: slowest?.pages },
    loadSeconds: { smallest: loads[0], median: median(loads), largest: loads.at(-1) },
    documents: timings,
  };
  await writeFile(join(out, "timings.json"), `${JSON.stringify(summary, null, 1)}\n`);
});
