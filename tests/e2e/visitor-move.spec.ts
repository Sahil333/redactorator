import { expect, type Page } from "@playwright/test";
import type { StandInIdentity } from "../../server/standins/oidc";
import { account, accountButton, accountIdOf, newIdentity, signedOut, signInAs, signInHeading, signOut, signInWithCode, signingInNextAs } from "./account";
import {
  addType,
  approveAndDownload,
  documentButtons,
  expectMarks,
  firstProject,
  janeRoe,
  letterA,
  markText,
  notifications,
  oneWordPdf,
  openPdf,
  phaseBand,
  projectFile,
  projectFolder,
  restorePasted,
  restoreResult,
  saved,
  selectText,
  setMode,
  showCleaned,
  standInForFolderPicker,
  storedNamesIn,
  twoPagePdf,
  unnamed,
} from "./app";
import { test } from "./coverage";
import { failRemovesFromStart, failRemovesOf, failWritesTo, holdRemoves, restoreRemoves, restoreWrites } from "./fakes";
import { judge } from "./oracle";
import { declineOffer, checkInNow, deleteButton, filesUnder, goHome, google, moveButton, movePage, newAddress, openWith, renameProject, signInButton, visitorProjects, writeUnder } from "./visitors";

// Moving a visitor's projects into the account that signs in, or deleting them
// (docs/designs/try-before-sign-in.md, section 5; CUJs 3, 5 and 6). Every test starts in a browser
// where nobody has signed in.
test.use(signedOut);

const openElsewhere = "LocalGuard AI is open in another tab. Close it there first.";
const notDeleted = "Some files could not be deleted.";
const unreadable = "Projects made in this browser before you signed in can't be read.";

const projectButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** The projects page's projects, by name. */
const projectNames = (page: Page) => page.getByRole("button", { name: /^Actions for / }).evaluateAll((buttons) => buttons.map((button) => (button.getAttribute("aria-label") ?? "").slice("Actions for ".length)).sort());
const listed = (page: Page) => movePage(page).getByRole("listitem");
const tryAgain = (page: Page) => movePage(page).getByRole("button", { name: "Try again" });
const inBrowser = (page: Page) => storedNamesIn(page, "");
const base64 = (text: string) => Buffer.from(text).toString("base64");

/** A visitor with "Client A" of two documents, the first marked, and "Unnamed (1)" of one, which is open. */
async function twoProjects(page: Page): Promise<void> {
  await openWith(page, oneWordPdf, twoPagePdf);
  await documentButtons(page).filter({ hasText: "one-word.pdf" }).click();
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  await goHome(page);
  await renameProject(page, firstProject, "Client A");
  await page.getByLabel("New project").setInputFiles(letterA);
  await expect(documentButtons(page)).toHaveCount(1);
  await saved(page);
}

/** Signs `person` in, in a browser with a visitor's projects, and waits for the page that asks about them. */
async function asked(page: Page, person: StandInIdentity = newIdentity("email")): Promise<StandInIdentity> {
  await signInAs(page, person);
  await expect(movePage(page)).toBeVisible();
  return person;
}

/** Signs `person` in and waits for their app, with no question. */
async function signedIn(page: Page, person: StandInIdentity = newIdentity("email")): Promise<StandInIdentity> {
  await signInAs(page, person);
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
  return person;
}

/** Opens the projects page's empty or filled state, whichever shows, for the account signed in. */
const appOpens = (page: Page) => expect(page.getByLabel(/^(Choose files|New project)$/)).toBeEnabled();

