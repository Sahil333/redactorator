import { mkdtemp, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, type Request } from "@playwright/test";
import { accountButton, accountIdOf, askForCode, codes, keptRecordOf, newIdentity, noAnswer, signedOut, signInAs, signInHeading, signingInNextAs, signInWithCode, signOut, typeSentCode, withKeyValue } from "./account";
import {
  addDocuments,
  applyAndDownload,
  crossPagePdf,
  documentButtons,
  dropFiles,
  expectMarks,
  expectNotAdded,
  explorer,
  firstProject,
  janeRoe,
  letterA,
  lockedLetterPdf,
  lockedPassword,
  lockedRows,
  lockedSection,
  markText,
  notAdded,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  passwordField,
  passwordResult,
  projectFile,
  restorePasted,
  restoreResult,
  saved,
  setMode,
  show,
  showCleaned,
  standInForFolderPicker,
  storedNamesIn,
  tablePdf,
  twoPagePdf,
  typePassword,
} from "./app";
import { pasteButton, pasteDialog, pasteText } from "./clipboard";
import { test } from "./coverage";
import { failWrites, holdPreparation, holdWrites, restoreWrites } from "./fakes";
import { judge } from "./oracle";

// The visitor's app (docs/designs/try-before-sign-in.md, sections 2 to 4), run with payment on and,
// by playwright.signup.config.ts, with payment off. Every test starts in a browser where nobody has signed in.
test.use(signedOut);

const allThree = "You can add 3 documents without signing in.";
const noneLeft = "You have added your 3 documents. Sign in";
const keptHere = "Kept in this browser only. Nothing is uploaded. Anyone who uses this browser can open them.";
const notCounted = "This browser couldn't keep count of your documents. Reload the page and try again.";

const signInButton = (page: Page) => page.getByRole("button", { name: "Sign in", exact: true });
const signInDialog = (page: Page, title = "Sign in") => page.getByRole("dialog", { name: title, exact: true });
const google = (page: Page) => page.getByRole("link", { name: "Continue with Google" });
const leaveRestored = (page: Page) => page.getByRole("dialog", { name: "Leave without your restored results?" });
const checkInNow = (page: Page) => page.evaluate(() => dispatchEvent(new Event("online")));
const newAddress = () => `person-${crypto.randomUUID()}@example.com`;
const visitorProjects = async (page: Page) => (await storedNamesIn(page, "visitor")).filter((name) => name !== ".localguard");

const open = (page: Page) => openApp(page, "/", { account: "visitor" });

/** Opens the app as a visitor with a project made of `paths`, saved. */
async function openWith(page: Page, ...paths: readonly string[]): Promise<void> {
  await open(page);
  await openPdf(page, ...paths);
  await expect(documentButtons(page)).toHaveCount(paths.length);
  await saved(page);
}

async function goHome(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
}

/** Makes a mark in the open project and has it saved, as only a project that still works does. */
async function marksAnother(page: Page): Promise<void> {
  await markText(page, 1, janeRoe, "Person");
  await expectMarks(page, 1);
  await saved(page);
}

/** Opens a restored result in the open project of one-word.pdf. */
async function restoreSomething(page: Page): Promise<void> {
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await restorePasted(page, "PERSON_1");
  await expect(restoreResult(page)).toBeVisible();
}

/** Has Google's page, whoever signs in there, stay open in place of the stand-in, which goes straight back. */
const googleStaysOpen = (page: Page) => page.route("**/api/v1/auth/google", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><h1>Google</h1>" }));

/** How the visitor's lock is held in the tabs of the browser, as another tab asks. */
async function locksHeld(page: Page): Promise<readonly (string | undefined)[]> {
  return page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter(({ name }) => name === "redactorator-visitor-app").map(({ mode }) => mode));
}

