// Pasting an email and copying it cleaned (docs/designs/text-documents.md, slice 4): the whole way to
// a restored reply, the paste dialog and its refusals, a raw email in Restore, and each row of Copy's table.
import { expect, type Page } from "@playwright/test";
import {
  aJaneRoe, approve, documentButtons, downloadVersionFile, hideAll, letterA, marks, markText, messageWith, newVersion, oneWordPdf, openApp, openPdf,
  phaseBand, printTypes, proposalGate, restoreButton, restoreDialog, restorePasted, restoreResult, saved, show, skipButton, storedFiles, unnamed, writeStored,
} from "./app";
import { accountIdOf, documentsUsed, newIdentity, signedOut, signInAs } from "./account";
import { runAuto } from "./auto";
import { clipboardFile, copyElsewhere, pasteButton, pastedElsewhere, pasteDialog, pasteText } from "./clipboard";
import { test } from "./coverage";
import { failWritesTo, holdApprovalSearch, holdWrites, restoreWrites } from "./fakes";
import { judge } from "./oracle";
import { markLetters, textFile, textShows } from "./textFiles";

const NAME = "Rajesh Sharma";
const PAN = "ABCPS1234F";
const email = `Dear ${NAME},\n\nPAN: ${PAN}\n\n> On Monday ${NAME} wrote\n> to us.\n`;
const notCopied = "Not copied. Your clipboard may still hold the original text. Press Copy again, or use Download.";

const textBox = (page: Page) => pasteDialog(page).getByRole("textbox", { name: "Text" });
const nameBox = (page: Page) => pasteDialog(page).getByRole("textbox", { name: "Name" });
const addButton = (page: Page) => pasteDialog(page).getByRole("button", { name: /^Add/ });
const copyButton = (page: Page) => phaseBand(page).getByRole("button", { name: /^Cop/ });
const copyItem = (page: Page, choice: "pseudonymised" | "redacted") => page.getByRole("menuitem", { name: `Copy ${choice}` });
const copiedSaid = (page: Page) => phaseBand(page).locator("p[aria-live='polite']").filter({ hasText: /copied|Copying/ });

/** Presses Copy, then the text chosen. */
async function copy(page: Page, choice: "pseudonymised" | "redacted"): Promise<void> {
  await copyButton(page).click();
  await copyItem(page, choice).click();
}

/** The ranges of the email's hidden values, with what is put for the name and for the PAN. */
const hidden = (name: string, pan: string) => [
  { at: [5, 18] as const, put: name },
  { at: [email.indexOf(PAN), email.indexOf(PAN) + PAN.length] as const, put: pan },
  { at: [email.lastIndexOf(NAME), email.lastIndexOf(NAME) + NAME.length] as const, put: name },
];

/** Opens the app with a PDF's project, adds the email to it by pasting, hides its name and its PAN, and approves it; gives a file of the email. */
async function approvedEmail(page: Page, { labels = false }: { readonly labels?: boolean } = {}): Promise<string> {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await pasteText(page, email, "notice");
  await textShows(page, "notice.txt");
  const path = await textFile("notice.txt", email);
  await runAuto(page);
  await markLetters(page, path, email, { find: NAME, nth: 1 }, "Person");
  if (labels) await printTypes(page);
  await approve(page, undefined);
  return path;
}

test("an email pasted, cleaned and copied into an AI tool comes back with its names restored", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await copyElsewhere(page, email);

  await pasteButton(page).click();
  await expect(textBox(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(textBox(page)).toHaveValue(email);
  await nameBox(page).fill("Notice 142(1)");
  await addButton(page).click();

  await expect(pasteDialog(page)).toHaveCount(0);
  await textShows(page, "Notice 142(1).txt");
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^Notice 142\(1\)\.txtText/]);
  const path = await textFile("Notice 142(1).txt", email);
  await runAuto(page);
  await markLetters(page, path, email, { find: NAME, nth: 1 }, "Person");
  await approve(page, undefined);
  await copy(page, "pseudonymised");
  await expect(copyButton(page)).toHaveText("Copied");
  await judge(path, await clipboardFile(page), [{ check: "text-exact", ranges: hidden("PERSON_1", "PAN_1") }, { check: "text-absent", values: [NAME, PAN] }]);

  await restorePasted(page, "Sir, **PERSON_1** (PAN_1) has replied.");

  await expect(restoreResult(page)).toHaveText(`Sir, ${NAME} (${PAN}) has replied.`);
});

