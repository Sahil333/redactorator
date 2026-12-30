// The files the app writes of plain texts, judged by the outside checker on every text entry of
// tests/oracle/leak-vectors.json (docs/designs/text-documents.md, section 8): each is chosen in the
// picker, marked over its letters, or searched by Auto, and approved, which hides the values at every
// other place; and both files are downloaded.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { project4Json } from "../../engine/core/formats/project";
import { builtInMarkTypes } from "../../engine/model/markTypes";
import type { Mark } from "../../engine/model/marks";
import { rangeBoxes } from "../../engine/model/pageText";
import { newDocumentId, type Project, type ProjectDocument } from "../../engine/model/project";
import { selectedTarget } from "../../engine/model/selection";
import { sheetPage } from "../../engine/model/textSheet";
import { READER_TAG } from "../../engine/pdf-protocol/messages";
import { layOut } from "../../engine/text/layout";
import { readSource } from "../../engine/text/source";
import { approve, downloadVersionFile, fixturePath, inPoints, loadStorage, openApp, openPdf, printTypes, saved, setMode, show } from "./app";
import { runAuto } from "./auto";
import { test } from "./coverage";
import { textVectors } from "./leakVectors";
import { judgeListed } from "./oracle";
import { markLetters, textFile, textShows } from "./textFiles";

type TextVector = (typeof textVectors)[number];

/** Chooses the entry's text in the picker, then marks what a user would, or has Auto find what nobody marks. */
async function markedText(page: Page, vector: TextVector): Promise<string> {
  const path = fixturePath(vector.fixture);
  const source = await readFile(path, "utf8");
  await openPdf(page, path);
  await textShows(page, basename(path));
  if (vector.mark === null) await runAuto(page);
  else {
    await markLetters(page, path, source, vector.mark, vector.markType);
    for (const { markType, ...letters } of "more" in vector ? vector.more : []) await markLetters(page, path, source, letters, markType);
  }
  return path;
}

for (const vector of textVectors) {
  test(`${vector.id}: ${vector.howItLeaks}`, async ({ page }) => {
    await openApp(page);
    const path = await markedText(page, vector);
    await approve(page, undefined);
    await setMode(page, "Redact");
    await judgeListed(path, await downloadVersionFile(page), vector.checks);
    await setMode(page, "Pseudonymise");
    await judgeListed(path, await downloadVersionFile(page), vector.pseudonymise.checks);
  });
}

for (const vector of textVectors.filter((each) => "labelled" in each)) {
  test(`${vector.id}, with labels on`, async ({ page }) => {
    await openApp(page);
    const path = await markedText(page, vector);
    await printTypes(page);
    await approve(page, undefined);
    await setMode(page, "Redact");
    await judgeListed(path, await downloadVersionFile(page), "labelled" in vector ? vector.labelled : []);
  });
}

/** Stores the text at `path` as the one document of a project, with `marks` and no prepared files, as an earlier build with another reader leaves it, and opens it. */
async function openStored(page: Page, path: string, marks: readonly Mark[]): Promise<void> {
  const bytes = await readFile(path);
  const file = basename(path);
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
}

test("after an update that sets the letters at other widths, a text's marks stand over their letters again, and what they hide is written", async ({ page }) => {
  const source = "Dear Rajesh Sharma,\n> your ledger is late.\n";
  const path = await textFile("late.txt", source);
  const read = readSource(source);
  // The sheet of a build whose letters are all five points wide.
  const earlier = new Map([[sheetPage, layOut(read, (text) => text.length * 5)]]);
  const target = selectedTarget(earlier, [{ page: sheetPage, start: 5, end: 18 }]);
  const person = builtInMarkTypes.find(({ label }) => label === "Person")?.id;
  if (typeof target === "string" || person === undefined) throw new Error("The name can't be marked");

  await openStored(page, path, [{ id: 1, type: person, linkId: "", isNew: false, target, source: "manual" }]);

  await textShows(page, "late.txt");
  await expect(page.locator("#mark-1")).toBeVisible();
  const [x0, , x1] = await inPoints(page, 1, page.locator("#mark-1"));
  const [was] = rangeBoxes(earlier.get(sheetPage) ?? { chars: [] }, 5, 18);
  expect(was?.x0).toBe(24 + 5 * 5);
  // "Dear " is wider in the app's font than five narrow letters, and so is the name.
  expect(x0).toBeGreaterThan(52);
  expect(x1 - x0).toBeGreaterThan(75);
  await approve(page, undefined);
  const start = source.indexOf("Rajesh");
  await judgeListed(path, await downloadVersionFile(page, "redacted"), [{ check: "text-exact", ranges: [{ at: [start, start + 13], put: "[REDACTED]" }] }]);
});