test("journey 1: a visitor cleans a document and downloads it with no sign-in page, and the app says what is left and where projects are kept", async ({ page }) => {
  const requests: Request[] = [];
  page.on("request", (request) => requests.push(request));
  await open(page);

  await expect(signInHeading(page)).toHaveCount(0);
  await expect(page.getByText(allThree)).toBeVisible();
  await expect(page.getByText(keptHere)).toBeVisible();
  await expect(page.getByText("Kept on this computer only.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open your projects folder" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await openPdf(page, oneWordPdf);
  await expect(explorer(page).getByText("You can add 2 more documents.")).toBeVisible();
  await markText(page, 1, janeRoe, "Person");
  const output = await applyAndDownload(page);

  await judge(oneWordPdf, output, [
    { check: "absent", values: ["Jane Roe"] },
    { check: "covered", word: "Jane Roe" },
    { check: "positions", words: ["Jane Roe"] },
    { check: "metadata" },
  ]);
  await goHome(page);
  await expect(page.getByText(keptHere)).toBeVisible();
  await expect(page.getByText("You can add 2 more documents.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose a folder for projects" })).toHaveCount(0);
  // Counting is done in the browser: the check-in is the only call to the server.
  expect([...new Set(requests.map((request) => new URL(request.url()).pathname).filter((path) => path.startsWith("/api/")))]).toEqual(["/api/v1/account"]);
});

test("the header has Sign in and a menu with the theme, on the projects page and in a project", async ({ page }) => {
  await open(page);
  const themes = page.getByRole("menuitemradio");
  const menuButton = page.getByRole("button", { name: "Menu", exact: true });

  await expect(signInButton(page)).toBeVisible();
  await menuButton.click();
  await expect(themes).toHaveText(["Light", "Dark", "System"]);
  await expect(themes.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await openPdf(page, oneWordPdf);
  await expect(documentButtons(page)).toHaveCount(1);
  await menuButton.click();
  await themes.nth(1).click();
  await expect(themes.nth(1)).toBeChecked();
  await page.keyboard.press("Escape");

  await signInButton(page).click();
  await expect(signInDialog(page)).toContainText("New here? Signing in makes your account.");
  await page.keyboard.press("Escape");
  await expect(signInDialog(page)).toHaveCount(0);
  await expect(signInButton(page)).toBeFocused();
});

test("journey 2: the 4th document is not added, and the message offers Sign in and no payment, while the 3 work as before", async ({ page }) => {
  await openWith(page, oneWordPdf, twoPagePdf, crossPagePdf);
  await expect(explorer(page).getByText(noneLeft)).toBeVisible();

  await dropFiles(page, page.getByRole("main"), [letterA]);

  const refused = await expectNotAdded(page, allThree, ["letter-a.pdf"]);
  await expect(refused).toContainText(`${allThree} Sign in`);
  await expect(refused.getByRole("link")).toHaveCount(0);
  await expect(signInDialog(page, "Sign in to add more documents")).toHaveCount(0);
  await show(page, "one-word.pdf");
  await marksAnother(page);
  await refused.getByRole("button", { name: "Sign in" }).click();
  await expect(signInDialog(page, "Sign in to add more documents")).toContainText("Your projects can come with you.");
  await signInDialog(page, "Sign in to add more documents").getByRole("button", { name: "Cancel" }).click();
  await expect(notAdded(page, allThree)).toBeVisible();

  await goHome(page);
  await page.getByText(noneLeft).getByRole("button", { name: "Sign in" }).click();
  await expect(signInDialog(page, "Sign in to add more documents")).toBeVisible();
});

test("of 5 files 3 are added and 2 named; removing one gives nothing back, but the removed file comes back to its project for free", async ({ page }) => {
  await open(page);
  await openPdf(page, oneWordPdf, twoPagePdf, crossPagePdf, letterA, tablePdf);
  await expect(documentButtons(page)).toHaveText([/^cross-page\.pdf/, /^letter-a\.pdf/, /^one-word\.pdf/]);
  await expectNotAdded(page, allThree, ["table.pdf", "two-pages.pdf"]);
  await saved(page);

  await explorer(page).getByRole("button", { name: "Remove one-word.pdf" }).click();
  await page.getByRole("dialog", { name: "Remove one-word.pdf from this project?" }).getByRole("button", { name: "Remove" }).click();
  await expect(documentButtons(page)).toHaveCount(2);
  await expect(explorer(page).getByText(noneLeft)).toBeVisible();
  await addDocuments(page, oneWordPdf, twoPagePdf);

  await expect(documentButtons(page)).toHaveCount(3);
  await expectNotAdded(page, allThree, ["two-pages.pdf"]);
  // The count is the browser's own, and a reload keeps it.
  await page.reload();
  await expect(explorer(page).getByText(noneLeft)).toBeVisible();
});

test("an imported project's documents count, and one that does not fit is refused whole", async ({ page, browser, baseURL }) => {
  // Another browser's visitor lends the projects, each copied in as a folder from another computer would be.
  const lender = await browser.newContext({ ...signedOut, baseURL: baseURL ?? "" });
  const from = await lender.newPage();
  const lend = async (...paths: readonly string[]) => {
    await openPdf(from, ...paths);
    await expect(documentButtons(from)).toHaveCount(paths.length);
    await saved(from);
    await goHome(from);
  };
  await open(from);
  await lend(oneWordPdf);
  const files = await filesUnder(from, "visitor");
  await open(page);
  await writeUnder(page, "Brought/One", await projectIn(files));
  await standInForFolderPicker(page, "Brought/One");

  await page.getByRole("button", { name: "Import a project" }).click();

  await expect(page.getByRole("button", { name: firstProject, exact: true })).toBeVisible();
  await expect(page.getByText("You can add 2 more documents.")).toBeVisible();
  await page.getByLabel("New project").setInputFiles(twoPagePdf);
  await expect(explorer(page).getByText("You can add 1 more document.")).toBeVisible();
  await saved(page);
  await goHome(page);

  const other = await browser.newContext({ ...signedOut, baseURL: baseURL ?? "" });
  const two = await other.newPage();
  await open(two);
  await openPdf(two, crossPagePdf, letterA);
  await expect(documentButtons(two)).toHaveCount(2);
  await saved(two);
  await writeUnder(page, "Brought/Two", await projectIn(await filesUnder(two, "visitor")));
  const before = await visitorProjects(page);
  await standInForFolderPicker(page, "Brought/Two");
  await page.getByRole("button", { name: "Import a project" }).click();

  await expect(notifications(page).getByRole("alert")).toHaveText("This project has 2 documents, and you can add 1 more without signing in.");
  expect(await visitorProjects(page)).toEqual(before);
  await expect(page.getByText("You can add 1 more document.")).toBeVisible();
  await lender.close();
  await other.close();
});

/** Every file under the folder `path` of the browser's private storage, by its path below it, as base64. */
async function filesUnder(page: Page, path: string): Promise<Record<string, string>> {
  return page.evaluate(async (path) => {
    const found: Record<string, string> = {};
    const walk = async (folder: FileSystemDirectoryHandle, under: string) => {
      for await (const [name, entry] of folder.entries()) {
        if (entry instanceof FileSystemDirectoryHandle) await walk(entry, `${under}${name}/`);
        else if (entry instanceof FileSystemFileHandle) found[`${under}${name}`] = (await (await entry.getFile()).bytes()).toBase64();
      }
    };
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(path), "");
    return found;
  }, path);
}

/** The files of the one project among `files`, a visitor folder's, by their paths in the project's own folder. */
function projectIn(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith(".localguard/")).map(([path, bytes]) => [path.slice(path.indexOf("/") + 1), bytes]));
}