test("journey 3: with an emailed code the page names the projects and the address, and Move opens the account with the open project open and the other in the list", async ({ page }) => {
  await twoProjects(page);
  const before = await filesUnder(page, "visitor");
  const address = newAddress();
  await signInButton(page).click();
  await signInWithCode(page, address, movePage(page));

  await expect(movePage(page)).toContainText(`They were made here without an account. You are signed in as ${address}.`);
  await expect(listed(page)).toHaveText(["Client A2 documents", "Unnamed (1)1 document"]);
  await expect(moveButton(page)).toBeFocused();
  await expect(accountButton(page)).toHaveCount(0);
  await moveButton(page).click();

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
  await expect(documentButtons(page)).toHaveText([/^letter-a\.pdf/]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Nothing was copied: every file is where it was.
  expect(Object.keys(await filesUnder(page, "visitor")).filter((path) => !path.startsWith(".localguard/")).sort()).toEqual(expect.arrayContaining(Object.keys(before).filter((path) => path.endsWith(".pdf"))));
  expect(await storedNamesIn(page, await accountIdOf(page))).toEqual([]);
  await goHome(page);
  expect(await projectNames(page)).toEqual(["Client A", "Unnamed (1)"]);

  await page.reload();
  await expect(projectButton(page, "Client A")).toBeVisible();
  await expect(movePage(page)).toHaveCount(0);
  await projectButton(page, "Client A").click();
  await documentButtons(page).filter({ hasText: "one-word.pdf" }).click();
  await expectMarks(page, 1);
});

test("with Google the project that was open opens again once it has moved, and no tour is offered over it", async ({ page }) => {
  await twoProjects(page);
  const person = newIdentity("google");
  // Neither the visitor nor the account has answered the tour's offer.
  await page.evaluate(() => localStorage.removeItem("visitor-tour"));
  await signingInNextAs(page, person, { offer: true });
  await signInButton(page).click();
  await google(page).click();
  await expect(movePage(page)).toBeVisible();
  // Any dialog that shows from here on is noted, even for a moment.
  await page.evaluate(() => {
    const original = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function () {
      Reflect.set(window, "dialogShown", true);
      original.call(this);
    };
  });
  await moveButton(page).click();

  await expect(documentButtons(page)).toHaveText([/^letter-a\.pdf/]);
  expect(await page.evaluate(() => Reflect.get(window, "dialogShown"))).toBeUndefined();
});

test("a moved project keeps its marks, versions, stand-ins and custom types, its restore works, and its cleaned file passes the outside checker", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await selectText(page, 1, janeRoe);
  await addType(page, "Client code");
  await saved(page);
  await approveAndDownload(page);
  await declineOffer(page);
  await goHome(page);
  await page.getByLabel("New project").setInputFiles(oneWordPdf);
  await expect(documentButtons(page)).toHaveCount(1);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await saved(page);
  const before = await filesUnder(page, "visitor");
  await asked(page);
  await moveButton(page).click();
  await appOpens(page);
  expect(await filesUnder(page, "visitor")).toEqual(before);

  await projectButton(page, unnamed(1)).click();
  await expect(phaseBand(page)).toContainText("Approved");
  await expectMarks(page, 1);
  await goHome(page);
  await projectButton(page, unnamed(2)).click();
  await setMode(page, "Pseudonymise");
  await restorePasted(page, "Dear PERSON_1");
  await expect(restoreResult(page)).toContainText("Dear Jane Roe");
  await documentButtons(page).first().click();
  await setMode(page, "Redact");
  await judge(oneWordPdf, await approveAndDownload(page), [
    { check: "absent", values: ["Jane Roe"] },
    { check: "covered", word: "Jane Roe" },
    { check: "positions", words: ["Jane Roe"] },
    { check: "metadata" },
  ]);
});

test("journey 5: Delete them leaves no file of the visitor's, not even an original no project lists, and the limit stays used up", async ({ page }) => {
  await twoProjects(page);
  await writeUnder(page, "visitor/left-by-a-closed-tab", { "secret.pdf": base64("an original") });
  await asked(page);
  await deleteButton(page).click();

  await appOpens(page);
  await expect(movePage(page)).toHaveCount(0);
  expect(await inBrowser(page)).toEqual([await accountIdOf(page)]);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith("reopen-project/")))).toEqual([]);
  await expect(page.getByLabel("Choose files")).toBeEnabled();

  // As if nobody had signed in: the three are still counted.
  const id = await accountIdOf(page);
  await signOut(page);
  await page.goto("/favicon.svg");
  await page.evaluate(async (id) => (await navigator.storage.getDirectory()).removeEntry(id, { recursive: true }), id);
  await page.goto("/");
  await expect(page.getByText("You have added your 3 documents.")).toBeVisible();
});

