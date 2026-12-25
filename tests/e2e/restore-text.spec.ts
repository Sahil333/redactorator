// Restore from text (docs/designs/pseudonyms-and-restore.md, Technical Plan, sections 7 and 8, and
// slice S5): CUJs 6, 7, 9, 10, 14, 15 and 16, the markdown view's inert links, images and raw
// HTML, a file that is not UTF-8, the restore tab's controls, and the keyboard.
import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { errorText, notPlainText } from "../../app/errors";
import {
  aJaneRoe,
  approve,
  downloadButton,
  eyeButton,
  firstProject,
  fixturePath,
  frontTab,
  letterA,
  letterB,
  marks,
  markText,
  modeButton,
  notice,
  notifications,
  openApp,
  openPdf,
  openStandIns,
  pickType,
  projectFolder,
  restoreButton,
  restoreDialog,
  restorePasted,
  restoreResult as result,
  saved,
  saveFile,
  setMode,
  show,
  showCleaned,
  showOriginal,
  standInRows,
  storedFiles,
  storedText,
  tabTo,
  unnamed,
  writeStored,
  type PointBox,
  asks,
  hideAll,
} from "./app";
import { test } from "./coverage";

// pseudonym-two-values.pdf: "Please call Jane Roe 0161 496 0123 before noon today."
const twoValues = fixturePath("fixtures/pseudonym-two-values.pdf");
const janeRoe: PointBox = [133.4, 79.1, 184.7, 95.6];
const phone: PointBox = [188.1, 79.1, 268.1, 95.6];
// pseudonym-rise.pdf: "Augustina Pemberton".
const rise = fixturePath("fixtures/pseudonym-rise.pdf");
const augustina: PointBox = [128.7, 76.1, 244.1, 92.6];

const banner = (page: Page) => page.getByRole("banner");
const tabs = (page: Page) => page.getByRole("tablist", { name: "Open tabs" });
const panel = (page: Page) => page.getByRole("tabpanel");
const highlights = (page: Page) => result(page).locator("mark");
const downloadResult = (page: Page) => banner(page).getByRole("button", { name: "Download restored text" });
const copyButton = (page: Page) => panel(page).getByRole("button", { name: "Copy restored text" });
/** The live region beside the copy button, which tells a screen reader of each copy. */
const copiedAnnouncement = (page: Page) => copyButton(page).locator("xpath=following-sibling::p[@aria-live='polite']");
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
const notSaved = "This result is not saved.";

/** A project with "Jane Roe" as Person and the phone number as Phone, whose pseudonymised file gave PERSON_1 and PHONE_1. */
async function pseudonymised(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, phone, "Phone");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await openStandIns(page);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe", "Person", "1 place in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
  await show(page, "pseudonym-two-values.pdf");
}

/** Opens Restore and chooses a file named `name` that holds `content`. */
async function chooseFile(page: Page, name: string, content: string | Buffer): Promise<void> {
  await restoreButton(page).click();
  const mimeType = name.endsWith(".md") ? "text/markdown" : "text/plain";
  await restoreDialog(page).getByLabel("Choose a file").setInputFiles({ name, mimeType, buffer: typeof content === "string" ? Buffer.from(content) : content });
}

/** Saves the restore result in front with Download, and returns the name it was saved under and its text. */
async function savedResult(page: Page): Promise<{ readonly name: string; readonly text: string }> {
  const path = await saveFile(page, () => downloadResult(page).click());
  return { name: path.split("/").pop() ?? "", text: await readFile(path, "utf8") };
}