/** Writes `files` under the folder `path` of the browser's private storage. */
async function writeUnder(page: Page, path: string, files: Record<string, string>): Promise<void> {
  await page.evaluate(
    async ({ path, files }) => {
      for (const [name, bytes] of Object.entries(files)) {
        const folders = `${path}/${name}`.split("/");
        const file = folders.pop() ?? "";
        let folder = await navigator.storage.getDirectory();
        for (const each of folders) folder = await folder.getDirectoryHandle(each, { create: true });
        const writable = await (await folder.getFileHandle(file, { create: true })).createWritable();
        await writable.write(Uint8Array.fromBase64(bytes));
        await writable.close();
      }
    },
    { path, files },
  );
}

test("two tabs cannot both take the last document", async ({ page, context }) => {
  await openWith(page, oneWordPdf, twoPagePdf);
  await goHome(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByText("You can add 1 more document.")).toBeVisible();

  await Promise.all([page.getByLabel("New project").setInputFiles(crossPagePdf), other.getByLabel("New project").setInputFiles(letterA)]);

  const refusals = async () => (await notAdded(page, allThree).count()) + (await notAdded(other, allThree).count());
  await expect.poll(refusals).toBe(1);
  await expect.poll(async () => (await documentButtons(page).count()) + (await documentButtons(other).count())).toBe(1);
  expect(await visitorProjects(page)).toHaveLength(2);
});