test("the button says Paste text on hover; the name is filled in with the time, and a name's slash or leading dot is no folder or hidden file", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await expect(pasteButton(page)).toHaveAttribute("title", "Paste text");

  await pasteButton(page).click();
  await expect(pasteDialog(page)).toHaveAccessibleName(`Paste text into “${unnamed(1)}”`);
  await expect(nameBox(page)).toHaveValue(/^Pasted text \d{4}-\d\d-\d\d \d\d\.\d\d$/);
  await expect(pasteDialog(page)).toContainText("0 / 300,000");
  // A browser's online spell check would send the text out.
  await expect(textBox(page)).toHaveJSProperty("spellcheck", false);
  await expect(addButton(page)).toBeDisabled();
  await textBox(page).fill(" \n ");
  await expect(addButton(page)).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(pasteDialog(page)).toHaveCount(0);
  await expect(pasteButton(page)).toBeFocused();

  await pasteText(page, email, ".Notice 12/2026");
  await pasteText(page, `${email}Again.`, " .. ");

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^Notice 12-2026\.txt/, /^Pasted text [-\d]+ \d\d\.\d\d\.txt/]);
});

test("a text over the limit shows its count with an error icon and can't be added; shortened, it can", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await pasteButton(page).click();

  // Each emoji is one character, however it is stored.
  await textBox(page).fill(`${"a ".repeat(149_999)}a\u{1F64F}\u{1F64F}`);

  await expect(pasteDialog(page)).toContainText("300,001 / 300,000");
  await expect(pasteDialog(page).getByRole("status")).toHaveText("Too long");
  await expect(pasteDialog(page).locator("svg")).toBeVisible();
  await expect(addButton(page)).toBeDisabled();
  await textBox(page).press("ControlOrMeta+End");
  await textBox(page).press("Backspace");
  await expect(pasteDialog(page)).toContainText("300,000 / 300,000");
  await expect(pasteDialog(page).locator("svg")).toHaveCount(0);
  await addButton(page).click();
  await expect(pasteDialog(page)).toHaveCount(0);
  await expect(documentButtons(page)).toHaveCount(2);
});

test("while a text is added nothing closes the dialog; a full disk refuses it and the text stays to be added again", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  await pasteButton(page).click();
  await textBox(page).fill(email);
  await nameBox(page).fill("notice");

  await failWritesTo(page, /^notice\.txt$/);
  await addButton(page).click();
  await expect(pasteDialog(page).getByRole("alert")).toHaveText("This text could not be saved: check that the disk has space.");
  await expect(textBox(page)).toHaveValue(email);
  await expect(nameBox(page)).toHaveValue("notice");
  await restoreWrites(page);

  const release = await holdWrites(page, "notice.txt");
  await addButton(page).click();
  await expect(addButton(page)).toHaveText("Adding…");
  await expect(pasteDialog(page).getByRole("button", { name: "Cancel" })).toBeDisabled();
  await expect(textBox(page)).not.toBeEditable();
  for (let presses = 0; presses < 3; presses++) await page.keyboard.press("Escape");
  await expect(pasteDialog(page)).toBeVisible();
  await expect(pasteDialog(page).getByRole("alert")).toHaveCount(0);
  await release();
  await expect(pasteDialog(page)).toHaveCount(0);
  await textShows(page, "notice.txt");
});

