import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { firstProject, inAccount, notifications, oneWordPdf, openApp, openPdf, permissionAsksAgain, projectFolder, saved, standInForFolderPicker, storedNamesIn } from "./app";
import { accountButton, accountIdOf, newIdentity, signedOut, signInAs, signOut } from "./account";
import type { StandInIdentity } from "../../server/standins/oidc";

// Projects per account (docs/designs/accounts-and-offline.md, CUJ 7, Technical Plan, section 10).
// Each account keeps its projects in a subfolder named by its id, of the browser's own storage and
// of a picked folder, or the picked folder itself when it is the account's own. Every test here
// starts signed out and signs in its own accounts.
test.use(signedOut);

const otherAccountsNote = (page: Page) =>
  notifications(page).locator(":scope > li").filter({ hasText: "This folder also holds projects made by another account. Sign in with that account to see them." });
const projectButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, place: string) => page.getByRole("heading", { name: `Projects / ${place}` });

/** Signs `person` in, as a new account, and opens the app on its empty home; with the id that names its subfolders. */
async function signedIn(page: Page, person: StandInIdentity = newIdentity("email")) {
  await signInAs(page, person);
  const id = await accountIdOf(page);
  await openApp(page, "/", { account: id });
  return { ...person, id };
}

/** Signs `person` in again, as an account that has projects, and waits until the page shows it. */
async function signedInAgain(page: Page, person: StandInIdentity) {
  await signInAs(page, person);
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
}

/** Makes a project of one-word.pdf, saved, and goes back to the projects. */
async function projectMade(page: Page): Promise<void> {
  await openPdf(page, oneWordPdf);
  await saved(page);
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(projectButton(page, firstProject)).toBeVisible();
}

/** Chooses the folder the picker stands in for, from the folder card or, on the empty home, its link. */
async function chooseFolder(page: Page, place: string): Promise<void> {
  const choose = page.getByRole("button", { name: /^(Choose a folder for projects|Open your projects folder)$/ });
  await choose.click();
  await expect(choose).toHaveCount(0);
  await expect(page.getByText(/^Moving your projects/)).toHaveCount(0);
  await expect(heading(page, place).or(page.getByLabel("Choose files"))).toBeVisible();
}

