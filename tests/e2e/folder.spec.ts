import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { addType, asTodaysBuild, firstProject, inAccount, janeRoe, letterB, literally, markText, notifications, oneWordPdf, openApp, openPdf, permissionAsksAgain, pickerIds, projectFile, projectFolder, saved, selectText, standInForFolderPicker, storedNames, storedNamesIn, storeUnderOlderReader, unnamed, valuesPanel } from "./app";
import { checked, chooseProfile, findingRows, preparedHits, runButton } from "./auto";
import { fakeDetection, holdWrites } from "./fakes";

const card = (page: Page, title: string) => page.getByRole("region", { name: title });
const keepInFolder = (page: Page) => card(page, "Keep your projects in a folder on this computer");
const projectName = (page: Page) => page.getByRole("navigation", { name: "Breadcrumb" });
const openProject = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const marks = (page: Page) => valuesPanel(page).getByRole("listitem");
const explorer = (page: Page) => page.getByRole("navigation", { name: "Documents" });
/** The path of `path` in the shared account's subfolder of the picked folder "Picked", where the app keeps its projects. */
const inPicked = (path = "") => `Picked/${inAccount(path)}`;

async function goHome(page: Page): Promise<void> {
  await projectName(page).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
}

/** Makes a project from one-word.pdf with "Jane Roe" marked, and goes back to the projects. */
async function markedProject(page: Page): Promise<void> {
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  await goHome(page);
}

/** Clears what the browser keeps for the site, as Chrome's "Delete" in its site data settings does. A picked folder, on disk, stays. */
async function clearSiteData(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((done) => {
      const deleting = indexedDB.deleteDatabase("redactorator");
      deleting.onsuccess = done;
      deleting.onerror = done;
    });
    const root = await navigator.storage.getDirectory();
    for await (const name of root.keys()) if (name !== "Picked" && name !== "Brought") await root.removeEntry(name, { recursive: true });
  });
  await page.reload();
}

const openProjectsFolder = (page: Page) => page.getByRole("button", { name: "Open your projects folder" }).click();

/** Makes Chrome refuse the page the picked folder, as when the user blocked file editing for the site. */
async function permissionBlocked(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.set(FileSystemHandle.prototype, "queryPermission", async () => "denied");
    Reflect.set(FileSystemHandle.prototype, "requestPermission", async () => "denied");
  });
}

async function chooseFolder(page: Page): Promise<void> {
  await keepInFolder(page).getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(keepInFolder(page)).toHaveCount(0);
  await expect(page.getByText(/^Moving your projects/)).toHaveCount(0);
}

test("choosing a folder moves the projects into it, where they open with their marks and review states", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  // The test checks what is in storage, so no settings are stored before the app opens.
  await openApp(page, "/", { auto: "untouched" });
  await markedProject(page);
  const folder = await projectFolder(page, firstProject);

  await chooseFolder(page);
  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
  await expect(page.getByText(/^Projects are kept/)).toHaveCount(0);
  // Chrome remembers the folder it last gave under the product's own id.
  expect(await pickerIds(page)).toEqual(["localguard-projects"]);
  // Nothing is left in the account's subfolder of the browser's own storage; beside it is only the
  // picked folder, which stands in for one on disk, and which holds only the account's subfolder.
  expect(await storedNames(page)).toEqual([]);
  expect(await storedNamesIn(page, "")).toEqual([inAccount(""), "Picked"].sort());
  expect(await storedNamesIn(page, "Picked")).toEqual([inAccount("")]);
  // The project's folder keeps its name as it moves.
  expect(await storedNamesIn(page, inPicked())).toEqual([folder]);
  expect(await storedNamesIn(page, inPicked(folder))).toEqual([".localguard", "one-word.pdf"]);

  // Reload: the folder is remembered, and the project opens from it as it was.
  await page.reload();
  await openProject(page, firstProject);
  await expect(explorer(page)).toContainText("In review");
  await expect(marks(page)).toHaveText([/Jane Roe/]);
});

test("while the projects move into a folder, no project opens until the move ends, so none is left behind", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  const address = new URL(page.url()).hash;
  await goHome(page);
  // From now on every write waits until the test lets it go, so the move stays under way.
  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable;
    const released = new Promise<void>((resolve) => Reflect.set(window, "releaseWrites", resolve));
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      await released;
      return original.apply(this, args);
    };
  });

  await keepInFolder(page).getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(page.getByText(/^Moving your projects/)).toBeVisible();
  await expect(page.getByRole("button", { name: firstProject, exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: `Actions for ${firstProject}` })).toBeDisabled();
  // The address names the project while it is being moved, as Back or a link would.
  await page.evaluate((hash) => {
    location.hash = hash;
  }, address);
  await page.evaluate(() => Reflect.get(window, "releaseWrites")());

  // It opens once the move has ended, from the folder, with no "open in another tab" problem.
  await expect(projectName(page)).toContainText(firstProject);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await storedNames(page)).toEqual([]);
  expect(await storedNamesIn(page, inPicked(`${await projectFolder(page, firstProject, inPicked())}/.localguard`))).toContain("project-4.json");
});