test("pasting a text uses one of the 3, and past them the dialog says so with Sign in and keeps the text", async ({ page }) => {
  await openWith(page, oneWordPdf, twoPagePdf);
  await pasteText(page, "Dear Jane Roe");
  await expect(documentButtons(page)).toHaveCount(3);
  await expect(explorer(page).getByText(noneLeft)).toBeVisible();

  await pasteButton(page).click();
  await pasteDialog(page).getByRole("textbox", { name: "Text" }).fill("Another one");
  await pasteDialog(page).getByRole("button", { name: "Add" }).click();

  const alert = pasteDialog(page).getByRole("alert");
  await expect(alert).toHaveText(`${allThree} Sign in`);
  await alert.getByRole("button", { name: "Sign in" }).click();
  await signInDialog(page, "Sign in to add more documents").getByRole("button", { name: "Cancel" }).click();
  await expect(pasteDialog(page).getByRole("textbox", { name: "Text" })).toHaveValue("Another one");
  await expect(documentButtons(page)).toHaveCount(3);
});

test("with none left a password adds no more files: the list says so with Sign in in place of the field", async ({ page }) => {
  await open(page);
  const folder = await mkdtemp(join(tmpdir(), "locked-"));
  const paths = ["a.pdf", "b.pdf", "c.pdf", "d.pdf"].map((name) => join(folder, name));
  for (const path of paths) await copyFile(lockedLetterPdf, path);
  await openPdf(page, ...paths);
  await expect(lockedRows(page)).toHaveCount(4);

  await typePassword(page, lockedPassword);

  await expect(passwordResult(page)).toHaveText("3 files added.");
  await expect(lockedRows(page)).toHaveText(["d.pdf"]);
  await expect(passwordField(page)).toHaveCount(0);
  await expect(lockedSection(page)).toContainText(noneLeft);
});

test("when the browser cannot keep the count nothing is added, and the app says so and still says 3", async ({ page }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.get = () => {
      throw new DOMException("The database is broken", "UnknownError");
    };
  });
  await open(page);
  await expect(page.getByText(allThree)).toBeVisible();

  await openPdf(page, oneWordPdf);

  await expectNotAdded(page, notCounted, ["one-word.pdf"]);
  await expect(page.getByText(allThree)).toBeVisible();
  expect(await visitorProjects(page)).toEqual([]);
  await page.getByRole("button", { name: "Paste text" }).click();
  await pasteDialog(page).getByRole("textbox", { name: "Text" }).fill("Dear Jane Roe");
  await pasteDialog(page).getByRole("button", { name: "Add" }).click();
  await expect(pasteDialog(page).getByRole("alert")).toHaveText(notCounted);
});

test("a reload while the server does not answer keeps the visitor's app and the open project", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await noAnswer(page);

  await page.reload();

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expect(signInButton(page)).toBeVisible();
});

