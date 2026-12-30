import { copyFile, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, type Route } from "@playwright/test";
import { test } from "./coverage";
import {
  addDocuments,
  applyAndDownload,
  crossPagePdf,
  documentId,
  encryptedPdf,
  expectNotAdded,
  explorer,
  firstProject,
  fixturePath,
  imagePdf,
  inAccount,
  janeRoe,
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
  projectFolder,
  saved,
  show,
  standInForFolderPicker,
  storedNamesIn,
  twoPagePdf,
  typePassword,
  READER,
  documentButtons,
} from "./app";
import { account, accountIdOf, countedFor, documentsUsed, newIdentity, razorpayPagesOrigin, signedOut, signInAs, signInHeading, signOut } from "./account";
import { holdPreparation } from "./fakes";

// A free account's 10 documents (docs/designs/accounts-and-offline.md, CUJs 2 and 3, Technical
// Plan, section 8). Every test here signs in its own free accounts: the shared account is paid.
test.use(signedOut);

const claimRoute = "**/api/v1/documents/claim";
const freeNote = (n: number) => `${n === 1 ? "1 free document" : `${n} free documents`} left.`;
const usedUp = "You have used your 10 free documents.";
const limitReason = "Not added: you have used your 10 free documents.";
const noAnswerReason = "Not added: we couldn't reach our server to check how many free documents you have left. Your files stay on this computer. Try again.";
const breadcrumb = (page: Page) => page.getByRole("navigation", { name: "Breadcrumb" });
const projectButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Signs a new person in as a free account that has already used `used` documents, and opens the app on its empty home. */
async function signedIn(page: Page, used = 0) {
  const person = newIdentity("email");
  await signInAs(page, person);
  if (used > 0) await documentsUsed(page, used);
  const id = await accountIdOf(page);
  await openApp(page, "/", { account: id });
  return { ...person, id };
}

async function goHome(page: Page): Promise<void> {
  await breadcrumb(page).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
}

/** Copies the folder at the full path `from` in the browser's private storage to `to`, as a project folder brought from another computer. */
async function copyStored(page: Page, from: string, to: string): Promise<void> {
  await page.evaluate(
    async ({ from, to }) => {
      const at = async (path: string, create: boolean) => {
        let folder = await navigator.storage.getDirectory();
        for (const name of path.split("/")) folder = await folder.getDirectoryHandle(name, { create });
        return folder;
      };
      const copy = async (source: FileSystemDirectoryHandle, target: FileSystemDirectoryHandle) => {
        for await (const [name, entry] of source.entries()) {
          if (entry instanceof FileSystemFileHandle) {
            const writable = await (await target.getFileHandle(name, { create: true })).createWritable();
            await writable.write(await entry.getFile());
            await writable.close();
          } else if (entry instanceof FileSystemDirectoryHandle) await copy(entry, await target.getDirectoryHandle(name, { create: true }));
        }
      };
      await copy(await at(from, false), await at(to, true));
    },
    { from, to },
  );
}

/** Imports the project folder at the full path `path` in the browser's private storage, as if picked. */
async function importFrom(page: Page, path: string): Promise<void> {
  await standInForFolderPicker(page, path);
  await page.getByRole("button", { name: "Import a project" }).click();
}

/** The project folders in the subfolder of account `id`, leaving out the app's own records. */
const projectsOf = async (page: Page, id: string) => (await storedNamesIn(page, inAccount("", id))).filter((name) => name !== ".localguard");

/** Signs `person` in again, as an account that has projects, and waits for them. */
async function signedInAgain(page: Page, person: Parameters<typeof signInAs>[1]): Promise<void> {
  await signInAs(page, person);
  await expect(page.getByLabel("New project")).toBeEnabled();
}

/** Makes a project of one-word.pdf as account `id`, saved, and goes back home; with the project's folder there. */
async function projectMade(page: Page, id: string): Promise<string> {
  await openPdf(page, oneWordPdf);
  await saved(page);
  await goHome(page);
  return projectFolder(page, firstProject, inAccount("", id));
}