test.describe("on a free account", () => {
  test.use(signedOut);

  test("a paste uses one free document; with no connection, and with none left, it is refused and the text stays", async ({ page }) => {
    await signInAs(page, newIdentity("email"));
    await documentsUsed(page, 8);
    await openApp(page, "/", { account: await accountIdOf(page) });
    await openPdf(page, oneWordPdf);
    await expect(page.getByText("1 free document left.")).toBeVisible();
    await pasteButton(page).click();
    await textBox(page).fill(email);

    await page.route("**/api/v1/documents/claim", (route) => route.abort());
    await addButton(page).click();
    await expect(pasteDialog(page).getByRole("alert")).toHaveText("We couldn't reach our server to count this document: try again.", { timeout: 10_000 });
    await expect(textBox(page)).toHaveValue(email);
    await page.unroute("**/api/v1/documents/claim");
    await addButton(page).click();
    await expect(pasteDialog(page)).toHaveCount(0);
    await expect(documentButtons(page)).toHaveCount(2);
    await expect(page.getByText("You have used your 10 free documents.")).toBeVisible();

    await pasteButton(page).click();
    await textBox(page).fill(`${email}Again.`);
    await addButton(page).click();

    await expect(pasteDialog(page).getByRole("alert")).toHaveText("You have used your 10 free documents. Upgrade");
    await expect(textBox(page)).toHaveValue(`${email}Again.`);
    await expect(documentButtons(page)).toHaveCount(2);
  });

  test("a first project started with a paste uses one free document; with no connection no project is made and the text stays", async ({ page }) => {
    await signInAs(page, newIdentity("email"));
    await openApp(page, "/", { account: await accountIdOf(page) });
    await startButton(page).click();
    await textBox(page).fill(email);

    await page.route("**/api/v1/documents/claim", (route) => route.abort());
    await addButton(page).click();
    await expect(pasteDialog(page).getByRole("alert")).toHaveText("We couldn't reach our server to count this document: try again.", { timeout: 10_000 });
    await expect(textBox(page)).toHaveValue(email);
    await expect(page.getByText("10 free documents left.")).toBeVisible();
    await page.unroute("**/api/v1/documents/claim");
    await addButton(page).click();

    await expect(documentButtons(page)).toHaveCount(1);
    await expect(page.getByText("9 free documents left.")).toBeVisible();
  });
});

test("a raw email pasted in Restore opens no tab, and Paste text takes it to the paste dialog", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await restoreButton(page).click();
  const reply = restoreDialog(page).getByRole("textbox", { name: "Reply" });
  await expect(reply).toHaveJSProperty("spellcheck", false);
  await reply.fill(email);

  await restoreDialog(page).getByRole("button", { name: "Restore", exact: true }).click();

  await expect(restoreDialog(page).getByRole("alert")).toHaveText("No stand-ins of this project are in this text.");
  await expect(page.getByRole("tab", { name: "Pasted reply" })).toHaveCount(0);
  await restoreDialog(page).getByRole("button", { name: "Paste text" }).click();
  await expect(restoreDialog(page)).toHaveCount(0);
  await expect(textBox(page)).toHaveValue(email);
  await nameBox(page).fill("notice");
  await addButton(page).click();
  await textShows(page, "notice.txt");
});

/** Goes back to the projects page. */
async function goHome(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByLabel("New project")).toBeEnabled();
}

const startButton = (page: Page) => page.getByRole("main").getByRole("button", { name: "Paste text", exact: true });

test("the first project ever can be started with a pasted text; when it can't be stored the text stays and no project is left", async ({ page }) => {
  await openApp(page);
  await startButton(page).click();
  await expect(pasteDialog(page)).toHaveAccessibleName("Paste text into a new project");
  await textBox(page).fill(email);
  await nameBox(page).fill("notice");

  await failWritesTo(page, /^notice\.txt$/);
  await addButton(page).click();
  await expect(pasteDialog(page).getByRole("alert")).toHaveText("This text could not be saved: check that the disk has space.");
  await expect(textBox(page)).toHaveValue(email);
  await expect(page.getByText("to start a project")).toBeVisible();
  expect([...(await storedFiles(page)).keys()].filter((path) => path.endsWith(".txt"))).toEqual([]);
  await restoreWrites(page);
  await addButton(page).click();

  await textShows(page, "notice.txt");
  await expect(pasteDialog(page)).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("button", { name: `Rename ${unnamed(1)}` })).toBeVisible();
  await expect(documentButtons(page)).toHaveText([/^notice\.txtText/]);
});

test("the New project tile's icon starts another project with a pasted text, and the rest of the tile still chooses files", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await goHome(page);
  await expect(startButton(page)).toHaveAttribute("title", "Paste text");

  await startButton(page).click();
  await page.keyboard.press("Escape");
  await expect(pasteDialog(page)).toHaveCount(0);
  await expect(startButton(page)).toBeFocused();
  await startButton(page).click();
  await textBox(page).fill(email);
  await nameBox(page).fill("notice");
  await addButton(page).click();

  await textShows(page, "notice.txt");
  await expect(page.getByRole("banner").getByRole("button", { name: `Rename ${unnamed(2)}` })).toBeVisible();
  await goHome(page);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByText("New project", { exact: true }).click()]);
  expect(chooser.isMultiple()).toBe(true);
});

