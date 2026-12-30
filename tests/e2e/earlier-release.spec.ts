// Going back to an earlier release and forth again (docs/designs/phased-workbench.md, section 10):
// format 4 is one file, `project-4.json`, written only once a project is taken over, before the
// first write of any kind; `project.json` is never written again, so an earlier release still
// opens the project as it last saved it; and a project an earlier release changed on its own says
// so once. The earlier release's own notice is its code, tried by hand with its build.
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  aJaneRoe,
  approve,
  approveAndDownload,
  asTodaysBuild,
  currentStep,
  documentId,
  encryptedPdf,
  firstProject,
  inAccount,
  inExplorer,
  letterA,
  letterB,
  lockedLetterPdf,
  lockedPassword,
  lockedRows,
  markText,
  marks,
  newVersion,
  notifications,
  openApp,
  openPdf,
  projectFolder,
  saved,
  setMode,
  show,
  standInForFolderPicker,
  storedFiles,
  storedJson,
  storedNamesIn,
  storedText,
  typePassword,
  writeStored,
  READER,
  RECORD,
  openSettings,
  review,
} from "./app";
import { checked, chooseProfile, findingRows, preparedHits, runButton, throughSurface } from "./auto";
import { fakeDetection } from "./fakes";
import { clickPlace, linkOf, merge, rowOf, runOn, statement, statementHits } from "./shapes";

const earlierNotice = "This project was changed in an earlier version. Those changes aren't shown here.";

// The fields the build released before slice 6 (f60a079) reads and writes. It drops any other, so what this build adds must be one.
const releasedProjectFields = new Set(["format", "version", "reader", "id", "name", "created", "archived", "documents", "hidden", "profile", "held", "takenFrom"]);
const releasedDocumentFields = new Set(["id", "file", "sha256", "pages", "marks", "visible", "shown", "removedSeen", "rejected", "ocr", "format", "draft", "versions", "lastVersion"]);
const releasedMarkFields = new Set(["id", "type", "linkId", "target", "isNew", "source", "reach", "merged"]);
const releasedSettingsFields = new Set(["format", "version", "appearance", "customTypes", "auto", "kinds", "ocr"]);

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