test("journey 3: a wrong code is said in the dialog with the project open behind it, and Cancel goes back to it; the right code opens the account, the project saved", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  const elsewhere = await context.newPage();
  await elsewhere.goto("/favicon.svg");
  expect(await locksHeld(elsewhere)).toEqual(["shared"]);
  const address = newAddress();
  await signInButton(page).click();
  await askForCode(page, address);
  // Codes are six digits, so seven never match.
  await page.getByLabel("Code").fill("1234567");
  await page.getByRole("dialog").getByRole("button", { name: "Sign in", exact: true }).click();

  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("That code did not work. Check it against our newest email, or send a new code.");
  await expect(documentButtons(page)).toHaveCount(1);
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await marksAnother(page);

  await signInButton(page).click();
  await signInWithCode(page, address);

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await projectFile(page, firstProject, "visitor")).toHaveProperty(["documents", "0", "marks", "length"], 1);
  await expect.poll(() => locksHeld(elsewhere)).toEqual([]);
});

test("a project that cannot be saved sends no code: the dialog closes and the project says so", async ({ page }) => {
  await openWith(page, oneWordPdf);
  const sent: string[] = [];
  page.on("request", (request) => sent.push(new URL(request.url()).pathname));
  const address = newAddress();
  await failWrites(page);
  await markText(page, 1, janeRoe, "Person");
  await expect(page.getByRole("banner").getByText("Not saved")).toBeVisible();
  await signInButton(page).click();
  await askForCode(page, address);

  await typeSentCode(page, address);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(notifications(page)).toContainText("Your latest changes could not be saved.");
  expect(sent).not.toContain("/api/v1/auth/code/sign-in");
  await restoreWrites(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await saved(page);
});

test("with restored results open, a code and Google each ask first, and Cancel leaves the dialog and both ways in working", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await restoreSomething(page);
  await googleStaysOpen(page);
  await signInButton(page).click();

  await google(page).click();
  await leaveRestored(page).getByRole("button", { name: "Cancel" }).click();
  await expect(google(page)).toHaveAttribute("aria-disabled", "false");
  const address = newAddress();
  await askForCode(page, address);
  await typeSentCode(page, address);
  await leaveRestored(page).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Code")).toBeVisible();
  await page.getByRole("button", { name: "Use another address" }).click();
  await google(page).click();
  await leaveRestored(page).getByRole("button", { name: "Leave" }).click();

  await expect(page.getByRole("heading", { name: "Google" })).toBeVisible();
});

test("signing in while a file is being made into a project waits for it, and the project is there afterwards", async ({ page }) => {
  const release = await holdPreparation(page);
  await open(page);
  await openPdf(page, oneWordPdf);
  await expect(page.getByText("Adding 1 of 1 document…").first()).toBeVisible();
  const address = newAddress();
  await signInButton(page).click();
  await askForCode(page, address);
  const sent: string[] = [];
  page.on("request", (request) => sent.push(new URL(request.url()).pathname));

  await typeSentCode(page, address);
  await expect(page.getByRole("button", { name: "Signing in…" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(sent).not.toContain("/api/v1/auth/code/sign-in");
  await release();

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
  expect(await projectFile(page, firstProject, "visitor")).toHaveProperty(["documents", "0", "file"], "one-word.pdf");
});

test("a dialog cancelled while it waits for a file sends no code", async ({ page }) => {
  const release = await holdPreparation(page);
  await open(page);
  await openPdf(page, oneWordPdf);
  const address = newAddress();
  await signInButton(page).click();
  await askForCode(page, address);
  const sent: string[] = [];
  page.on("request", (request) => sent.push(new URL(request.url()).pathname));
  await typeSentCode(page, address);

  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await release();

  await expect(documentButtons(page)).toHaveCount(1);
  await saved(page);
  expect(sent).not.toContain("/api/v1/auth/code/sign-in");
});

test("signing in while a project is being imported waits for it, also when another project is made meanwhile", async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ ...signedOut, baseURL: baseURL ?? "" });
  const from = await other.newPage();
  await openWith(from, oneWordPdf);
  const brought = projectIn(await filesUnder(from, "visitor"));
  await other.close();
  await open(page);
  await writeUnder(page, "Brought/One", brought);
  await standInForFolderPicker(page, "Brought/One");
  const release = await holdWrites(page, "one-word.pdf");
  await page.getByRole("button", { name: "Import a project" }).click();
  await expect.poll(() => visitorProjects(page)).toHaveLength(1);
  await openPdf(page, twoPagePdf);
  await expect(documentButtons(page)).toHaveText([/^two-pages\.pdf/]);
  const address = newAddress();
  await signInButton(page).click();
  await askForCode(page, address);
  const sent: string[] = [];
  page.on("request", (request) => sent.push(new URL(request.url()).pathname));

  await typeSentCode(page, address);
  await page.waitForTimeout(500);
  expect(sent).not.toContain("/api/v1/auth/code/sign-in");
  await release();

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
  expect(await visitorProjects(page)).toHaveLength(2);
});

