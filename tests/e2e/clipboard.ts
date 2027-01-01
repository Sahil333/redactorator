// The computer's clipboard as a user has it, filled by copying and read by pasting in a page of its
// own, so that no test is granted the permission to write it: with that, Chrome may no longer ask for
// a recent press (docs/designs/text-documents.md, section 8).
import { writeFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { textFile } from "./textFiles";

/** Runs `work` with a text box in a page of its own beside the app's, then closes it. */
async function inTextBox<T>(page: Page, work: (notes: Page) => Promise<T>): Promise<T> {
  const notes = await page.context().newPage();
  await notes.setContent("<textarea autofocus></textarea>");
  const done = await work(notes);
  await notes.close();
  await page.bringToFront();
  return done;
}

/** Copies `text`, as from an email. */
export const copyElsewhere = (page: Page, text: string): Promise<void> =>
  inTextBox(page, async (notes) => {
    await notes.getByRole("textbox").fill(text);
    await notes.keyboard.press("ControlOrMeta+a");
    await notes.keyboard.press("ControlOrMeta+c");
  });

/** What pasting gives now. */
export const pastedElsewhere = (page: Page): Promise<string> =>
  inTextBox(page, async (notes) => {
    await notes.getByRole("textbox").focus();
    await notes.keyboard.press("ControlOrMeta+v");
    return notes.getByRole("textbox").inputValue();
  });

/** What pasting gives now, as a file the outside checker can judge. */
export async function clipboardFile(page: Page): Promise<string> {
  const path = await textFile("clipboard.txt", "");
  await writeFile(path, await pastedElsewhere(page));
  return path;
}

export const pasteButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Paste text", exact: true });

export const pasteDialog = (page: Page) => page.getByRole("dialog", { name: /^Paste text into/ });

/** Opens "Paste text", puts `text` in its box and adds it, under `name` if one is given; waits for the dialog to close. */
export async function pasteText(page: Page, text: string, name?: string): Promise<void> {
  await pasteButton(page).click();
  await pasteDialog(page).getByRole("textbox", { name: "Text" }).fill(text);
  if (name !== undefined) await pasteDialog(page).getByRole("textbox", { name: "Name" }).fill(name);
  await pasteDialog(page).getByRole("button", { name: "Add" }).click();
  await expect(pasteDialog(page)).toHaveCount(0);
}