test("ticking findings, and approving with them open, writes only format 4's files", async ({ page }) => {
  const written = await todaysProject(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await findingRows(page).first().getByRole("checkbox").first().click();
  await saved(page);
  expect(await storedText(page, await oldPath(page))).toBe(written);
  await approve(page, undefined);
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

test("merges, moved edges and removed values are fields of their own, which the released build drops; every place hidden is a mark it reads, and every one left readable a place it reads as unticked", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await approve(page, /9 values hidden/);
  await newVersion(page);
  await clickPlace(page, statement, "Shams", 1, true);
  await clickPlace(page, statement, "Hasan Rizvi", 1);
  await merge(page, "Concatenate merge");
  await clickPlace(page, statement, "Leela", 0, true);
  await clickPlace(page, statement, "Fernandes");
  await merge(page);
  await rowOf(page, "MEERA K").getByRole("link").click();
  await page.getByRole("slider", { name: /^End of the mark, place 1/ }).focus();
  for (const _ of ".S.") await page.keyboard.press("ArrowRight");
  await expect(rowOf(page, "MEERA K. S.")).toContainText("2 places");
  await rowOf(page, "Dev Malhotra").getByRole("link").click();
  await page.getByRole("button", { name: "Remove Dev Malhotra", exact: true }).first().click(throughSurface);
  await expect(rowOf(page, "Dev Malhotra")).toHaveCount(0);
  await linkOf(page, "Priya Natarajan").click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, "Mehta Rao").click();
  await merge(page, "One value merge");
  await setMode(page, "Pseudonymise");
  await approveAndDownload(page);
  await saved(page);

  const record = Object(await storedJson(page, await recordPath(page)));
  const { model: _model, ...project } = record;
  expect(Object.keys(project).filter((name) => !releasedProjectFields.has(name))).toEqual([]);
  const [document] = project.documents;
  // Dropped, a one value merge leaves the rows it joined, each still hidden.
  expect(Object.keys(document).filter((name) => !releasedDocumentFields.has(name))).toEqual(["oneValues"]);
  const asRead = ({ edged: _edged, merge: _merge, plain: _plain, removed: _removed, ...mark }: Record<string, unknown>) => mark;
  const marksThen = document.marks.map(asRead);
  expect(document.visible.filter(({ removed }: Record<string, unknown>) => removed !== undefined).map(({ target }: { target: { text: string } }) => target.text)).toContain("Dev Malhotra");
  expect([...new Set(document.visible.map(asRead).flatMap(Object.keys))].filter((name) => !releasedMarkFields.has(String(name)))).toEqual([]);
  expect(document.marks.filter(({ merge }: Record<string, unknown>) => merge !== undefined)).toHaveLength(2);
  expect([...new Set(marksThen.flatMap(Object.keys))].filter((name) => !releasedMarkFields.has(String(name)))).toEqual([]);
  // The parts of a merge are marks of their own.
  expect(marksThen.filter(({ target }: { target: { text: string } }) => ["Shams", "Hasan Rizvi"].includes(target.text))).toHaveLength(7);
  // The table of stand-ins has the form it had.
  expect(await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`)).toMatchObject({ version: 1, given: expect.arrayContaining([expect.objectContaining({ text: "Shams Hasan Rizvi" })]) });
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

test("the choices and a skipped Auto that this build stores are fields of their own, which the released build drops, and every field it reads is as it knows it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  const settings = await openSettings(page, "Auto");
  await settings.getByRole("checkbox", { name: "Canada" }).check();
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await chooseProfile(page, ["United Kingdom"]);
  await review(page, "letter-b.pdf");
  await saved(page);

  const record = Object(await storedJson(page, await recordPath(page)));
  const settingsFile = Object(await storedJson(page, ".localguard/settings.json"));
  const { model, ...project } = record;
  expect(model).toMatchObject({ auto: "patterns", kinds: { person: true } });
  // The project's patterns are where the released build reads them.
  expect(project.profile).toEqual({ countries: ["uk"], industries: [] });
  expect(Object.keys(project).filter((name) => !releasedProjectFields.has(name))).toEqual([]);
  const skipped = project.documents.find(({ file }: { file: string }) => file === "letter-b.pdf").draft;
  expect(skipped).toEqual({ start: { marks: [], visible: [], shown: [] }, runs: [], skipped: true });
  const { profile, ...rest } = settingsFile;
  expect(profile.countries).toContain("ca");
  expect(Object.keys(rest).filter((name) => !releasedSettingsFields.has(name))).toEqual([]);
});

test("files that need a password, and the unlocked copy of one that was opened, stay as they are while an earlier build, which does not know them, saves the project, and are listed again here", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, encryptedPdf, lockedLetterPdf);
  await typePassword(page, lockedPassword);
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  await saved(page);
  const records = `${await projectFolder(page, firstProject)}/.localguard/`;
  const isOurs = (path: string) => path.startsWith(`${records}locked/`) || path.startsWith(`${records}unlocked/`);
  const lockedFiles = async () => [...(await storedFiles(page))].filter(([path]) => isOurs(path)).toSorted(([a], [b]) => a.localeCompare(b));
  // A waiting file's two, and the unlocked copy of the document.
  await expect.poll(async () => (await lockedFiles()).length).toBe(3);
  const before = await lockedFiles();

  // It keeps the fields it knows, and these files are in none.
  const record = Object(await storedJson(page, await recordPath(page)));
  const known = Object.fromEntries(Object.entries(record).filter(([name]) => releasedProjectFields.has(name)));
  expect(JSON.stringify(record)).not.toContain("encrypted.pdf");
  await writeStored(page, await recordPath(page), JSON.stringify({ ...known, name: "Renamed there" }));
  await page.reload();

  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  await expect(page.getByRole("button", { name: "Rename Renamed there" })).toBeVisible();
  expect(await lockedFiles()).toEqual(before);
});