test("journey 2: of two PDFs and a password-protected one, the two are added and counted, and the protected one is listed as needing a password and not counted", async ({ page }) => {
  const person = await signedIn(page);

  await openPdf(page, oneWordPdf, twoPagePdf, encryptedPdf);

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^two-pages\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  await expect(explorer(page).getByText(freeNote(8))).toBeVisible();
  expect(countedFor(person.email)).toBe(2);
});

test("with no free document left, protected files are listed and not counted, wherever they come in the add, and the others are refused", async ({ page }) => {
  const person = await signedIn(page, 10);
  const folder = await mkdtemp(join(tmpdir(), "locked-"));
  const files = { "a-letter.pdf": oneWordPdf, "b-locked.pdf": encryptedPdf, "c-letter.pdf": oneWordPdf, "d-locked.pdf": encryptedPdf };
  const paths = Object.keys(files).map((name) => join(folder, name));
  for (const [name, from] of Object.entries(files)) await copyFile(from, join(folder, name));

  await openPdf(page, ...paths);

  await expect(lockedRows(page)).toHaveText(["b-locked.pdf", "d-locked.pdf"]);
  await expectNotAdded(page, limitReason, ["a-letter.pdf", "c-letter.pdf"]);
  await addDocuments(page, encryptedPdf, twoPagePdf);
  await expect(lockedRows(page)).toHaveText(["b-locked.pdf", "d-locked.pdf", "encrypted.pdf"]);
  await expectNotAdded(page, limitReason, ["two-pages.pdf"]);
  await expect(documentButtons(page)).toHaveCount(0);
  expect(countedFor(person.email)).toBe(10);
});

/** Copies of locked-letter.pdf, which one password opens, under `names`. */
async function lockedLetters(...names: readonly string[]): Promise<string[]> {
  const folder = await mkdtemp(join(tmpdir(), "locked-"));
  for (const name of names) await copyFile(lockedLetterPdf, join(folder, name));
  return names.map((name) => join(folder, name));
}

const typeInList = "Type a password in the list to open a file, or drop PDFs, images or text files here to add them.";

