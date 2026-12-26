// Going back to an earlier release and forth again (docs/designs/phased-workbench.md, section 10):
// format 4 is one file, `project-4.json`, written only once a project is taken over, before the
// first write of any kind; `project.json` is never written again, so an earlier release still
// opens the project as it last saved it; and a project an earlier release changed on its own says
// so once. The earlier release's own notice is its code, tried by hand with its build.
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  aJaneRoe,
  asTodaysBuild,
  currentStep,
  documentId,
  firstProject,
  inAccount,
  inExplorer,
  letterA,
  letterB,
  markText,
  marks,
  notifications,
  openApp,
  openPdf,
  projectFolder,
  saved,
  show,
  standInForFolderPicker,
  storedJson,
  storedNamesIn,
  storedText,
  writeStored,
  READER,
  RECORD,
} from "./app";
import { checked, chooseProfile, findingRows, findingsPanel, preparedHits, runButton } from "./auto";
import { fakeDetection } from "./fakes";

const earlierNotice = "This project was changed in an earlier version. Those changes aren't shown here.";

/** Goes to the projects page. */
async function goHome(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
}

/** A project of both letters, "Jane Roe" marked in letter-a.pdf and letter-b.pdf's findings open, kept as today's build kept it. Returns the `project.json`. */
async function todaysProject(page: Page): Promise<string> {
  await fakeDetection(page, preparedHits, [["1234-5678", "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await show(page, "letter-b.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  return asTodaysBuild(page);
}

const recordPath = async (page: Page) => `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
const oldPath = async (page: Page) => `${await projectFolder(page, firstProject)}/.localguard/${READER}/project.json`;

test("a project taken there and back: findings open in both, and the earlier release's change is told once", async ({ page }) => {
  const written = await todaysProject(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(findingRows(page)).toHaveCount(1);
  await saved(page);
  // The earlier release still finds its file as it left it, findings and all.
  expect(await storedText(page, await oldPath(page))).toBe(written);
  const letterBId = await documentId(page, firstProject, "letter-b.pdf");
  expect(await storedNamesIn(page, inAccount(`${await projectFolder(page, firstProject)}/.localguard/${READER}/findings`))).toContain(`${letterBId}.hits.json`);

  // There, it renames the project on its own.
  await writeStored(page, await oldPath(page), written.replace(`"name":"${firstProject}"`, '"name":"Renamed there"'));
  await page.reload();
  await expect(notifications(page)).toContainText(earlierNotice);
  // Those changes aren't here, and the notice is said once.
  await expect(page.getByRole("button", { name: `Rename ${firstProject}` })).toBeVisible();
  await show(page, "letter-b.pdf");
  await expect(findingRows(page)).toHaveCount(1);
  await saved(page);
  await page.reload();
  await expect(currentStep(page)).toBeVisible();
  await expect(notifications(page)).not.toContainText(earlierNotice);
});

test("a rename from the home page takes the project over first, and leaves project.json as it was", async ({ page }) => {
  const written = await todaysProject(page);
  const old = await oldPath(page);
  await page.reload();
  // Opening took it over; go back to an untaken copy of it for the home page's rename.
  await saved(page);
  await writeStored(page, old, written);
  await page.evaluate(async (records) => {
    let at = await navigator.storage.getDirectory();
    for (const name of records.split("/")) at = await at.getDirectoryHandle(name);
    await at.removeEntry("project-4.json");
  }, inAccount(`${await projectFolder(page, firstProject)}/.localguard`));
  await goHome(page);
  await page.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Renamed here");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Renamed here", exact: true })).toBeVisible();
  expect(await storedText(page, old)).toBe(written);
  await page.getByRole("button", { name: "Renamed here", exact: true }).click();
  await show(page, "letter-b.pdf");
  // Its findings were copied as it was taken over.
  await expect(findingRows(page)).toHaveCount(1);
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("In review");
});

test("ticking or closing findings, with no other change, writes only format 4's files", async ({ page }) => {
  const written = await todaysProject(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await findingRows(page).first().getByRole("checkbox").first().click();
  await saved(page);
  await findingsPanel(page).getByRole("button", { name: "Close", exact: true }).click();
  const asking = page.getByRole("dialog");
  if (await asking.isVisible()) await asking.getByRole("button", { name: /^Close/ }).click();
  await saved(page);
  expect(await storedText(page, await oldPath(page))).toBe(written);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(findingRows(page)).toHaveCount(0);
});

test("a move before and after taking over copies everything", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  const written = await todaysProject(page);
  const folder = await projectFolder(page, firstProject);
  await goHome(page);
  // Before: the project moves as today's build left it.
  await page.getByRole("region", { name: "Keep your projects in a folder on this computer" }).getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
  await expect(page.getByText(/^Moving your projects/)).toHaveCount(0);
  const picked = `Picked/${inAccount(folder)}/.localguard`;
  expect(await storedNamesIn(page, picked)).not.toContain("project-4.json");
  // After: opening it there takes it over, and project.json stays as it was.
  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await expect(marks(page).or(findingRows(page)).first()).toBeVisible();
  await saved(page);
  expect(await storedNamesIn(page, picked)).toContain("project-4.json");
  expect(await page.evaluate(async (path) => {
    let at = await navigator.storage.getDirectory();
    const names = path.split("/");
    const name = names.pop() ?? "";
    for (const each of names) at = await at.getDirectoryHandle(each);
    return (await at.getFileHandle(name)).getFile().then((file) => file.text());
  }, `${picked}/${READER}/project.json`)).toBe(written);
});

test("a record a later slice writes keeps every field it filled when this build saves it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await saved(page);
  const path = await recordPath(page);
  const stored = Object(await storedJson(page, path));
  const [a] = stored.documents;
  const mark = { ...a.marks[0], reach: "here", merged: true };
  const later = {
    ...stored,
    documents: [{ ...a, marks: [mark], visible: [{ ...mark, id: 9, source: "pattern" }], draft: { ...a.draft, runs: [{ stage: "model", ended: "stopped", notSearched: [0] }] } }, stored.documents[1]],
    held: [{ sha256: "11", id: "gone", lastVersion: 3 }],
    takenFrom: { path: ".localguard/pdf-5/project.json", sha256: "ff" },
  };
  await writeStored(page, path, JSON.stringify(later));
  await page.reload();
  await expect(currentStep(page)).toBeVisible();
  // A change to another document saves the record again.
  await show(page, "letter-b.pdf");
  await markText(page, 1, [72, 79.1, 126.7, 95.6], "Company");
  await saved(page);
  const after = Object(await storedJson(page, path));
  expect(after.documents[0]).toEqual(later.documents[0]);
  expect(after.held).toEqual(later.held);
  expect(after.takenFrom).toEqual(later.takenFrom);
});