test("Copy is a text's main button with Download beside it, and gives the redacted text, with labels when they are on", async ({ page }) => {
  const path = await approvedEmail(page, { labels: true });
  await expect(phaseBand(page).getByRole("button")).toHaveText(["Copy", "Download"]);

  await copyButton(page).click();
  await expect(page.getByRole("menu", { name: "Copy" }).getByRole("menuitem")).toHaveText(["PseudonymisedNames can be put back in the reply", "RedactedNames can't be put back"]);
  await copyItem(page, "redacted").click();

  await expect(copyButton(page)).toHaveText("Copied");
  await expect(copiedSaid(page)).toHaveText("Redacted text copied.");
  await expect(copyButton(page)).toHaveText("Copy", { timeout: 4000 });
  const copied = await clipboardFile(page);
  await judge(path, copied, [{ check: "text-exact", ranges: hidden("[PERSON]", "[PAN]") }, { check: "text-absent", values: [NAME, PAN] }]);
  // A PDF has no Copy.
  await show(page, "one-word.pdf");
  await skipButton(page).click();
  await approve(page, undefined);
  await expect(phaseBand(page).getByRole("button")).toHaveText(["Download"]);
});

test("a copy whose text takes longer to make than a press allows is made, also with the user gone to another window, and says to wait", async ({ page }) => {
  test.setTimeout(60_000);
  const path = await approvedEmail(page);
  await copyElsewhere(page, email);
  const release = await holdWrites(page, "pseudonymised.txt");

  await copy(page, "pseudonymised");

  await expect(copyButton(page)).toHaveText("Copying…");
  await expect(copyButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(phaseBand(page).getByText("Don't paste yet.", { exact: true })).toBeVisible();
  await expect(copiedSaid(page)).toHaveText("Copying. Don't paste yet.");
  expect(await pastedElsewhere(page)).toBe(email);
  // Chrome counts a press as recent for five seconds.
  await page.waitForTimeout(6000);
  const elsewhere = await page.context().newPage();
  await elsewhere.bringToFront();
  await release();
  await expect(copyButton(page)).toHaveText("Copied");
  await elsewhere.close();
  await expect(phaseBand(page).getByText("Don't paste yet.", { exact: true })).toHaveCount(0);
  await judge(path, await clipboardFile(page), [{ check: "text-exact", ranges: hidden("PERSON_1", "PAN_1") }]);
});

test("a copy that fails says the clipboard may still hold the original, which it does, until a copy works", async ({ page }) => {
  const path = await approvedEmail(page);
  await copyElsewhere(page, email);

  // The text can't be kept, so it is not given out.
  await failWritesTo(page, /^pseudonymised\.txt$/);
  await copy(page, "pseudonymised");
  await expect(messageWith(page, notCopied)).toContainText(`${notCopied} Your latest changes could not be saved.`);
  await expect(copyButton(page)).toHaveText("Copy");
  expect(await pastedElsewhere(page)).toBe(email);
  await restoreWrites(page);
  // It stays with another document in front.
  await show(page, "one-word.pdf");
  await expect(messageWith(page, notCopied)).toBeVisible();
  await show(page, "notice.txt");

  // Chrome refuses the clipboard.
  await page.evaluate(() => {
    const { write } = Clipboard.prototype;
    Clipboard.prototype.write = () => {
      Clipboard.prototype.write = write;
      return Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
    };
  });
  await copy(page, "redacted");
  await expect(messageWith(page, notCopied)).not.toContainText("could not be saved");
  expect(await pastedElsewhere(page)).toBe(email);

  await copy(page, "pseudonymised");
  await expect(copyButton(page)).toHaveText("Copied");
  await expect(messageWith(page, notCopied)).toHaveCount(0);
  await judge(path, await clipboardFile(page), [{ check: "text-exact", ranges: hidden("PERSON_1", "PAN_1") }]);
});

test("Copy asks first when a value hidden in another document is readable: closed, it copies nothing; Copy anyway copies", async ({ page }) => {
  const reply = "Jane Roe called about the statement.\n";
  await openApp(page);
  await openPdf(page, letterA);
  await pasteText(page, reply, "reply");
  await textShows(page, "reply.txt");
  await skipButton(page).click();
  await approve(page, undefined);
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, undefined);
  await saved(page);
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "reply.txt");
  await textShows(page, "reply.txt");

  // Nothing is copied before the check against the other document has ended.
  await copyButton(page).click();
  await expect(copyItem(page, "pseudonymised")).toBeDisabled();
  await expect(copyItem(page, "pseudonymised")).toContainText("Checking for hidden values");
  await release();
  await expect(copyItem(page, "pseudonymised")).toBeEnabled();
  await page.keyboard.press("Escape");
  await copyElsewhere(page, "before");

  await copy(page, "pseudonymised");
  const asks = page.getByRole("dialog", { name: "1 value hidden in other documents is readable here." });
  await page.keyboard.press("Escape");
  await expect(asks).toHaveCount(0);
  await expect(copyButton(page)).toHaveText("Copy");
  expect(await pastedElsewhere(page)).toBe("before");

  await copy(page, "pseudonymised");
  await asks.getByRole("button", { name: "Copy anyway" }).click();
  await expect(copyButton(page)).toHaveText("Copied");
  expect(await pastedElsewhere(page)).toBe(reply);

  await copy(page, "redacted");
  await asks.getByRole("button", { name: "Check" }).click();
  await expect(proposalGate(page)).toContainText("Jane Roe");
  await hideAll(page);
  await approve(page, undefined);
  await copy(page, "redacted");
  await expect(copyButton(page)).toHaveText("Copied");
  expect(await pastedElsewhere(page)).toBe("[REDACTED] called about the statement.\n");
});