test("CUJ 6: a pasted reply opens in a tab, formatted, with Jane Roe in bold and highlighted; a notification counts it; the download is the restored markdown", async ({ page }) => {
  await pseudonymised(page);

  await restorePasted(page, "**PERSON\\_1**'s lease ends in May");

  await expect(result(page)).toHaveText("Jane Roe's lease ends in May");
  await expect(result(page).locator("strong")).toHaveText("Jane Roe");
  await expect(result(page).locator("strong mark")).toHaveText("Jane Roe");
  await expect(panel(page)).toContainText(notSaved);
  await expect(notice(page, "Restored 1 stand-in. This result is not saved.")).toBeVisible();
  // Italics and Restore's icon mark the tab as a restore result.
  await expect(frontTab(page)).toHaveCSS("font-style", "italic");
  await expect(frontTab(page).locator("svg")).toHaveCount(1);
  expect(await savedResult(page)).toEqual({ name: "Restored reply.md", text: "**Jane Roe**'s lease ends in May" });
});

test("CUJ 7: a .md file with stand-ins, a table and a link shows formatted with the real values; the link can't be clicked; the download is the restored source", async ({ page }) => {
  await pseudonymised(page);
  const source = "# Calls for PERSON_1\r\n\r\n| Name | Phone |\r\n| --- | --- |\r\n| PERSON_1 | PHONE\\_1 |\r\n\r\nSee [the file of PERSON_1](https://example.com/files/1).\r\n";

  await chooseFile(page, "notes.md", source);

  await expect(frontTab(page)).toHaveText("notes.md");
  await expect(result(page).getByRole("heading", { level: 1 })).toHaveText("Calls for Jane Roe");
  await expect(result(page).getByRole("table").getByRole("row").last().getByRole("cell")).toHaveText(["Jane Roe", "0161 496 0123"]);
  await expect(result(page).getByRole("link")).toHaveCount(0);
  await expect(result(page)).toContainText("See the file of Jane Roe (https://example.com/files/1).");
  await expect(highlights(page)).toHaveText(["Jane Roe", "Jane Roe", "0161 496 0123", "Jane Roe"]);
  await expect(notice(page, "Restored 4 stand-ins. This result is not saved.")).toBeVisible();
  expect(await savedResult(page)).toEqual({
    name: "notes-restored.md",
    text: "# Calls for Jane Roe\r\n\r\n| Name | Phone |\r\n| --- | --- |\r\n| Jane Roe | 0161 496 0123 |\r\n\r\nSee [the file of Jane Roe](https://example.com/files/1).\r\n",
  });
});

test("CUJ 9: a stand-in given before the value's type changed still restores to its value", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());
  await setMode(page, "Pseudonymise");
  await show(page, "letter-b.pdf");
  await hideAll(page);
  await showCleaned(page);
  await showOriginal(page);

  // The value, typed again as an Address in B, is written there as an Address from now on.
  await marks(page).getByRole("button", { name: /^Change type of / }).first().click();
  await pickType(page, "Address");
  await showCleaned(page);
  await openStandIns(page);
  // Letter A still marks it as a Person.
  expect((await standInRows(page)).map(([standIn]) => standIn)).toEqual(["PERSON_1", "ADDRESS_1"]);

  await restorePasted(page, "PERSON_1 now lives at ADDRESS_1.");

  // Each restores to the value as it was first given its stand-in, in letter B, whose files gave
  // them: a file gives its own document's values stand-ins (docs/designs/phased-workbench.md, slice 2).
  await expect(result(page)).toHaveText("JANE ROE now lives at JANE ROE.");
  await expect(notice(page, "Restored 2 stand-ins. This result is not saved.")).toBeVisible();
});