test("a right code whose check-in gets no answer says so, and Try again only checks in", async ({ page }) => {
  await openWith(page, oneWordPdf);
  const address = newAddress();
  await signInButton(page).click();
  await askForCode(page, address);
  await noAnswer(page);

  await typeSentCode(page, address);

  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("We can't reach our server. Try again shortly.");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Try again" })).toBeFocused();
  await expect(documentButtons(page)).toHaveCount(1);
  const sent: string[] = [];
  page.on("request", (request) => sent.push(new URL(request.url()).pathname));
  await page.unroute("**/api/v1/account");
  await page.getByRole("dialog").getByRole("button", { name: "Try again" }).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
  expect(sent.filter((path) => path.startsWith("/api/v1/auth/"))).toEqual([]);
});

test("a right code answered with a record the app cannot use says so in the dialog, and Try again signs in", async ({ page }) => {
  await openWith(page, oneWordPdf);
  const address = newAddress();
  await signInButton(page).click();
  await askForCode(page, address);
  await page.route("**/api/v1/account", async (route) => {
    const answer: unknown = await (await route.fetch()).json();
    await route.fulfill({ json: { ...(typeof answer === "object" ? answer : {}), record: "not.a.record" } });
  });

  await typeSentCode(page, address);

  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("We can't reach our server. Try again shortly.");
  await page.unroute("**/api/v1/account");
  await page.getByRole("dialog").getByRole("button", { name: "Try again" }).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
});

test("journey 4: going to Google saves the project, and Back opens it again", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await googleStaysOpen(page);
  await signInButton(page).click();

  await google(page).click();
  await expect(page.getByRole("heading", { name: "Google" })).toBeVisible();
  await page.goBack();

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expectMarks(page, 1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a tab left any way no longer holds the visitor's lock, which a page Chrome keeps for the Back button would go on holding", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  const elsewhere = await context.newPage();
  await elsewhere.goto("/favicon.svg");
  expect(await locksHeld(elsewhere)).toEqual(["shared"]);

  // Playwright's Chrome keeps no page, so the event it would send is sent by hand.
  await page.evaluate(() => void dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));

  await expect.poll(() => locksHeld(elsewhere)).toEqual([]);
});

test("a page the browser brings back as it was left reloads itself", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await page.evaluate(() => Reflect.set(window, "samePage", true));

  // Playwright's Chrome keeps no page to bring back, so the event it would send is sent by hand.
  await page.evaluate(() => void dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));

  await expect.poll(() => page.evaluate(() => Reflect.get(window, "samePage")).catch(() => true)).toBeUndefined();
  await expect(documentButtons(page)).toHaveCount(1);
});