test("with 2 free documents left, a password that opens five files adds and counts the first two in the list, and the limit notice takes the place of the field", async ({ page }) => {
  const person = await signedIn(page, 8);
  await openPdf(page, ...(await lockedLetters("a.pdf", "b.pdf", "c.pdf", "d.pdf", "e.pdf")));
  await expect(lockedRows(page)).toHaveCount(5);
  expect(countedFor(person.email)).toBe(8);

  await typePassword(page, lockedPassword);

  await expect(passwordResult(page)).toHaveText("2 files added.");
  await expect(documentButtons(page)).toHaveText([/^a\.pdf/, /^b\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["c.pdf", "d.pdf", "e.pdf"]);
  await expect(passwordField(page)).toHaveCount(0);
  await expect(lockedSection(page).getByRole("button", { name: /^Enter password/ })).toHaveCount(0);
  await expect(lockedSection(page)).toContainText(usedUp);
  await expect(lockedSection(page).getByRole("link", { name: "Upgrade" })).toBeVisible();
  expect(countedFor(person.email)).toBe(10);
});

test("a file that opens but can't be cleaned uses no free document", async ({ page }) => {
  const person = await signedIn(page, 8);
  await openPdf(page, fixturePath("fixtures/locked-xfa.pdf"), lockedLetterPdf);
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("1 file added. locked-xfa.pdf can't be used.");
  expect(countedFor(person.email)).toBe(9);
});

test("with none left, a removed protected file added again shows the field beside the limit notice, and only its field shows, and it is added under its old id and not counted", async ({ page }) => {
  const person = await signedIn(page, 9);
  await openPdf(page, lockedLetterPdf);
  await typePassword(page, lockedPassword);
  await expect(documentButtons(page)).toHaveCount(1);
  await saved(page);
  const id = await documentId(page, firstProject, "locked-letter.pdf", inAccount("", person.id));
  await explorer(page).getByRole("button", { name: "Remove locked-letter.pdf" }).click();
  await page.getByRole("dialog", { name: "Remove locked-letter.pdf from this project?" }).getByRole("button", { name: "Remove" }).click();
  await expect(documentButtons(page)).toHaveCount(0);

  // Chosen with a copy, which gets an id of its own, and so would be counted.
  await addDocuments(page, ...(await lockedLetters("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf"]);
  await expect(passwordField(page)).toBeVisible();
  await expect(page.getByText(typeInList)).toBeVisible();
  await expect(lockedSection(page)).toContainText(usedUp);
  // The copy is a new file, and there is none left for it.
  await expect(passwordField(page)).toHaveAccessibleName("Password for a.pdf");
  await expect(lockedSection(page).getByRole("button", { name: /^Enter password/ })).toHaveCount(0);
  await expect(lockedSection(page).getByRole("checkbox")).toHaveCount(0);

  await typePassword(page, lockedPassword);

  await expect(passwordResult(page)).toHaveText("1 file added.");
  await expect(documentButtons(page)).toHaveText([/^a\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["b.pdf"]);
  await expect(passwordField(page)).toHaveCount(0);
  await saved(page);
  expect(await documentId(page, firstProject, "a.pdf", inAccount("", person.id))).toBe(id);
  expect(countedFor(person.email)).toBe(10);
});

test("with no answer from the server, every file a password opened goes on waiting, and nothing is counted or left behind", async ({ page }) => {
  const person = await signedIn(page);
  await openPdf(page, ...(await lockedLetters("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveCount(2);
  await page.route(claimRoute, (route) => route.abort("connectionrefused"));

  await typePassword(page, lockedPassword);

  await expect(passwordResult(page)).toHaveText(noAnswerReason);
  await expect(lockedSection(page)).toContainText(noAnswerReason);
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf"]);
  await expect(documentButtons(page)).toHaveCount(0);
  const folder = inAccount(await projectFolder(page, firstProject, inAccount("", person.id)), person.id);
  expect(await storedNamesIn(page, folder)).toEqual([".localguard"]);
  expect(await storedNamesIn(page, `${folder}/.localguard/unlocked`)).toEqual([]);
  await page.unroute(claimRoute);
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("2 files added.");
  expect(countedFor(person.email)).toBe(2);
});

test("an image file is a document: it is added and counted as a PDF is (docs/designs/ocr-and-images.md, section 17)", async ({ page }) => {
  const person = await signedIn(page);

  await openPdf(page, oneWordPdf, fixturePath("fixtures/picture-meta.png"));

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^picture-meta\.png/]);
  await expect(explorer(page).getByText(freeNote(8))).toBeVisible();
  expect(countedFor(person.email)).toBe(2);
});

test("journey 3: with 3 left, a folder of 8 PDFs adds the first 3 in path order, counting 3 as it adds them, and lists the other 5 with the reason", async ({ page }) => {
  const person = await signedIn(page, 7);
  await expect(page.getByText(freeNote(3))).toBeVisible();
  // Path order, not name order: the folder's own files come after its subfolders'.
  const folder = join(await mkdtemp(join(tmpdir(), "free-")), "Statements");
  const paths = ["2023/z-december.pdf", "2024/a-january.pdf", "2024/b-february.pdf", "2024/c-march.pdf", "a-summary.pdf", "b-letter.pdf", "c-notes.pdf", "d-receipt.pdf"];
  for (const path of paths) {
    await mkdir(join(folder, path, ".."), { recursive: true });
    await copyFile(oneWordPdf, join(folder, path));
  }
  // The first two are prepared, and the third held.
  const release = await holdPreparation(page, 2);
  await page.reload();
  await expect(page.getByLabel("Choose a folder")).toBeEnabled();

  await page.getByLabel("Choose a folder").setInputFiles(folder);

  await expect(page.getByRole("listitem").filter({ hasText: firstProject })).toContainText("Adding 3 of 3 documents…");
  await release();
  await expect(documentButtons(page)).toHaveText([/^z-december\.pdf/, /^a-january\.pdf/, /^b-february\.pdf/]);
  await expectNotAdded(page, limitReason, ["c-march.pdf", "a-summary.pdf", "b-letter.pdf", "c-notes.pdf", "d-receipt.pdf"]);
  await expect(explorer(page).getByText(usedUp)).toBeVisible();
  expect(countedFor(person.email)).toBe(10);
});

test("at 10, the projects still open and clean, and a further add is refused with the reason while the add controls stay as they are", async ({ page }) => {
  const person = await signedIn(page, 9);
  await openPdf(page, oneWordPdf);
  await expect(explorer(page).getByText(usedUp)).toBeVisible();

  await addDocuments(page, twoPagePdf);

  await expectNotAdded(page, limitReason, ["two-pages.pdf"]);
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expect(page.getByLabel("Add documents")).toBeEnabled();
  await markText(page, 1, janeRoe, "Person");
  expect(await applyAndDownload(page)).toMatch(/\.pdf$/);

  await goHome(page);
  await expect(page.getByText(usedUp)).toBeVisible();
  await expect(page.getByLabel("New project")).toBeEnabled();
  await page.reload();
  await projectButton(page, firstProject).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  expect(countedFor(person.email)).toBe(10);
});

test("with no free document left, a file removed from the project is added again under its old id and not counted, and a new file chosen with it is refused", async ({ page }) => {
  const person = await signedIn(page, 9);
  await openPdf(page, oneWordPdf);
  await expect(explorer(page).getByText(usedUp)).toBeVisible();
  await saved(page);
  const within = inAccount("", person.id);
  const idOf = async () => Reflect.get(Object(Reflect.get(Object(await projectFile(page, firstProject, within)), "documents")?.[0]), "id");
  const id = await idOf();
  await explorer(page).getByRole("button", { name: "Remove one-word.pdf" }).click();
  await page.getByRole("dialog", { name: "Remove one-word.pdf from this project?" }).getByRole("button", { name: "Remove" }).click();
  await expect(documentButtons(page)).toHaveCount(0);

  await addDocuments(page, oneWordPdf, twoPagePdf);

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expectNotAdded(page, limitReason, ["two-pages.pdf"]);
  await saved(page);
  expect(await idOf()).toBe(id);
  expect(countedFor(person.email)).toBe(10);
});

test("on the projects page, files the allowance leaves out show in the notification area with Upgrade: Dismiss puts the message away, and Upgrade goes to checkout", async ({ page }) => {
  const person = await signedIn(page, 10);

  await openPdf(page, oneWordPdf, twoPagePdf, crossPagePdf);

  // Up to three names show in the message itself.
  const refused = await expectNotAdded(page, limitReason, ["cross-page.pdf", "one-word.pdf", "two-pages.pdf"]);
  await expect(notifications(page)).toHaveAttribute("aria-live", "polite");
  await expect(refused).toContainText(`${limitReason} Upgrade`);
  await refused.getByRole("button", { name: "Dismiss" }).click();
  await expect(refused).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Hide personal data across a whole project" })).toBeFocused();

  // Four or more go behind "Show files".
  await openPdf(page, oneWordPdf, twoPagePdf, crossPagePdf, imagePdf);
  await expectNotAdded(page, limitReason, ["cross-page.pdf", "image.pdf", "one-word.pdf", "two-pages.pdf"]);
  await notAdded(page, limitReason).getByRole("link", { name: "Upgrade" }).click();

  // The hand-off page posts on to the stand-in's Hosted Checkout, whose Pay sends the browser back through the server.
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByText(/free documents/)).toHaveCount(0);
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  expect(account("show", person.email)).toContain("State:      paid");
});

test("in a project, files the allowance leaves out show in the notification area, and the message stays while another document opens until Dismiss", async ({ page }) => {
  await signedIn(page, 8);
  await openPdf(page, oneWordPdf);
  await saved(page);

  await addDocuments(page, crossPagePdf, twoPagePdf);

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^cross-page\.pdf/]);
  const refused = await expectNotAdded(page, limitReason, ["two-pages.pdf"]);
  await expect(refused.getByRole("link", { name: "Upgrade" })).toBeVisible();
  await show(page, "one-word.pdf");
  await expect(refused).toBeVisible();
  await refused.getByRole("button", { name: "Dismiss" }).click();
  await expect(refused).toHaveCount(0);
});

test("with no answer from the server, after 3 tries, a new project is not made and an add adds nothing: each file is refused with the reason, and nothing is counted or left behind", async ({ page }) => {
  const person = await signedIn(page);
  let tries: number[] = [];
  const noAnswer = (route: Route) => {
    tries.push(Date.now());
    return route.abort("connectionrefused");
  };
  /** Each try came a second or more after the one before. */
  const spaced = () => tries.slice(1).every((at, index) => at - (tries[index] ?? at) >= 950);
  await page.route(claimRoute, noAnswer);

  await openPdf(page, oneWordPdf);

  await expectNotAdded(page, noAnswerReason, ["one-word.pdf"]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(tries).toHaveLength(3);
  expect(spaced()).toBe(true);
  expect(await projectsOf(page, person.id)).toEqual([]);

  await page.unroute(claimRoute);
  await openPdf(page, oneWordPdf);
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await saved(page);
  await page.route(claimRoute, noAnswer);
  tries = [];

  await addDocuments(page, twoPagePdf);

  await expectNotAdded(page, noAnswerReason, ["two-pages.pdf"]);
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  expect(tries).toHaveLength(3);
  expect(countedFor(person.email)).toBe(1);
  const folder = inAccount(await projectFolder(page, firstProject, inAccount("", person.id)), person.id);
  expect(await storedNamesIn(page, folder)).toEqual([".localguard", "one-word.pdf"]);
  expect(await storedNamesIn(page, `${folder}/.localguard/${READER}/working`)).toHaveLength(1);

  // An import claims too, even of the account's own project, and copies nothing with no answer.
  await goHome(page);
  await copyStored(page, folder, "Brought/Own");
  tries = [];
  await importFrom(page, "Brought/Own");
  await expect(notifications(page).getByRole("alert")).toHaveText(noAnswerReason);
  expect(tries).toHaveLength(3);
  expect(await projectsOf(page, person.id)).toHaveLength(1);
});

test("a claim the server turns away, 401 or 403, is not tried again: the app checks in at once and shows the sign-in page or the pay page, and nothing is added or counted", async ({ page, context }) => {
  const person = await signedIn(page);
  let claims = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/documents/claim") claims += 1;
  });
  await context.clearCookies({ name: "rd_session" });

  await openPdf(page, oneWordPdf);

  await expect(signInHeading(page)).toBeVisible();
  expect(claims).toBe(1);
  expect(await projectsOf(page, person.id)).toEqual([]);

  const lapsing = await signedIn(page);
  account("grant", lapsing.email, "--until", "2020-01-01", "--note", "ended", "--yes");
  claims = 0;

  await openPdf(page, oneWordPdf);

  await expect(page.getByRole("heading", { name: "Your plan has lapsed" })).toBeVisible();
  expect(claims).toBe(1);
  expect(countedFor(lapsing.email)).toBe(0);
});