test("CUJ 10: a removed mark's stand-in still restores, and the value marked again after undo and redo is written with it", async ({ page }) => {
  await pseudonymised(page);
  await showOriginal(page);
  await marks(page).filter({ hasText: "Jane Roe" }).getByRole("button", { name: /^Remove mark / }).click();
  await expect(marks(page)).toHaveCount(1);

  await restorePasted(page, "PERSON_1 called from PHONE_1.");
  await expect(result(page)).toHaveText("Jane Roe called from 0161 496 0123.");

  await show(page, "pseudonym-two-values.pdf");
  const undo = banner(page).getByRole("button", { name: "Undo" });
  const redo = banner(page).getByRole("button", { name: "Redo" });
  for (let round = 0; round < 3; round++) {
    await undo.click();
    await expect(marks(page)).toHaveCount(2);
    await redo.click();
    await expect(marks(page)).toHaveCount(1);
  }
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await openStandIns(page);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe", "Person", "1 place in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
  // No other value was given the stand-in.
  const table = await storedText(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`);
  expect([...(table ?? "").matchAll(/"standIn":\s*"([A-Z_0-9]+)"/g)].map(([, standIn]) => standIn)).toEqual(["PERSON_1", "PHONE_1"]);
});

test("CUJ 14: a stand-in the project did not give stays as it is, and nothing is said about it", async ({ page }) => {
  await pseudonymised(page);

  await restorePasted(page, "PERSON_1 met PERSON_9 and PHONE_2.");

  await expect(result(page)).toHaveText("Jane Roe met PERSON_9 and PHONE_2.");
  await expect(highlights(page)).toHaveText(["Jane Roe"]);
  await expect(notice(page, "Restored 1 stand-in. This result is not saved.")).toBeVisible();
  await expect(notifications(page)).not.toContainText("PERSON_9");

  await restorePasted(page, "PERSON_9 alone");
  await expect(result(page)).toHaveText("PERSON_9 alone");
  await expect(notice(page, "No stand-ins of this project were found. This result is not saved.")).toBeVisible();
});

test("CUJ 15: in the wrong project, the dialog names the open project and its values are put back, with no warning", async ({ page }) => {
  await pseudonymised(page);
  await banner(page).getByRole("link", { name: "Projects" }).click();
  await page.getByLabel("New project").setInputFiles(rise);
  await expect(banner(page)).toContainText(unnamed(2));
  await markText(page, 1, augustina, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);

  await restoreButton(page).click();
  await expect(restoreDialog(page)).toContainText(`The stand-ins of the project “${unnamed(2)}” are replaced with their values.`);
  await restoreDialog(page).getByRole("textbox", { name: "Reply" }).fill("PERSON_1's lease ends in May");
  await restoreDialog(page).getByRole("button", { name: "Restore", exact: true }).click();

  await expect(result(page)).toHaveText("Augustina Pemberton's lease ends in May");
  await expect(notice(page, "Restored 1 stand-in. This result is not saved.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("CUJ 16: after a reload the restore tab is gone, and nothing of the reply or the result is stored", async ({ page }) => {
  await pseudonymised(page);
  const reply = "Ticket QX-58213-RESTORE for PERSON_1";

  await restorePasted(page, reply);
  await expect(result(page)).toHaveText("Ticket QX-58213-RESTORE for Jane Roe");
  await saved(page);
  await page.reload();

  await expect(tabs(page).getByRole("tab")).toHaveText(["pseudonym-two-values.pdf"]);
  const stored = [...(await storedFiles(page)).entries()].filter(([, bytes]) => Buffer.from(bytes).includes("QX-58213-RESTORE"));
  expect(stored.map(([path]) => path)).toEqual([]);
  const browserStorage = await page.evaluate(() => [...Object.values(sessionStorage), ...Object.values(localStorage)].join(" "));
  expect(browserStorage).not.toContain("QX-58213-RESTORE");
});

test("a restore tab holds no image element and no link target; links, images and raw HTML show as text", async ({ page }) => {
  await pseudonymised(page);
  const reply = [
    // An address in angle brackets may hold a space, so a restored value stays in it.
    "A [link to PERSON_1](<https://example.com/PERSON_1>) and <https://example.com/autolink>.",
    "",
    "![photo of PERSON_1](https://example.com/photo.png)",
    "",
    '<a href="https://example.com/raw">raw link</a> <img src="https://example.com/raw.png" alt="raw image"> <script>alert(1)</script>',
    "",
    "[ref]: https://example.com/reference",
    "A [reference][ref] and a footnote[^1].",
    "",
    "[^1]: The note of PERSON_1.",
  ].join("\n");

  await restorePasted(page, reply);

  await expect(result(page)).toContainText("A link to Jane Roe (https://example.com/Jane%20Roe)");
  await expect(result(page)).toContainText("Image: photo of Jane Roe (https://example.com/photo.png)");
  await expect(result(page)).toContainText('<a href="https://example.com/raw">raw link</a> <img src="https://example.com/raw.png" alt="raw image"> <script>alert(1)</script>');
  await expect(result(page)).toContainText("A reference (https://example.com/reference)");
  // An address written as its link's text shows once.
  await expect(result(page)).toContainText("and https://example.com/autolink.");
  expect(await page.locator("body img").count()).toBe(0);
  expect(await panel(page).locator("[href], [src], script, iframe, object, embed").count()).toBe(0);
  await expect(highlights(page)).toHaveText(["Jane Roe", "Jane Roe", "Jane Roe"]);
});

test("a .txt file shows as plain text with its values highlighted; a file that is not UTF-8 is refused and opens no tab", async ({ page }) => {
  await pseudonymised(page);

  await chooseFile(page, "reply.txt", Buffer.from([0x50, 0x45, 0x52, 0x53, 0x4f, 0x4e, 0x5f, 0x31, 0x20, 0xff, 0xfe]));
  await expect(restoreDialog(page).getByRole("alert")).toHaveText(notPlainText);
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await restoreDialog(page).getByRole("button", { name: "Cancel" }).click();

  await chooseFile(page, "reply.txt", "﻿**PERSON_1** & <b>PHONE_1</b>\n");
  await expect(frontTab(page)).toHaveText("reply.txt");
  await expect(result(page)).toHaveText("﻿**Jane Roe** & <b>0161 496 0123</b>\n");
  await expect(highlights(page)).toHaveText(["Jane Roe", "0161 496 0123"]);
  expect(await savedResult(page)).toEqual({ name: "reply-restored.txt", text: "﻿**Jane Roe** & <b>0161 496 0123</b>\n" });
});

test("in a restore tab the switch, the eye and Approve are dimmed and Download saves the result; closing the tab discards it", async ({ page }) => {
  await pseudonymised(page);
  await restorePasted(page, "PERSON_1");

  await expect(modeButton(page, "Pseudonymise")).toBeDisabled();
  await expect(modeButton(page, "Redact")).toBeDisabled();
  await expect(eyeButton(page)).toBeDisabled();
  // The phase band, with Approve, belongs to a document's tab.
  await expect(page.getByRole("region", { name: "Phase" })).toHaveCount(0);
  await expect(downloadButton(page)).toHaveCount(0);
  await expect(downloadResult(page)).toBeEnabled();

  await tabs(page).getByRole("button", { name: "Close Pasted reply" }).click();
  await expect(tabs(page).getByRole("tab")).toHaveText(["Stand-ins", "pseudonym-two-values.pdf"]);
  await expect(frontTab(page)).toHaveText("pseudonym-two-values.pdf");
  await expect(modeButton(page, "Pseudonymise")).toBeEnabled();
  await expect(downloadButton(page)).toBeEnabled();
  // A restore works in Redact too, and its tab stays when the switch changes.
  await setMode(page, "Redact");
  await restorePasted(page, "PHONE_1");
  await expect(result(page)).toHaveText("0161 496 0123");
});

test("Copy puts a restored text on the clipboard as it would be saved, shows Copied for two seconds and tells a screen reader; a copy that fails says so", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await pseudonymised(page);

  // A pasted reply is copied as its markdown source, the same as its download.
  await restorePasted(page, "**PERSON\\_1**'s lease ends in May");
  await expect(copyButton(page)).toHaveText("");
  await expect(copiedAnnouncement(page)).toHaveText("");
  await copyButton(page).click();
  await expect(copyButton(page)).toHaveText("Copied");
  await expect(copiedAnnouncement(page)).toHaveText("Restored text copied.");
  expect(await clipboard(page)).toBe("**Jane Roe**'s lease ends in May");
  // A second copy while Copied shows is said again: its sentence is a new element.
  const firstSaid = await copiedAnnouncement(page).locator("span").elementHandle();
  await copyButton(page).click();
  await expect.poll(() => firstSaid?.evaluate((said) => said.isConnected)).toBe(false);
  await expect(copiedAnnouncement(page)).toHaveText("Restored text copied.");
  await expect(copyButton(page)).toHaveText("", { timeout: 4000 });
  await expect(copiedAnnouncement(page)).toHaveText("");

  // A .md file as its source, and a .txt file from the keyboard.
  await chooseFile(page, "notes.md", "# Calls for PERSON_1\n");
  await expect(frontTab(page)).toHaveText("notes.md");
  await copyButton(page).click();
  await expect(copyButton(page)).toHaveText("Copied");
  expect(await clipboard(page)).toBe("# Calls for Jane Roe\n");
  await chooseFile(page, "reply.txt", "Call PHONE_1\n");
  await expect(frontTab(page)).toHaveText("reply.txt");
  await copyButton(page).press("Enter");
  await expect(copyButton(page)).toHaveText("Copied");
  expect(await clipboard(page)).toBe("Call 0161 496 0123\n");

  // A clipboard that refuses, while the last copy's Copied still shows: the notification area says so, and Copied goes.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
  });
  await copyButton(page).click();
  await expect(notice(page, "The restored text could not be copied. Try again.")).toBeVisible();
  await expect(copyButton(page)).toHaveText("");
  await expect(copiedAnnouncement(page)).toHaveText("");
  expect(await clipboard(page)).toBe("Call 0161 496 0123\n");
});

test("Restore is off while the stand-ins file cannot be read", async ({ page }) => {
  await pseudonymised(page);
  const file = `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`;
  await saved(page);
  await writeStored(page, file, "not a table");
  await page.reload();
  await expect(page.getByRole("alert")).toHaveText(errorText({ code: "stand-ins-unreadable" }) ?? "");

  await expect(restoreButton(page)).toBeDisabled();
  await setMode(page, "Redact");
  await expect(restoreButton(page)).toBeDisabled();
});

test("from the keyboard: Restore opens its dialog, which holds focus, restores, and gives focus back; the tab is reached with the arrow keys", async ({ page }) => {
  await pseudonymised(page);
  await tabTo(page, restoreButton(page));
  await page.keyboard.press("Enter");

  const reply = restoreDialog(page).getByRole("textbox", { name: "Reply" });
  await expect(reply).toBeFocused();
  await expect(restoreDialog(page)).toHaveAccessibleDescription(/Paste the AI's reply, or choose a \.txt, \.md or \.pdf file\./);
  // Focus stays in the dialog, going round its controls either way.
  for (const key of ["Tab", "Tab", "Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => document.activeElement?.closest("dialog") !== null && document.activeElement?.closest("dialog") !== undefined)).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(restoreDialog(page)).toHaveCount(0);
  await expect(restoreButton(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await reply.fill("PERSON_1");
  await page.keyboard.press("Tab");
  await expect(restoreDialog(page).getByLabel("Choose a file")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(restoreDialog(page).getByRole("button", { name: "Restore", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(restoreButton(page)).toBeFocused();
  await expect(frontTab(page)).toHaveText("Pasted reply");

  await frontTab(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(frontTab(page)).toHaveText("pseudonym-two-values.pdf");
  await page.keyboard.press("ArrowRight");
  await expect(frontTab(page)).toHaveText("Pasted reply");
  await expect(result(page)).toHaveAccessibleName("Pasted reply");
  await tabTo(page, result(page));
});