test("journey 5: signing out on the page, or loading it again, changes nothing and the question returns, also to another account", async ({ page }) => {
  await twoProjects(page);
  const before = await filesUnder(page, "visitor");
  const first = await asked(page);

  await page.reload();
  await expect(movePage(page)).toBeVisible();
  await movePage(page).getByRole("button", { name: "Sign out" }).click();
  await expect(signInHeading(page)).toBeVisible();
  await page.reload();
  await expect(signInHeading(page)).toBeVisible();
  expect(await filesUnder(page, "visitor")).toEqual(before);
  expect(await inBrowser(page)).not.toContain("visitor.json");

  const second = await asked(page);
  await expect(movePage(page)).toContainText(second.email);
  await expect(listed(page)).toHaveCount(2);
  await moveButton(page).click();
  await appOpens(page);
  await expect(projectButton(page, "Client A")).toBeVisible();

  // The first account is asked nothing now, and sees none of them.
  await signOut(page);
  await signedIn(page, first);
  await appOpens(page);
  await expect(movePage(page)).toHaveCount(0);
  await expect(projectButton(page, "Client A")).toHaveCount(0);
  await expect(page.getByLabel("Choose files")).toBeEnabled();
});

test("when something cannot be deleted the page says so, and Try again goes on with it", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await asked(page);
  await failRemovesOf(page, "visitor");

  await deleteButton(page).click();

  await expect(movePage(page).getByRole("alert")).toHaveText(notDeleted);
  await expect(moveButton(page)).toHaveCount(0);
  await expect(movePage(page).getByRole("button", { name: "Sign out" })).toBeVisible();
  await tryAgain(page).click();
  await expect(movePage(page).getByRole("alert")).toHaveText(notDeleted);
  expect(await inBrowser(page)).toContain("visitor.json");

  await restoreRemoves(page);
  await tryAgain(page).click();
  await appOpens(page);
  expect(await inBrowser(page)).toEqual([await accountIdOf(page)]);
});

test("a deletion the closed tab stopped half way is finished at the next start, for another account and before the sign-in page too", async ({ page, context }) => {
  const closed = await context.newPage();
  await openWith(closed, oneWordPdf);
  await asked(closed);
  await holdRemoves(closed, "visitor");
  await deleteButton(closed).click();
  await expect(movePage(closed).getByRole("button", { name: "Deleting…" })).toBeVisible();
  await page.goto("/favicon.svg");
  await expect.poll(() => inBrowser(page)).toContain("visitor.json");
  await closed.close();
  expect(await inBrowser(page)).toContain("visitor");

  await signInAs(page, newIdentity("email"));

  await appOpens(page);
  await expect(movePage(page)).toHaveCount(0);
  await expect.poll(async () => (await inBrowser(page)).filter((name) => name.startsWith("visitor"))).toEqual([]);

  // Once more, with nobody signed in when the app opens.
  await signOut(page);
  await page.goto("/favicon.svg");
  await writeUnder(page, "", { "visitor/p/secret.pdf": base64("an original"), "visitor.json": base64('{"version":1,"deleting":true}') });
  await page.goto("/");
  await expect(signInHeading(page)).toBeVisible();
  expect((await inBrowser(page)).filter((name) => name.startsWith("visitor"))).toEqual([]);
});