test("of two tabs that each make a project with the last free document at once, one gets it and the other is refused with the reason", async ({ page, context }) => {
  const person = await signedIn(page, 9);
  const other = await context.newPage();
  await openApp(other, "/", { account: person.id });
  // Each tab's claim waits until both have been sent.
  const waiting: Route[] = [];
  await context.route(claimRoute, (route) => {
    waiting.push(route);
    if (waiting.length === 2) for (const each of waiting) void each.continue();
  });

  await Promise.all([openPdf(page, oneWordPdf), openPdf(other, twoPagePdf)]);

  await expect.poll(async () => (await breadcrumb(page).count()) + (await breadcrumb(other).count())).toBe(1);
  const [made, refused] = (await breadcrumb(page).count()) === 1 ? [page, other] : [other, page];
  await expect(explorer(made).getByText(usedUp)).toBeVisible();
  await expectNotAdded(refused, limitReason, [refused === page ? "one-word.pdf" : "two-pages.pdf"]);
  expect(countedFor(person.email)).toBe(10);
});

test("importing one's own project is free; another account's is counted, or refused whole with both numbers when its new documents do not fit, and then nothing is copied", async ({ page }) => {
  const owner = await signedIn(page);
  const ownProject = await projectMade(page, owner.id);
  await copyStored(page, inAccount(ownProject, owner.id), "Brought/Own");
  await importFrom(page, "Brought/Own");
  await expect(projectButton(page, `${firstProject} (2)`)).toBeVisible();
  expect(countedFor(owner.email)).toBe(1);

  await signOut(page);
  const other = await signedIn(page, 8);
  await importFrom(page, `${owner.id}/${ownProject}`);
  await expect(projectButton(page, firstProject)).toBeVisible();
  expect(countedFor(other.email)).toBe(9);

  // The owner adds two documents to the project, which the other account has not added.
  await signOut(page);
  await signedInAgain(page, owner);
  await projectButton(page, firstProject).click();
  await addDocuments(page, twoPagePdf, crossPagePdf);
  await expect(documentButtons(page)).toHaveCount(3);
  await saved(page);
  await goHome(page);
  await signOut(page);
  await signedInAgain(page, other);

  await importFrom(page, `${owner.id}/${ownProject}`);

  await expect(notifications(page).getByRole("alert")).toHaveText("This project has 2 documents you have not added before, and you have 1 free document left.");
  expect(await projectsOf(page, other.id)).toHaveLength(1);
  expect(countedFor(other.email)).toBe(9);
});