test("journey 4: a Google sign-in that fails comes back to the project, with the dialog open saying why, and then signs in", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await page.route("**/api/v1/auth/google", (route) => route.fulfill({ status: 302, headers: { location: "/api/v1/auth/callback?code=made-up&state=made-up" } }));
  await signInButton(page).click();

  await google(page).click();

  const failed = signInDialog(page, "Sign-in did not finish");
  await expect(failed).toContainText("Something went wrong on the way back from the sign-in page. Sign in again.");
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await failed.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await marksAnother(page);
  await checkInNow(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.unroute("**/api/v1/auth/google");
  const person = newIdentity("google");
  await signingInNextAs(page, person);
  await signInButton(page).click();
  await google(page).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
});

test("with the dialog of a failed Google sign-in open, the app still gives way once someone has signed in and out on another tab", async ({ page, context }) => {
  await open(page);
  await page.goto("/?refused=sign-in-failed");
  await expect(signInDialog(page, "Sign-in did not finish")).toBeVisible();
  const other = await context.newPage();
  await signInAs(other, newIdentity("email"));
  await signOut(other);

  await checkInNow(page);

  await expect(page.getByText("Code: sign-in-failed")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Choose files")).toHaveCount(0);
});

test("journey 7: after signing out the sign-in page shows, with no way on as a visitor, also when the server does not answer", async ({ page }) => {
  await withKeyValue(page);
  await open(page);
  await signInButton(page).click();
  await signInWithCode(page, newAddress());
  await signOut(page);
  await expect.poll(() => keptRecordOf(page)).toBeUndefined();

  await page.reload();

  await expect(signInHeading(page)).toBeVisible();
  await expect(page.getByLabel("Choose files")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await noAnswer(page);
  await page.reload();
  await expect(page.getByText("Code: server-unreachable")).toBeVisible();
});

test("a folder that an account owns counts as someone having signed in, though the account's own folder is missing", async ({ page }) => {
  await page.goto("/favicon.svg");
  await page.evaluate(async () => {
    const writable = await (await (await navigator.storage.getDirectory()).getFileHandle("visitor.json", { create: true })).createWritable();
    await writable.write(JSON.stringify({ version: 1, owner: `acct-${"b".repeat(20)}` }));
    await writable.close();
  });

  await page.goto("/");

  await expect(signInHeading(page)).toBeVisible();
});

test("a storage that cannot be read shows the sign-in page as the app opens, and leaves a running visitor's app open", async ({ page }) => {
  await openWith(page, oneWordPdf);
  const broken = () => {
    StorageManager.prototype.getDirectory = () => Promise.reject(new DOMException("Broken", "UnknownError"));
  };
  await page.evaluate(broken);
  const answered = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/account");
  await checkInNow(page);
  await answered;
  await marksAnother(page);

  await page.addInitScript(broken);
  await page.reload();

  await expect(signInHeading(page)).toBeVisible();
});

test("once someone has signed in on another tab, a running visitor's app saves its project and gives way to the account at its next check-in, and to the sign-in page once they signed out", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  const third = await context.newPage();
  await third.goto("/");
  await expect(signInButton(third)).toBeVisible();
  await markText(page, 1, janeRoe, "Person");
  const person = newIdentity("email");
  const other = await context.newPage();
  await signInAs(other, person);
  await expect(accountButton(other)).toBeVisible();
  await expect(documentButtons(page)).toHaveCount(1);

  await checkInNow(page);
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
  expect(await projectFile(page, firstProject, "visitor")).toHaveProperty(["documents", "0", "marks", "length"], 1);
  expect(await accountIdOf(page)).toMatch(/^acct-/);

  await signOut(other);
  await expect(signInButton(third)).toBeVisible();
  await expect(third.getByLabel("New project")).toBeVisible();
  await checkInNow(third);
  await expect(signInHeading(third)).toBeVisible();
  await expect(third.getByLabel("New project")).toHaveCount(0);
});

test("a code is asked for at the right address from the dialog, and the dialog keeps Tab inside it", async ({ page }) => {
  await open(page);
  await signInButton(page).click();
  const address = newAddress();
  await expect(google(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(google(page)).toBeFocused();

  await askForCode(page, address);

  expect((await codes.sent(address)).code).toMatch(/^\d{6}$/);
});