test("a deletion that still cannot be finished keeps nobody from their account, and nothing of it is shown", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await page.goto("/favicon.svg");
  await writeUnder(page, "", { "visitor.json": base64('{"version":1,"deleting":true}') });
  await failRemovesFromStart(page, "visitor");

  await signedIn(page);

  await appOpens(page);
  await expect(movePage(page)).toHaveCount(0);
  await expect(projectButton(page, firstProject)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("with the app open as a visitor in another tab both buttons say so and change nothing, and Try again works once it is closed", async ({ page, context }) => {
  const visitor = await context.newPage();
  await openWith(visitor, oneWordPdf);
  const before = await filesUnder(visitor, "visitor");
  await asked(page);

  for (const press of [moveButton, deleteButton]) {
    await press(page).click();
    await expect(movePage(page).getByRole("alert")).toHaveText(openElsewhere);
    await expect(moveButton(page)).toHaveCount(0);
    await expect(deleteButton(page)).toHaveCount(0);
    await tryAgain(page).click();
    await expect(movePage(page).getByRole("alert")).toHaveText(openElsewhere);
    expect(await filesUnder(visitor, "visitor")).toEqual(before);
    expect(await inBrowser(visitor)).not.toContain("visitor.json");
    await page.reload();
  }
  await expect(documentButtons(visitor)).toHaveCount(1);

  await moveButton(page).click();
  await expect(movePage(page).getByRole("alert")).toHaveText(openElsewhere);
  await visitor.close();
  await tryAgain(page).click();
  await expect(projectButton(page, firstProject)).toBeVisible();
});

test("of two tabs on the page the first answer wins, and the other opens the account", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  await asked(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(movePage(other)).toBeVisible();

  await moveButton(page).click();
  await expect(projectButton(page, firstProject)).toBeVisible();
  await deleteButton(other).click();

  await expect(projectButton(other, firstProject)).toBeVisible();
  await expect(other.getByRole("alert")).toHaveCount(0);
  expect(await visitorProjects(page)).toHaveLength(1);
});

test("of two tabs answering Delete and then Move, the projects are gone and both open the account", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  await asked(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(movePage(other)).toBeVisible();

  await deleteButton(page).click();
  await appOpens(page);
  await moveButton(other).click();

  await appOpens(other);
  await expect(projectButton(other, firstProject)).toHaveCount(0);
  expect(await inBrowser(page)).toEqual([await accountIdOf(page)]);
});

test("two tabs answering Move and Delete in the same moment end with the projects whole or gone, and no tab stuck", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  const before = await filesUnder(page, "visitor");
  await asked(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(movePage(other)).toBeVisible();

  await Promise.all([moveButton(page).click(), deleteButton(other).click()]);

  for (const tab of [page, other]) {
    // One that found the other answering that instant says so, and goes on with Try again.
    await expect(accountButton(tab).or(tryAgain(tab))).toBeVisible();
    if (await tryAgain(tab).isVisible()) await tryAgain(tab).click();
    await expect(accountButton(tab)).toBeVisible();
  }
  const left = (await inBrowser(page)).filter((name) => name.startsWith("visitor"));
  if (left.length === 0) return;
  expect(left).toEqual(["visitor", "visitor.json"]);
  expect(await filesUnder(page, "visitor")).toMatchObject(before);
});

test("when a visitor's tab adds a project while the page shows, Delete shows the new list and asks again", async ({ page, context }) => {
  const visitor = await context.newPage();
  await openWith(visitor, oneWordPdf);
  await asked(page);
  await expect(listed(page)).toHaveCount(1);
  await goHome(visitor);
  await visitor.getByLabel("New project").setInputFiles(letterA);
  await expect(documentButtons(visitor)).toHaveCount(1);
  await saved(visitor);
  await visitor.close();

  await deleteButton(page).click();

  await expect(listed(page)).toHaveText(["Unnamed (1)1 document", "Unnamed (2)1 document"]);
  await expect(movePage(page).getByRole("status")).toHaveText("The list has changed. Choose again.");
  await deleteButton(page).click();
  await appOpens(page);
  expect(await inBrowser(page)).not.toContain("visitor");
});

test("an account whose own folder holds a project too sees both, a clashing name numbered, and both move into a folder on the computer", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openWith(page, oneWordPdf);
  const files = await filesUnder(page, "visitor");
  await signedInTaking(page);
  const id = await accountIdOf(page);
  // As after the release before was back for a while: a project of the account's own folder, with the visitor folder's name.
  await page.goto("/favicon.svg");
  await writeUnder(page, id, asAnother(files));

  await page.goto("/");

  await expect(projectButton(page, unnamed(2))).toBeVisible();
  expect(await projectNames(page)).toEqual([unnamed(1), unnamed(2)]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await visitorProjects(page)).toHaveLength(2);

  await page.goto("/favicon.svg");
  await writeUnder(page, id, asAnother(files, "b"));
  await page.goto("/");
  await expect(projectButton(page, unnamed(3))).toBeVisible();
  // One more in the account's own folder, made as the app runs, so that the folder takes from both.
  await writeUnder(page, id, asAnother(files, "c"));
  await page.getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
  await expect(projectButton(page, unnamed(4))).toBeVisible();
  expect(await projectNames(page)).toEqual([unnamed(1), unnamed(2), unnamed(3), unnamed(4)]);
  expect(await visitorProjects(page)).toEqual([]);
  expect(await storedNamesIn(page, id)).toEqual([]);

  // Opened again on a later visit, the folder takes what either holds by then.
  await page.goto("/favicon.svg");
  await writeUnder(page, "visitor", asAnother(files, "d"));
  await page.goto("/");
  await expect(projectButton(page, unnamed(5))).toBeVisible();
  expect(await visitorProjects(page)).toEqual([]);
});

/** Signs a new account in and moves the visitor's projects to it. */
async function signedInTaking(page: Page): Promise<void> {
  await asked(page);
  await moveButton(page).click();
  await appOpens(page);
}

/** The one project among `files`, a visitor folder's, as another project of the same name: with an id and folder of its own, made of `letter`. */
function asAnother(files: Record<string, string>, letter = "a"): Record<string, string> {
  const id = `${letter.repeat(8)}-0000-4000-8000-000000000000`;
  return Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => !path.startsWith(".localguard/"))
      .map(([path, bytes]) => {
        const [folder = "", ...rest] = path.split("/");
        const isRecord = path.endsWith("/.localguard/project-4.json");
        return [[id, ...rest].join("/"), isRecord ? base64(Buffer.from(bytes, "base64").toString().replaceAll(folder, id)) : bytes];
      }),
  );
}