test("an import whose folder changes while its documents are claimed, to hold another document, copies nothing", async ({ page }) => {
  const lender = await signedIn(page);
  const lent = await projectMade(page, lender.id);
  await signOut(page);
  const person = await signedIn(page);
  const own = await projectMade(page, person.id);
  await copyStored(page, inAccount(own, person.id), "Brought/Changing");
  // The claim is for the account's own document; as it is sent, the folder becomes the other account's project.
  await page.route(claimRoute, async (route) => {
    await copyStored(page, `${lender.id}/${lent}`, "Brought/Changing");
    await route.continue();
  });

  await importFrom(page, "Brought/Changing");

  await expect(notifications(page).getByRole("alert")).toHaveText("That project could not be copied in. Check that the disk has space, then import it again.");
  expect(await projectsOf(page, person.id)).toHaveLength(1);
  expect(countedFor(person.email)).toBe(1);
});

test("every way a document enters a project is counted by the server, but duplicating, which brings in none", async ({ page }) => {
  const lender = await signedIn(page);
  const lent = await projectMade(page, lender.id);
  await signOut(page);
  const person = await signedIn(page);

  // A new project from files.
  await openPdf(page, oneWordPdf, twoPagePdf);
  await expect(documentButtons(page)).toHaveCount(2);
  expect(countedFor(person.email)).toBe(2);

  // Adding files to a project.
  await addDocuments(page, crossPagePdf);
  await expect(documentButtons(page)).toHaveCount(3);
  expect(countedFor(person.email)).toBe(3);

  // Duplicating a project.
  await saved(page);
  await goHome(page);
  await page.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(projectButton(page, `${firstProject} (copy)`)).toBeVisible();
  expect(countedFor(person.email)).toBe(3);

  // Importing another account's project.
  await importFrom(page, `${lender.id}/${lent}`);
  await expect(projectButton(page, firstProject)).toHaveCount(2);
  expect(countedFor(person.email)).toBe(4);
  await expect(page.getByText(freeNote(6))).toBeVisible();
});