test("a project renamed before it moves keeps its folder's name", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  // The test checks what is in storage, so no settings are stored before the app opens.
  await openApp(page, "/", { auto: "untouched" });
  await markedProject(page);
  const folder = await projectFolder(page, firstProject);
  await page.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Letters");
  await page.getByRole("textbox", { name: "Project name" }).press("Enter");
  await expect(page.getByRole("button", { name: "Letters", exact: true })).toBeVisible();

  await chooseFolder(page);
  expect(await storedNamesIn(page, inPicked())).toEqual([folder]);
  await expect(page.getByRole("button", { name: "Letters", exact: true })).toBeVisible();
});

test("after the browser's site data is cleared, opening the projects folder again brings every project back", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  await markedProject(page);
  await chooseFolder(page);

  await clearSiteData(page);
  await openProjectsFolder(page);
  await openProject(page, firstProject);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
});

test("a project imported again after site data was cleared isn't doubled when its folder is opened", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  // The test checks what is in storage, so no settings are stored before the app opens.
  await openApp(page, "/", { auto: "untouched" });
  await markedProject(page);
  await chooseFolder(page);
  await clearSiteData(page);

  // The project's own folder, imported back into the browser, and then the projects folder chosen.
  const folder = await projectFolder(page, firstProject, inPicked());
  await standInForFolderPicker(page, inPicked(folder));
  await page.getByRole("button", { name: "Import a project" }).click();
  await expect(page.getByRole("button", { name: firstProject, exact: true })).toBeVisible();
  await standInForFolderPicker(page, "Picked");
  await chooseFolder(page);

  await expect(page.getByRole("list").getByRole("button", { name: new RegExp(`^${literally(firstProject)}`) })).toHaveCount(1);
  expect(await storedNamesIn(page, inPicked())).toEqual([folder]);
});

test("custom mark types made inside Chrome join the projects folder's own when it is opened again", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Ref A");
  await saved(page);
  await goHome(page);
  await chooseFolder(page);

  await clearSiteData(page);
  await openPdf(page, oneWordPdf);
  // "Case number" is part of the built-in "Court case number (US)", so it is added through its own row.
  await selectText(page, 1, janeRoe);
  await addType(page, "Case number");
  await saved(page);
  await goHome(page);
  await chooseFolder(page);

  const customTypes = await page.evaluate(async (path) => {
    let records = await navigator.storage.getDirectory();
    for (const name of path.split("/")) records = await records.getDirectoryHandle(name);
    const settings: unknown = JSON.parse(await (await (await records.getFileHandle("settings.json")).getFile()).text());
    return typeof settings === "object" && settings !== null && "customTypes" in settings ? settings.customTypes : undefined;
  }, inPicked(".localguard"));
  expect(customTypes).toEqual(["Ref A", "Case number"]);
});

test("Later hides the folder card until the next visit", async ({ page }) => {
  await openApp(page);
  await markedProject(page);

  // The card says the browser can delete them; once it is put off, a line under the projects says so.
  const deletes = page.getByText("Clearing this site's data in the browser deletes them.");
  await expect(deletes).toHaveCount(0);
  await keepInFolder(page).getByRole("button", { name: "Later" }).click();
  await expect(keepInFolder(page)).toHaveCount(0);
  await expect(deletes).toBeVisible();
  await openProject(page, firstProject);
  await goHome(page);
  await expect(keepInFolder(page)).toHaveCount(0);

  await page.reload();
  await expect(keepInFolder(page)).toBeVisible();
  await expect(deletes).toHaveCount(0);
});

test("when Chrome asks again on a later visit, one button reopens the projects folder", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  await markedProject(page);
  await chooseFolder(page);

  await permissionAsksAgain(page);
  await page.reload();
  const reopen = card(page, "Reopen your projects folder");
  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
  await expect(reopen).toContainText("Your projects are in “Picked”.");
  await reopen.getByRole("button", { name: "Reopen your projects folder" }).click();
  await expect(reopen).toHaveCount(0);
  await openProject(page, firstProject);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
});

test("when Chrome is not allowed to use the projects folder, Reopen says so", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  await markedProject(page);
  await chooseFolder(page);

  await permissionBlocked(page);
  await page.reload();
  await card(page, "Reopen your projects folder").getByRole("button", { name: "Reopen your projects folder" }).click();
  await expect(notifications(page).getByRole("alert")).toHaveText(
    "Chrome didn't allow this page to use “Picked”. Allow it in Chrome's settings for this site, then click Reopen again.",
  );
});