test("a project open in another tab as the two folders are brought together is said in words of their own", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  const files = await filesUnder(page, "visitor");
  await signedInTaking(page);
  const id = await accountIdOf(page);
  // Two of them, and the sentence is said once.
  const own = { ...asAnother(files), ...asAnother(files, "b") };
  await writeUnder(page, id, own);
  const holder = await context.newPage();
  await holder.goto("/favicon.svg");
  await holder.evaluate(
    (ids) => {
      for (const projectId of ids) void navigator.locks.request(`redactorator-project:${projectId}`, () => new Promise(() => undefined));
    },
    [...new Set(Object.keys(own).map((path) => path.split("/")[0] ?? ""))],
  );

  await page.reload();

  await expect(notifications(page).getByRole("alert")).toHaveText("Some projects could not be brought together. Reload the page to try again.");
  await expect(projectButton(page, unnamed(1))).toBeVisible();
  await holder.close();
  await page.reload();
  await expect(projectButton(page, unnamed(3))).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("an empty visitor.json, which a tab closed as it answered leaves, asks the question again", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await page.goto("/favicon.svg");
  await writeUnder(page, "", { "visitor.json": "" });

  await asked(page);
  await moveButton(page).click();

  await expect(projectButton(page, firstProject)).toBeVisible();
});

for (const [what, text] of [
  ["damaged", "{"],
  ["of a later version", '{"version":2,"owner":"acct-aaaaaaaaaaaaaaaaaaaa"}'],
] as const)
  test(`a visitor.json that is ${what} shuts the visitor's folder alone: nobody is asked, no visitor's app opens in it, and every account opens its own projects with a message`, async ({ page }) => {
    await standInForFolderPicker(page, "Picked");
    await openWith(page, oneWordPdf);
    await page.goto("/favicon.svg");
    await writeUnder(page, "", { "visitor.json": base64(text) });
    await page.goto("/");
    await expect(signInHeading(page)).toBeVisible();

    for (const person of [newIdentity("email"), newIdentity("email")]) {
      await signedIn(page, person);
      await expect(movePage(page)).toHaveCount(0);
      await expect(notifications(page).getByRole("alert")).toHaveText(unreadable);
      await openPdf(page, twoPagePdf);
      await expect(documentButtons(page)).toHaveText([/^two-pages\.pdf/]);
      await saved(page);
      await page.reload();
      await expect(documentButtons(page)).toHaveText([/^two-pages\.pdf/]);
      await goHome(page);
      expect(await projectNames(page)).toEqual([firstProject]);
      await projectFolder(page, firstProject, await accountIdOf(page));
      // Choosing a folder moves the account's own projects, and says again what is left out.
      await page.getByRole("button", { name: "Choose a folder for projects" }).click();
      await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
      await expect(notifications(page).getByRole("alert")).toHaveText(unreadable);
      expect(await projectNames(page)).toEqual([firstProject]);
      await signOut(page);
    }
    expect(await visitorProjects(page)).toHaveLength(1);
  });