test("a second account that chooses the same folder sees none of the first account's projects, and a note that the folder holds them", async ({ page }) => {
  await standInForFolderPicker(page, "Shared");
  const first = await signedIn(page);
  await projectMade(page);
  await chooseFolder(page, "Shared");
  await expect(heading(page, "Shared")).toBeVisible();
  await expect(otherAccountsNote(page)).toHaveCount(0);
  await signOut(page);

  const second = await signedIn(page);
  await chooseFolder(page, "Shared");

  // No bare empty list: the note says whose projects are missing from it.
  await expect(otherAccountsNote(page)).toBeVisible();
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await expect(projectButton(page, firstProject)).toHaveCount(0);
  expect(await storedNamesIn(page, "Shared")).toEqual([first.id, second.id].sort());
  // The second account's subfolder holds only the settings it moved in.
  await expect.poll(() => storedNamesIn(page, `Shared/${second.id}`)).toEqual([".redactorator"]);

  // The folder is remembered, and the note shows again on the next visit, beside the account's own projects.
  await page.reload();
  await expect(otherAccountsNote(page)).toBeVisible();
  await projectMade(page);
  await expect(heading(page, "Shared")).toBeVisible();
  await expect(otherAccountsNote(page)).toBeVisible();
  await expect(page.getByRole("list").getByRole("button", { name: /^Unnamed/ })).toHaveCount(1);

  // A notice: Dismiss puts it away until the next load, also while a project is opened and left.
  await otherAccountsNote(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(otherAccountsNote(page)).toHaveCount(0);
  await page.getByRole("list").getByRole("button", { name: /^Unnamed/ }).click();
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(heading(page, "Shared")).toBeVisible();
  await expect(otherAccountsNote(page)).toHaveCount(0);
  await page.reload();
  await expect(otherAccountsNote(page)).toBeVisible();
});

/** Makes the folder named `name` unreadable to the page, now and after a reload, as a folder the browser can't list. */
async function unreadable(page: Page, name: string): Promise<void> {
  const install = (name: string) => {
    const entries = FileSystemDirectoryHandle.prototype.entries;
    Reflect.set(FileSystemDirectoryHandle.prototype, "entries", function (this: FileSystemDirectoryHandle) {
      if (this.name === name) throw new DOMException("The folder can't be read", "NotReadableError");
      return entries.call(this);
    });
  };
  await page.addInitScript(install, name);
  await page.evaluate(install, name);
}

/** The first account keeps a project in the picked folder "Shared"; then it signs out. */
async function firstAccountShares(page: Page) {
  await standInForFolderPicker(page, "Shared");
  const first = await signedIn(page);
  await projectMade(page);
  await chooseFolder(page, "Shared");
  await signOut(page);
  return first;
}

test("when Chrome asks again for the folder, the note shows once it is reopened", async ({ page }) => {
  await firstAccountShares(page);
  await signedIn(page);
  await chooseFolder(page, "Shared");
  await expect(otherAccountsNote(page)).toBeVisible();

  await permissionAsksAgain(page);
  await page.reload();
  const reopen = page.getByRole("region", { name: "Reopen your projects folder" });
  await expect(reopen).toBeVisible();
  await expect(otherAccountsNote(page)).toHaveCount(0);
  await reopen.getByRole("button", { name: "Reopen your projects folder" }).click();

  await expect(reopen).toHaveCount(0);
  await expect(otherAccountsNote(page)).toBeVisible();
});

test("another account's folder that can't be read goes unmentioned and keeps no account from its own projects", async ({ page }) => {
  const first = await firstAccountShares(page);
  await signedIn(page);
  await projectMade(page);
  await unreadable(page, first.id);

  await chooseFolder(page, "Shared");
  await expect(heading(page, "Shared")).toBeVisible();
  await expect(projectButton(page, firstProject)).toBeVisible();
  await expect(otherAccountsNote(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.reload();
  await expect(projectButton(page, firstProject)).toBeVisible();
  await expect(otherAccountsNote(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a folder where another account keeps only its settings brings no note", async ({ page }) => {
  await standInForFolderPicker(page, "Shared");
  const first = await signedIn(page);
  await chooseFolder(page, "Shared");
  // The settings openApp stored moved into the folder with the account.
  await expect.poll(() => storedNamesIn(page, `Shared/${first.id}`).catch(() => [])).toEqual([".redactorator"]);
  await signOut(page);

  await signedIn(page);
  await chooseFolder(page, "Shared");

  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await expect(otherAccountsNote(page)).toHaveCount(0);
});

test("signing out and in as another account in the same tab shows only that account's projects, kept in the browser", async ({ page }) => {
  const first = await signedIn(page);
  await projectMade(page);
  await signOut(page);

  const second = await signedIn(page);
  await expect(projectButton(page, firstProject)).toHaveCount(0);
  // The browser's own storage has no note: only a picked folder does.
  await expect(otherAccountsNote(page)).toHaveCount(0);
  await projectMade(page);
  // Each account's project is in its own subfolder of the browser's storage.
  expect(await storedNamesIn(page, "")).toEqual(expect.arrayContaining([first.id, second.id]));
  await projectFolder(page, firstProject, first.id);
  await projectFolder(page, firstProject, second.id);
  await signOut(page);

  await signedInAgain(page, first);
  await expect(page.getByRole("list").getByRole("button", { name: /^Unnamed/ })).toHaveCount(1);
});

test("when another tab signs in as someone else, this tab lists that account's projects, not the first's", async ({ page, context }) => {
  await signedIn(page);
  await projectMade(page);
  const other = newIdentity("email");
  const second = await context.newPage();
  await signInAs(second, other);
  await expect(accountButton(second)).toHaveAccessibleName(`Account: ${other.email}`);

  // A check-in, as the browser coming back online runs one, finds the other account.
  await page.evaluate(() => dispatchEvent(new Event("online")));

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${other.email}`);
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await expect(projectButton(page, firstProject)).toHaveCount(0);
});

test("each account remembers its own projects folder", async ({ page }) => {
  const first = await signedIn(page);
  await projectMade(page);
  await standInForFolderPicker(page, "First's");
  await chooseFolder(page, "First's");
  await expect(heading(page, "First's")).toBeVisible();
  await signOut(page);

  // The second account has picked no folder, so its projects are in the browser, with the card to choose one.
  await signedIn(page);
  await projectMade(page);
  await expect(heading(page, "Browser")).toBeVisible();
  await standInForFolderPicker(page, "Second's");
  await chooseFolder(page, "Second's");
  await expect(heading(page, "Second's")).toBeVisible();
  await signOut(page);

  await signedInAgain(page, first);
  await expect(heading(page, "First's")).toBeVisible();
  await expect(projectButton(page, firstProject)).toBeVisible();
});

test("a folder refused as one project's own leaves no subfolder behind in it", async ({ page }) => {
  const person = await signedIn(page);
  await projectMade(page);
  const folder = await projectFolder(page, firstProject, person.id);
  await standInForFolderPicker(page, inAccount(folder, person.id));

  await page.getByRole("button", { name: "Choose a folder for projects" }).click();

  await expect(notifications(page).getByRole("alert")).toHaveText(`“${folder}” is one project's own folder. Choose the folder that holds your projects, or a new empty folder.`);
  expect(await storedNamesIn(page, inAccount(folder, person.id))).toEqual([".redactorator", "one-word.pdf"]);
});

test("an account that picks its own folder, as Finder shows it, keeps its projects in that folder itself, on later visits too", async ({ page }) => {
  const person = await signedIn(page);
  await projectMade(page);
  const own = `Projects/${person.id}`;
  await standInForFolderPicker(page, own);

  await chooseFolder(page, person.id);

  // The project kept in the browser moved into the picked folder itself, with no folder of the same name inside it.
  await expect(projectButton(page, firstProject)).toBeVisible();
  const folder = await projectFolder(page, firstProject, own);
  await expect.poll(() => storedNamesIn(page, own)).toEqual([".redactorator", folder].sort());
  expect(await storedNamesIn(page, "Projects")).toEqual([person.id]);
  await expect(otherAccountsNote(page)).toHaveCount(0);

  await page.reload();
  await expect(heading(page, person.id)).toBeVisible();
  await expect(projectButton(page, firstProject)).toBeVisible();

  // Chrome asks again on a later visit, and the folder reopens as the account's own.
  await permissionAsksAgain(page);
  await page.reload();
  const reopen = page.getByRole("region", { name: "Reopen your projects folder" });
  await reopen.getByRole("button", { name: "Reopen your projects folder" }).click();
  await expect(reopen).toHaveCount(0);
  await expect(heading(page, person.id)).toBeVisible();
  await expect(projectButton(page, firstProject)).toBeVisible();
  expect(await storedNamesIn(page, own)).toEqual([".redactorator", folder].sort());
  expect(await storedNamesIn(page, "Projects")).toEqual([person.id]);
});

test("a picked folder that is another account's own is refused, and nothing is made or moved into it", async ({ page }) => {
  await standInForFolderPicker(page, "Projects");
  const first = await signedIn(page);
  await projectMade(page);
  await chooseFolder(page, "Projects");
  await signOut(page);
  const theirs = `Projects/${first.id}`;
  const before = await storedNamesIn(page, theirs);

  await signedIn(page);
  await projectMade(page);
  await standInForFolderPicker(page, theirs);
  await page.getByRole("button", { name: "Choose a folder for projects" }).click();

  await expect(notifications(page).getByRole("alert")).toHaveText(
    `“${first.id}” is another account's folder. Sign in with that account to see its projects, or choose the folder that holds your projects.`,
  );
  expect(await storedNamesIn(page, theirs)).toEqual(before);
  await expect(heading(page, "Browser")).toBeVisible();
  // Not remembered: the next visit still keeps the projects in the browser.
  await page.reload();
  await expect(heading(page, "Browser")).toBeVisible();
  await expect(projectButton(page, firstProject)).toBeVisible();
  expect(await storedNamesIn(page, theirs)).toEqual(before);
});