test("a copy of a text whose check found something is made, and warns each time", async ({ page }) => {
  await approvedEmail(page);
  await copy(page, "pseudonymised");
  await expect(copyButton(page)).toHaveText("Copied");
  await saved(page);
  /** Records in the version's `name` that its check found a hidden value still there. */
  async function foundIn(name: string): Promise<void> {
    const [[path, bytes] = []] = [...(await storedFiles(page))].filter(([path]) => path.endsWith(`/${name}`));
    if (path === undefined) throw new Error(`No ${name} is stored`);
    const facts: unknown = JSON.parse(new TextDecoder().decode(bytes));
    await writeStored(page, path, JSON.stringify({ ...Object(facts), warnings: { findings: [{ code: "check-failed" }], more: 0 } }));
  }
  const warned = messageWith(page, "Something you hid may still be in this text. Read it through before you use it.");
  await foundIn("version.json");

  await copy(page, "redacted");

  await expect(copyButton(page)).toHaveText("Copied");
  await expect(warned).toBeVisible();
  // The other file's check found nothing.
  await expect(copyButton(page)).toHaveText("Copy", { timeout: 4000 });
  await copy(page, "pseudonymised");
  await expect(copyButton(page)).toHaveText("Copied");
  await expect(warned).toHaveCount(0);
  await foundIn("pseudonymised.json");
  await expect(copyButton(page)).toHaveText("Copy", { timeout: 4000 });
  await copy(page, "pseudonymised");
  await expect(warned).toBeVisible();
});

test("after a second version Copy gives that one, and the approval is said as for a PDF", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await pasteText(page, email, "notice");
  await textShows(page, "notice.txt");
  const path = await textFile("notice.txt", email);
  await markLetters(page, path, email, { find: NAME, nth: 1 }, "Person");
  await approve(page, undefined);
  await copy(page, "pseudonymised");
  await expect(copyButton(page)).toHaveText("Copied");
  const first = email.replaceAll(NAME, "PERSON_1");
  expect(await pastedElsewhere(page)).toBe(first);

  await newVersion(page);
  await expect(copyButton(page)).toHaveCount(0);
  await markLetters(page, path, email, { find: PAN, nth: 1 }, "PAN");
  await expect(marks(page)).toHaveCount(2);
  await approve(page, undefined);
  await expect(messageWith(page, "notice.txt is approved.")).toBeVisible();
  await copy(page, "pseudonymised");
  await expect(copyButton(page)).toHaveText("Copied");

  expect(await pastedElsewhere(page)).toBe(first.replace(PAN, "PAN_1"));
  // Download beside it gives the same text.
  await judge(path, await downloadVersionFile(page, "pseudonymised"), [{ check: "text-exact", ranges: hidden("PERSON_1", "PAN_1") }]);
});