test("a lapsed account sees its pay page, and the question waits until it has paid", async ({ page }) => {
  const person = newIdentity("email");
  await openWith(page, oneWordPdf);
  await asked(page, person);
  account("grant", person.email, "--until", "2020-01-01", "--note", "ended", "--yes");
  await page.reload();

  await expect(page.getByRole("heading", { name: "Your plan has lapsed" })).toBeVisible();
  await expect(movePage(page)).toHaveCount(0);
  account("grant", person.email, "--until", "2099-01-01", "--note", "paid", "--yes");
  await page.reload();
  await expect(movePage(page)).toBeVisible();
});

test("with no projects the account opens with no question, and the visitor's settings go, unless a visitor's app is open in another tab", async ({ page, context }) => {
  const visitor = await context.newPage();
  await openWith(visitor, oneWordPdf);
  await selectText(visitor, 1, janeRoe);
  await addType(visitor, "Client code");
  await saved(visitor);
  await goHome(visitor);
  await visitor.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await visitor.getByRole("menuitem", { name: "Delete" }).click();
  await visitor.getByRole("button", { name: "Delete project" }).click();
  await expect(visitor.getByLabel("Choose files")).toBeEnabled();

  const person = await signedIn(page);
  await appOpens(page);
  await expect(movePage(page)).toHaveCount(0);
  expect(Object.keys(await filesUnder(page, "visitor"))).toEqual([".localguard/settings.json"]);
  await visitor.close();

  await page.reload();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
  await expect.poll(() => filesUnder(page, "visitor")).toEqual({});
});

test("a visitor's folder that cannot be listed keeps nobody out: the account opens, and the question comes back the next time", async ({ page }) => {
  await openWith(page, oneWordPdf);
  const person = await asked(page);
  await page.evaluate(() => sessionStorage.setItem("unlistable", "1"));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("unlistable") === null) return;
    const original = FileSystemDirectoryHandle.prototype.entries;
    Reflect.set(FileSystemDirectoryHandle.prototype, "entries", function (this: FileSystemDirectoryHandle) {
      if (this.name === "visitor") throw new DOMException("The folder can't be read", "NotReadableError");
      return original.call(this);
    });
  });
  await page.reload();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
  await appOpens(page);

  await page.evaluate(() => sessionStorage.removeItem("unlistable"));
  await page.reload();
  await expect(movePage(page)).toBeVisible();
});

test("a project whose record cannot be read is listed as one, and a move that cannot be written says so and can be tried again", async ({ page }) => {
  await openWith(page, oneWordPdf);
  await page.goto("/favicon.svg");
  await writeUnder(page, "visitor/Broken/.localguard", { "project-4.json": base64("{") });
  await asked(page);
  await expect(listed(page)).toHaveText(["Unnamed (1)1 document", "A project that can't be read"]);
  await failWritesTo(page, /^visitor\.json$/);

  await moveButton(page).click();

  await expect(movePage(page).getByRole("alert")).toHaveText("These projects could not be moved.");
  await restoreWrites(page);
  await tryAgain(page).click();
  await expect(projectButton(page, firstProject)).toBeVisible();
});

test("a check-in while the page shows leaves it, and one that finds the session ended shows the sign-in page", async ({ page, context }) => {
  await openWith(page, oneWordPdf);
  await asked(page);
  await checkInNow(page);
  await expect(movePage(page)).toBeVisible();
  await context.clearCookies({ name: "rd_session" });

  await checkInNow(page);

  await expect(signInHeading(page)).toBeVisible();
  expect(await visitorProjects(page)).toHaveLength(1);
});

test("journey 6: a folder on the computer that holds another “Client A” of the account shows both, the moved one numbered", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openWith(page, oneWordPdf);
  await goHome(page);
  await renameProject(page, firstProject, "client a");
  const there = asAnother(await filesUnder(page, "visitor"));
  await renameProject(page, "client a", "Client A");
  await signedInTaking(page);
  const id = await accountIdOf(page);
  await writeUnder(page, `Picked/${id}`, there);

  await page.getByRole("button", { name: "Choose a folder for projects" }).click();

  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
  await expect(projectButton(page, "Client A (2)")).toBeVisible();
  expect(await projectNames(page)).toEqual(["Client A (2)", "client a"]);
  await projectButton(page, "Client A (2)").click();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  expect(await projectFile(page, "Client A (2)", `Picked/${id}`)).toHaveProperty("name", "Client A (2)");
});