test("one project's own folder is refused as the projects folder", async ({ page }) => {
  await openApp(page);
  await markedProject(page);
  const folder = await projectFolder(page, firstProject);
  await standInForFolderPicker(page, inAccount(folder));

  await keepInFolder(page).getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(notifications(page).getByRole("alert")).toHaveText(
    `“${folder}” is one project's own folder. Choose the folder that holds your projects, or a new empty folder.`,
  );
  await expect(keepInFolder(page)).toBeVisible();
});

test("a projects folder that has gone says so, and can be chosen again", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  await markedProject(page);
  await chooseFolder(page);
  // Moved away in Finder, say: the remembered folder is no longer where it was.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("Picked", { recursive: true });
  });

  await page.reload();
  const missing = card(page, "Your projects folder can't be found");
  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
  await expect(missing).toContainText("“Picked” may have been moved, renamed or deleted.");
  await missing.getByRole("button", { name: "Choose a folder for projects" }).click();
  // The folder chosen again is empty, so home is the empty first screen.
  await expect(missing).toHaveCount(0);
  await expect(page.getByLabel("Choose files")).toBeEnabled();
});

test("a project open in another tab stays in the browser, and moves into the folder on a later visit", async ({ page, context }) => {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  await markedProject(page);
  const other = await context.newPage();
  await other.goto("/");
  await openProject(other, firstProject);
  await expect(projectName(other)).toContainText(firstProject);

  await chooseFolder(page);
  await expect(notifications(page).getByRole("alert")).toHaveText(
    `“${firstProject}” is open in another tab, so it stays inside Chrome for now. Close it there, then reload this page to move it.`,
  );
  await other.close();
  await page.reload();
  await openProject(page, firstProject);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  expect(await storedNames(page)).toEqual([]);
});

test("Import a project copies in a project folder, which opens with the same marks; one already here comes in as a copy", async ({ page }) => {
  await openApp(page);
  await markedProject(page);
  // A copy of the project's folder, as if brought from another computer.
  await page.evaluate(async (path) => {
    const root = await navigator.storage.getDirectory();
    let project = root;
    for (const name of path.split("/")) project = await project.getDirectoryHandle(name);
    const copy = async (from: FileSystemDirectoryHandle, into: FileSystemDirectoryHandle) => {
      for await (const [name, entry] of from.entries()) {
        if (entry instanceof FileSystemFileHandle) {
          const writable = await (await into.getFileHandle(name, { create: true })).createWritable();
          await writable.write(await entry.getFile());
          await writable.close();
        } else if (entry instanceof FileSystemDirectoryHandle) await copy(entry, await into.getDirectoryHandle(name, { create: true }));
      }
    };
    await copy(project, await (await root.getDirectoryHandle("Brought", { create: true })).getDirectoryHandle("From laptop", { create: true }));
  }, inAccount(await projectFolder(page, firstProject)));
  await standInForFolderPicker(page, "Brought/From laptop");

  await page.getByRole("button", { name: "Import a project" }).click();
  // A copy, with an id of its own, which its folder is named by, whatever the picked folder was called.
  await expect(page.getByRole("button", { name: `${firstProject} (2)`, exact: true })).toBeVisible();
  const copy = await projectFile(page, `${firstProject} (2)`);
  expect(await projectFolder(page, `${firstProject} (2)`)).toBe(typeof copy === "object" && copy !== null ? Reflect.get(copy, "id") : undefined);
  await openProject(page, `${firstProject} (2)`);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  await goHome(page);

  // A folder of projects, and a folder of none, are refused, each with the reason.
  await standInForFolderPicker(page, "Brought");
  await page.getByRole("button", { name: "Import a project" }).click();
  await expect(notifications(page).getByRole("alert")).toContainText("That folder holds projects rather than being one.");
  await standInForFolderPicker(page, "Empty");
  await page.getByRole("button", { name: "Import a project" }).click();
  await expect(notifications(page).getByRole("alert")).toContainText("That folder holds no LocalGuard AI project. Choose the folder that holds a project's documents and its .localguard folder.");
});

/** The names of the projects on the projects page. */
const projectNames = (page: Page) => page.getByRole("button", { name: /^Actions for / }).evaluateAll((buttons) => buttons.map((button) => (button.getAttribute("aria-label") ?? "").slice("Actions for ".length)).sort());

/** Leaves the picked folder "Picked" holding a project for each of `names`, and the browser with none and no folder remembered. */
async function folderHolding(page: Page, ...names: readonly string[]): Promise<void> {
  await standInForFolderPicker(page, "Picked");
  await openApp(page);
  for (const [at, name] of names.entries()) {
    if (at === 0) await markedProject(page);
    else {
      await page.getByLabel("New project").setInputFiles(oneWordPdf);
      await saved(page);
      await goHome(page);
    }
    if (name !== unnamed(at + 1)) await rename(page, unnamed(at + 1), name);
  }
  await chooseFolder(page);
  await clearSiteData(page);
}

