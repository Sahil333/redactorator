// A `.txt` file in the app, as a test uses one (docs/designs/text-documents.md, section 8): chosen in
// the picker, and marked over its letters, whose boxes are in the page text the app stored.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { parseTexts } from "../../engine/core/formats/project";
import type { PageText } from "../../engine/model/document";
import { textSheet } from "../../engine/model/textSheet";
import { readSource } from "../../engine/text/source";
import { documentId, firstProject, literally, frontTab, pickType, projectFolder, READER, saved, storedJson, toScreen } from "./app";

/** The letters `find`, at the `nth` place they stand. */
export interface Letters {
  readonly find: string;
  readonly nth: number;
}

/** Writes `text` as `name` in a new folder, and gives its path. */
export async function textFile(name: string, text: string | Uint8Array): Promise<string> {
  const path = join(await mkdtemp(join(tmpdir(), "text-file-")), name);
  await writeFile(path, text);
  return path;
}

/** The sheet of the text in front, once it is drawn. */
export const sheet = (page: Page) => page.locator("#page-1").getByRole("img", { name: "Text", exact: true });

/** Waits until the text `file` is in front, drawn. */
export async function textShows(page: Page, file: string): Promise<void> {
  await expect(frontTab(page)).toHaveText(new RegExp(literally(file)));
  await expect(sheet(page).locator("canvas").first()).toBeVisible();
}

/** The page text of `file` as the app stored it, in the first project. */
export async function storedSheet(page: Page, file: string): Promise<PageText> {
  await saved(page);
  const id = await documentId(page, firstProject, file);
  const folder = await projectFolder(page, firstProject);
  const texts = parseTexts(JSON.stringify(await storedJson(page, `${folder}/.localguard/${READER}/text/${id}.json`)), 1);
  const text = typeof texts === "string" ? undefined : texts.pages[0];
  if (text === undefined) throw new Error(`The stored page text of ${file} can't be read`);
  return text;
}

/** Drags over the letters `letters` of the text at `path`, which is in front, from the middle of the first to that of the last. */
async function dragOver(page: Page, path: string, source: string, { find, nth }: Letters): Promise<void> {
  const { chars } = await storedSheet(page, basename(path));
  const { entries } = readSource(source);
  let from = -1;
  for (let n = 0; n < nth; n++) from = source.indexOf(find, from + 1);
  const inside = entries.flatMap((entry, at) => (entry.from >= from && entry.from < from + find.length ? [chars[at]?.box] : [])).filter((box) => box !== undefined);
  const [first, last] = [inside[0], inside.at(-1)];
  if (from === -1 || first === undefined || last === undefined) throw new Error(`${find} is not in the text`);
  const middle = ({ x0, y0, x1, y1 }: typeof first) => [(x0 + x1) / 2, (y0 + y1) / 2] as const;
  const start = await toScreen(page, 1, ...middle(first));
  await page.mouse.move(...start);
  await page.mouse.down();
  const [endX, endY] = middle(last);
  const [startX, startY] = middle(first);
  const k = await page.locator("#page-1").evaluate((frame, wide) => frame.getBoundingClientRect().width / wide, textSheet.width);
  await page.mouse.move(start[0] + (endX - startX) * k, start[1] + (endY - startY) * k, { steps: 5 });
  await page.mouse.up();
}

/** Marks the letters `letters` of the text at `path`, which is in front, as `type`. */
export async function markLetters(page: Page, path: string, source: string, letters: Letters, type: string): Promise<void> {
  // A drag selects nothing until the text has reached the page, so drag until the picker opens.
  await expect(async () => {
    await dragOver(page, path, source, letters);
    await expect(page.getByRole("combobox", { name: /^Type for / })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await pickType(page, type);
}
