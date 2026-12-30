// The files the engine writes of plain texts, judged by the outside checker on every text entry of
// tests/oracle/leak-vectors.json (docs/designs/text-documents.md, slice 2). No `.txt` can be added
// yet, so each entry's text is stored as a project of its own with its marks, as a later build
// would leave it, with no prepared files: the app prepares it as it opens, approves it, which hides
// the values at every other place, and writes both files.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { parseTexts, project4Json } from "../../engine/core/formats/project";
import { builtInMarkTypes } from "../../engine/model/markTypes";
import type { Mark } from "../../engine/model/marks";
import { newDocumentId, type Project, type ProjectDocument } from "../../engine/model/project";
import { selectedTarget } from "../../engine/model/selection";
import { sheetPage, textSheet } from "../../engine/model/textSheet";
import { READER_TAG } from "../../engine/pdf-protocol/messages";
import { layOut } from "../../engine/text/layout";
import { readSource } from "../../engine/text/source";
import { approve, downloadVersionFile, fixturePath, loadStorage, openApp, saved, setMode, show, storedFiles } from "./app";
import { test } from "./coverage";
import { textVectors } from "./leakVectors";
import { judgeListed } from "./oracle";

/** What a user would mark: the `nth` place of the letters `find`, and its type's label. */
interface Marked {
  readonly find: string;
  readonly nth: number;
  readonly markType: string;
}

/** The marks over each of `places` in `source`, on a sheet of another font than the app's, whose boxes it works out again. */
function marksOn(source: string, places: readonly Marked[]): Mark[] {
  const read = readSource(source);
  const texts = new Map([[sheetPage, layOut(read, (text) => text.length * 5)]]);
  return places.map(({ find, nth, markType }, index) => {
    let from = -1;
    for (let n = 0; n < nth; n++) from = source.indexOf(find, from + 1);
    const start = read.entries.findIndex((entry) => entry.from >= from);
    const end = read.entries.findLastIndex((entry) => entry.from < from + find.length) + 1;
    const target = selectedTarget(texts, [{ page: sheetPage, start, end }]);
    const type = builtInMarkTypes.find(({ label }) => label === markType)?.id;
    if (from === -1 || typeof target === "string" || type === undefined) throw new Error(`${markType} ${find} can't be marked`);
    return { id: index + 1, type, linkId: "", isNew: false, target, source: "manual" };
  });
}

/** Stores the text at `path` as the one document of a project, marked at `places`, and opens it. */
async function openText(page: Page, path: string, places: readonly Marked[]): Promise<string> {
  const bytes = await readFile(path);
  const file = basename(path);
  const marks = marksOn(bytes.toString("utf8"), places);
  const document: ProjectDocument = {
    id: newDocumentId(), file, format: "text", sha256: createHash("sha256").update(bytes).digest("hex"), pages: 1,
    marks, visible: [], oneValues: [], versions: [], shown: [], removedSeen: [], rejected: [], draft: { start: { marks: [], visible: [], shown: [], oneValues: [] }, runs: [], skipped: true },
  };
  const project: Project = { id: "texts", name: "Texts", created: "2026-12-30T00:00:00.000Z", archived: false, documents: [document], hidden: [] };
  const storage = await mkdtemp(join(tmpdir(), "text-document-"));
  await mkdir(join(storage, "texts/.localguard"), { recursive: true });
  await writeFile(join(storage, "texts", file), bytes);
  await writeFile(join(storage, "texts/.localguard/project-4.json"), project4Json(project, READER_TAG));
  await openApp(page);
  await loadStorage(page, storage);
  await page.getByRole("button", { name: "Texts", exact: true }).click();
  await show(page, file);
  return document.id;
}

for (const vector of textVectors) {
  test(`${vector.id}: ${vector.howItLeaks}`, async ({ page }) => {
    const path = fixturePath(vector.fixture);
    const more = "more" in vector ? vector.more : [];
    await openText(page, path, [{ ...vector.mark, markType: vector.markType }, ...more]);
    await approve(page, undefined);
    await setMode(page, "Redact");
    await judgeListed(path, await downloadVersionFile(page), vector.checks);
    await setMode(page, "Pseudonymise");
    await judgeListed(path, await downloadVersionFile(page), vector.pseudonymise.checks);
  });
}

test("a text is laid out in the app's own font, inside the margins of its sheet, and kept with its page text", async ({ page }) => {
  const id = await openText(page, fixturePath("fixtures/text-over-a-wrap.txt"), []);
  await saved(page);
  const stored = await storedFiles(page);
  const at = (path: string) => new TextDecoder().decode(stored.get(`texts/.localguard/${READER_TAG}/${path}`));
  expect(at(`working/${id}.not-redacted.txt`)).toBe(await readFile(fixturePath("fixtures/text-over-a-wrap.txt"), "utf8"));
  const texts = parseTexts(at(`text/${id}.json`), 1);
  if (typeof texts === "string") throw new Error(`The page text is ${texts}`);
  const [sheet] = texts.pages;
  expect(sheet?.wraps?.length).toBeGreaterThan(0);
  expect(sheet?.size?.width).toBe(textSheet.width);
  const boxes = sheet?.chars.flatMap(({ box }) => box ?? []) ?? [];
  expect(Math.max(...boxes.map(({ x1 }) => x1))).toBeLessThanOrEqual(textSheet.width - textSheet.margin);
  // The letters of a proportional font: an "m" is wider than an "i".
  const widthOf = (letter: string) => {
    const box = sheet?.chars.find(({ c }) => c === letter)?.box;
    return box === undefined ? 0 : box.x1 - box.x0;
  };
  expect(widthOf("m")).toBeGreaterThan(2 * widthOf("i"));
});