async function rename(page: Page, from: string, to: string): Promise<void> {
  await page.getByRole("button", { name: `Actions for ${from}` }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Project name" }).fill(to);
  await page.getByRole("textbox", { name: "Project name" }).press("Enter");
  await expect(page.getByRole("button", { name: to, exact: true })).toBeVisible();
}

test("a project that moves into a folder where another has its name, whatever the case, gets a number, and one the app named the next free “Unnamed (n)”", async ({ page }) => {
  await folderHolding(page, unnamed(1), "client a");
  await markedProject(page);
  await page.getByLabel("New project").setInputFiles(oneWordPdf);
  await saved(page);
  await goHome(page);
  await page.getByLabel("New project").setInputFiles(oneWordPdf);
  await saved(page);
  await goHome(page);
  // Unnamed (1), Unnamed (2) and Client A move; only the first and the last clash.
  await rename(page, unnamed(3), "Client A");

  await chooseFolder(page);

  await expect(page.getByRole("button", { name: "Client A (2)", exact: true })).toBeVisible();
  expect(await projectNames(page)).toEqual(["Client A (2)", unnamed(1), unnamed(2), unnamed(3), "client a"]);
  await openProject(page, unnamed(3));
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  expect(await storedNames(page)).toEqual([]);
});

for (const older of ["today's build's format", "another reader's format"] as const)
  test(`a project in ${older} that gets a number as it moves keeps its open findings`, async ({ page }) => {
    await folderHolding(page, unnamed(1));
    await fakeDetection(page, preparedHits, [["1234-5678", "us-bank-account", checked]]);
    await openApp(page);
    await openPdf(page, letterB);
    await chooseProfile(page, []);
    await runButton(page).click();
    await expect(findingRows(page)).toHaveCount(1);
    await saved(page);
    if (older === "today's build's format") await asTodaysBuild(page);
    // Left without a save, and opened at the projects page, so that no opening takes it over first.
    await page.goto("/favicon.svg");
    if (older === "another reader's format") await storeUnderOlderReader(page, firstProject);
    await page.goto("/");

    await chooseFolder(page);

    await openProject(page, unnamed(2));
    if (older === "today's build's format") await expect(findingRows(page)).toHaveCount(1);
    // Another reader's findings are settled: the ticked one is a mark.
    else await expect(marks(page)).toHaveText([/1234-5678/]);
  });

test("a project another tab marks while the move is under way, and that gets a number, keeps the new mark", async ({ page, context }) => {
  await folderHolding(page, unnamed(1), unnamed(2));
  // Two projects that will clash: the move starts on one and is held there, while another tab marks the other.
  await openPdf(page, oneWordPdf);
  await saved(page);
  await goHome(page);
  await page.getByLabel("New project").setInputFiles(oneWordPdf);
  await saved(page);
  await goHome(page);
  const [firstMoved = "", other = ""] = (await storedNames(page)).filter((name) => name !== ".localguard");
  const names = new Map(await Promise.all([1, 2].map(async (n) => [await projectFolder(page, unnamed(n)), unnamed(n)] as const)));
  // Open before the folder is chosen, so that it knows nothing of the folder.
  const tab = await context.newPage();
  await tab.goto("/");
  await expect(tab.getByRole("button", { name: unnamed(1), exact: true })).toBeVisible();
  const release = await holdWrites(page, "one-word.pdf");
  await keepInFolder(page).getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(page.getByText(/^Moving your projects/)).toBeVisible();
  // The project whose lock the move does not hold is the one still to come.
  const held = await page.evaluate(async () => ((await navigator.locks.query()).held ?? []).flatMap(({ name }) => (name?.startsWith("redactorator-project:") ? [name.slice("redactorator-project:".length)] : [])));
  const waiting = [firstMoved, other].find((folder) => !held.includes(folder)) ?? "";
  await openProject(tab, names.get(waiting) ?? "");
  await markText(tab, 1, janeRoe, "Person");
  await saved(tab);
  await tab.close();

  await release();

  await expect(page.getByText(/^Moving your projects/)).toHaveCount(0);
  await expect.poll(() => projectNames(page)).toEqual([unnamed(1), unnamed(2), unnamed(3), unnamed(4)]);
  const moved = await Promise.all([3, 4].map((n) => projectFile(page, unnamed(n), inPicked())));
  const count = (project: unknown) => Reflect.get(Object(Reflect.get(Object(project), "documents")[0]), "marks").length;
  expect(moved.map(count).sort()).toEqual([0, 1]);
});
