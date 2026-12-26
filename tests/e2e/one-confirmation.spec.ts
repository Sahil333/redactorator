// "One confirmation" (docs/designs/phased-workbench.md, slice 5): Approve takes what Auto found
// with it, the preview hides what is ticked, and a second run keeps what the first one found. Every
// approved file is judged by the outside checker: the ticked places are gone, and every other
// letter is where it was.
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  approvalDialog,
  approvalLands,
  approve,
  approveAndDownload,
  approveButton,
  asks,
  currentStep,
  documentId,
  downloadFromVersions,
  downloadVersionFile,
  eyeButton,
  firstProject,
  fixturePath,
  marks,
  markText,
  messageWith,
  newVersion,
  notifications,
  openPdf,
  openApp,
  openSettings,
  openStandIns,
  phaseBand,
  projectFolder,
  proposalGate,
  RECORD,
  removeMark,
  saved,
  setMode,
  show,
  showCleaned,
  showOriginal,
  standInRows,
  storedJson,
  storedText,
  toScreen,
  writeStored,
  type PointBox,
} from "./app";
import { chooseProfile, nothingNewText, field, findingRows, findingsFile, findingsPanel, openWithModel, runAuto, runButton, section, stopButton } from "./auto";
import { failWritesTo, fakeDetection, type DetectionWorkerScope, type FakeModelHit, type FakeModelPlan } from "./fakes";
import { judge, regionOf, type Region } from "./oracle";
import { wordPlaces } from "./places";

const lease = fixturePath("fixtures/will-lease.pdf");
const note = fixturePath("fixtures/will-note.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

const person = (text: string): FakeModelHit => ({ text, identifier: "person", label: "person", strong: true });
/** What the fake model finds in will-lease.pdf: "Will" at two places, "Flat 2", "Dana Whitlock" and "Hasan Rizvi". */
const leaseHits = { 0: [person("Will"), person("Flat 2")], 2: [person("Will"), person("Dana Whitlock"), person("Hasan Rizvi")] };

const finding = (page: Page, text: string): Locator => findingsPanel(page).locator(`[data-text="${text}"]`);
const rowBox = (page: Page, text: string): Locator => finding(page, text).getByRole("checkbox").first();
const moreBox = (page: Page, text: string): Locator => finding(page, text).getByRole("checkbox", { name: / more places? of / });
/** The row of the Marks panel that lists `value`. */
const row = (page: Page, value: string): Locator => marks(page).filter({ has: page.getByRole("link", { name: value, exact: true }) });
const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const tab = (page: Page, name: "Findings" | "Marks"): Locator => page.getByRole("tab", { name: new RegExp(`^${name} \\d+$`) });

const at = (input: string, ...texts: readonly string[]): Region[] => texts.flatMap((text) => wordPlaces(input, text).map(({ page, box }) => regionOf(box, page)));

/** Checks that `output`, made from `input`, lost the letters at `gone` and no others. */
async function lostOnly(input: string, output: string, gone: readonly Region[]): Promise<void> {
  await judge(input, output, [{ check: "glyphs-absent", regions: gone }, { check: "positions", words: [], exceptions: gone }, { check: "metadata" }]);
}

/** Opens `files` with a model that finds what `plan` says; the last of them is shown. */
async function openLease(page: Page, plan: Omit<FakeModelPlan, "specId"> = { hits: leaseHits }, files: readonly [string, ...string[]] = [lease]) {
  const model = await openWithModel(page, plan);
  await openPdf(page, ...files);
  await chooseProfile(page, []);
  return model;
}

/** The first project's stored record of its document `file`. */
async function storedDocument(page: Page, file: string): Promise<unknown> {
  await saved(page);
  const documents = field(await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`), "documents");
  return Array.isArray(documents) ? documents.find((document) => field(document, "file") === file) : undefined;
}

/** Marks the first place of `text` in `file`, the document in front, by hand. */
async function markWord(page: Page, file: string, text: string): Promise<void> {
  const [first] = wordPlaces(file, text);
  if (first === undefined) throw new Error(`No ${text}`);
  await markText(page, first.page, first.box, "Person");
}

test("CUJ 1: from a new file to a download, with one confirmation: Auto, a wrong value unticked, a missed name marked, Approve", async ({ page }) => {
  await openLease(page, { hits: { 0: [person("Will"), person("Flat 2")], 2: [person("Will"), person("Dana Whitlock")] } });
  await runAuto(page);
  await expect(page.getByRole("button", { name: /^(Accept|Close)$/ })).toHaveCount(0);
  await rowBox(page, "Flat 2").uncheck();
  await markWord(page, lease, "Hasan Rizvi");
  await expect(currentStep(page)).toContainText("3 values");
  await approveButton(page).click();
  await expect(approvalDialog(page)).toContainText("3 values hidden");
  await approvalLands(page, undefined);
  await expect(currentStep(page)).toContainText("Version 1");
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(row(page, "Flat 2")).toContainText("left visible");
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Will", "will", "Dana Whitlock", "Hasan Rizvi"));
});

test("CUJ 4: a second version unticks a value and hides what a new run finds; the dialog counts both, and version 1 still gives its file", async ({ page }) => {
  await openLease(page, { hits: { 2: [person("Hasan Rizvi")] } });
  await markWord(page, lease, "Dana Whitlock");
  await approve(page, /1 value hidden/);
  await newVersion(page);
  await row(page, "Dana Whitlock").getByRole("checkbox").first().uncheck();
  await runAuto(page);
  await expect(finding(page, "Hasan Rizvi")).toBeVisible();
  await approve(page, /1 newly hidden, 1 no longer hidden/);
  await expect(currentStep(page)).toContainText("Version 2");
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Hasan Rizvi"));
  await lostOnly(lease, await downloadFromVersions(page, 1), at(lease, "Dana Whitlock"));
});

test("CUJ 10: a second run with the model off, which does not find a name, keeps it listed and ticked, and an unticked value unticked", async ({ page }) => {
  await openLease(page);
  await runAuto(page);
  await rowBox(page, "Flat 2").uncheck();
  await moreBox(page, "Will").uncheck();
  await openSettings(page, "Auto").then((settings) => settings.getByRole("radio", { name: "Patterns only", exact: true }).check());
  await page.keyboard.press("Escape");
  await runAuto(page);
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(row(page, "Dana Whitlock").getByRole("checkbox").first()).toBeChecked();
  await expect(row(page, "Will")).toContainText("2 of 11 places");
  await expect(row(page, "Flat 2")).toContainText("left visible");
  await saved(page);
  await page.reload();
  await expect(row(page, "Dana Whitlock").getByRole("checkbox").first()).toBeChecked();
  await expect(findingsPanel(page)).toHaveCount(0);
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will", "Dana Whitlock", "Hasan Rizvi"));
});

/** How the second run of `twoRuns` goes: to its end, finding nothing of the first; or it answers no more from the page at that index, or fails there. */
type Second = { readonly silentAt?: number; readonly failsAt?: number };

/** A detection worker whose first run finds every card number, and whose second finds "Statement" on the first page alone, and goes as `second` says. */
function twoRuns(scope: DetectionWorkerScope, acted: () => void, second: Second) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    const isFirst = data.run === 1;
    acted();
    if (!isFirst && data.page === second.failsAt) throw new Error("The fake detection worker fails");
    if (!isFirst && data.page === second.silentAt) return;
    const found = isFirst ? [...data.chars.join("").matchAll(/\d{4} \d{4} \d{4} \d{4}/g)] : data.page === 0 ? [...data.chars.join("").matchAll(/Statement/g)] : [];
    const hits = found.map((match) => ({
      page: data.page,
      start: match.index,
      end: match.index + match[0].length,
      text: match[0],
      identifier: isFirst ? "payment-card" : "company",
      evidence: [{ kind: "checksum" as const, level: "checked" as const }],
      rule: "card",
      recognizer: "pattern",
    }));
    scope.postMessage({ type: "hits", run: data.run, page: data.page, hits, errors: 0 });
  });
}

const [firstCard, secondCard, thirdCard] = ["4666 6666 6666 6669", "4777 7777 7777 7778", "4888 8888 8888 8887"] as const;

const secondRuns: readonly { readonly what: string; readonly second: Second; readonly ends: (page: Page) => Promise<void>; readonly keeps: boolean }[] = [
  { what: "finds less", second: {}, ends: async () => undefined, keeps: true },
  { what: "is stopped half way", second: { silentAt: 5 }, ends: (page) => stopButton(page).click(), keeps: true },
  { what: "fails", second: { failsAt: 5 }, ends: async () => undefined, keeps: true },
  // The pattern stage's own hits are in memory until it ends, so a reload loses them, as before.
  { what: "is cut off by a reload", second: { silentAt: 5 }, ends: async (page) => void (await page.reload()), keeps: false },
];
for (const { what, second, ends, keeps } of secondRuns) {
  test(`CUJ 10: a second run that ${what} keeps what the first found, with its ticks and its edges, and never offers it again`, async ({ page }) => {
    await fakeDetection(page, twoRuns, second);
    await openApp(page);
    await openPdf(page, pagesPdf);
    await chooseProfile(page, []);
    await runAuto(page);
    await rowBox(page, secondCard).uncheck();
    // The first card loses its last group.
    await finding(page, firstCard).getByRole("link").click();
    await page.getByRole("slider", { name: /^End/ }).focus();
    for (let letter = 0; letter < " 6669".length - 1; letter++) await page.keyboard.press("ArrowLeft");
    await expect(finding(page, firstCard)).toContainText("Edges moved");

    await runButton(page).click();
    const page6 = currentStep(page).filter({ hasText: "Auto: page 6 of 12" });
    if (second.silentAt !== undefined) await expect(page6).toBeVisible();
    await ends(page);
    await expect(runButton(page)).toBeEnabled();
    if (keeps) await expect(findingRows(page)).toHaveCount(1);
    else await expect(findingsPanel(page)).toHaveCount(0);

    if (keeps) await tab(page, "Marks").click();
    await expect(marks(page)).toHaveCount(3);
    // Again as the project opens.
    await saved(page);
    await page.reload();
    if (keeps) await expect(finding(page, "Statement")).toBeVisible();
    await expect(findingRows(page)).toHaveCount(keeps ? 1 : 0);
    if (keeps) await rowBox(page, "Statement").uncheck();
    const [first] = wordPlaces(pagesPdf, firstCard.slice(0, -" 6669".length));
    if (first === undefined) throw new Error("No first card");
    await lostOnly(pagesPdf, await approveAndDownload(page), [regionOf(first.box, first.page), ...at(pagesPdf, thirdCard)]);
  });
}

test("a second run settles nothing and does not start when what the first found can't be saved, and says so; nothing is lost by a reload", async ({ page }) => {
  await openLease(page);
  await runAuto(page);
  await saved(page);
  await failWritesTo(page, /^project-4\.json$/);
  await runButton(page).click();
  const notice = messageWith(page, "Your latest changes could not be saved.");
  await expect(notice).toHaveCount(1);
  // Said again at the next press, once it was put away.
  await notice.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(notice).toHaveCount(0);
  await runButton(page).click();
  await expect(notice).toHaveCount(1);
  await expect(stopButton(page)).toHaveCount(0);
  await page.reload();
  await expect(findingRows(page)).toHaveCount(4);
  await runAuto(page);
  await expect(row(page, "Dana Whitlock")).toBeVisible();
});

/** What the findings panel shows, every box's tick among it. */
const panelNow = (page: Page) =>
  findingsPanel(page).evaluate((panel) => ({
    text: panel.textContent,
    ticks: [...panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map((box) => (box.indeterminate ? "some" : box.checked)),
  }));

test("Cancel in the approval's dialog changes nothing: ticks, a type, an edge, a merge and each step of undo are as they were", async ({ page }) => {
  await openLease(page, { hits: { 0: [person("Will"), person("Flat 2")], 2: [person("Will"), person("Dana Whitlock"), person("Whitlock"), person("Hasan Rizvi")] } });
  await runAuto(page);
  await moreBox(page, "Will").uncheck();
  await rowBox(page, "Flat 2").uncheck();
  await finding(page, "Dana Whitlock").getByRole("link").click();
  await page.getByRole("slider", { name: /^End/ }).focus();
  await page.keyboard.press("ArrowRight");
  await finding(page, "Whitlock").getByRole("link").click({ modifiers: ["ControlOrMeta"] });
  await finding(page, "Hasan Rizvi").getByRole("link").click({ modifiers: ["ControlOrMeta"] });
  await findingsPanel(page).getByRole("button", { name: "Merge", exact: true }).click();
  await saved(page);
  const state = await findingsFile(page, await documentId(page, firstProject, "will-lease.pdf"), "model.state");
  const [shown, stored, record, undo] = [await panelNow(page), await storedText(page, state), await storedDocument(page, "will-lease.pdf"), await undoButton(page).getAttribute("title")];

  await approveButton(page).click();
  await expect(approvalDialog(page)).toContainText("The file is ready.");
  await approvalDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(approvalDialog(page)).toHaveCount(0);
  expect(await panelNow(page)).toEqual(shown);
  expect(await storedDocument(page, "will-lease.pdf")).toEqual(record);
  expect(await storedText(page, state)).toBe(stored);
  expect(await undoButton(page).getAttribute("title")).toBe(undo);
  // Every step made before the dialog still goes back, one at a time, to all four as found.
  for (let step = 0; step < 4; step++) await undoButton(page).click();
  await expect(undoButton(page)).toBeDisabled();
  await expect(findingRows(page)).toHaveCount(5);
  for (const box of await findingRows(page).getByRole("checkbox").all()) await expect(box).toBeChecked();
});

test("a value hidden in another document: found here and ticked, it answers the gate and Approve is on; unticked, the gate asks and Approve waits", async ({ page }) => {
  await openLease(page, { hits: leaseHits }, [lease, note]);
  await show(page, "will-note.pdf");
  await markWord(page, note, "Will");
  await approve(page, asks());
  await show(page, "will-lease.pdf");
  await expect(proposalGate(page)).toContainText("11 places");
  await expect(approveButton(page)).toHaveAccessibleDescription("Check the hidden values first");

  await runAuto(page);
  await tab(page, "Marks").click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(approveButton(page)).toBeEnabled();
  // Each tick is answered at once.
  await tab(page, "Findings").click();
  await rowBox(page, "Will").uncheck();
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("Check the hidden values first");
  await expect(currentStep(page)).toContainText("1 to answer");
  await tab(page, "Marks").click();
  await expect(proposalGate(page)).toContainText("11 places");
  await undoButton(page).click();
  await expect(approveButton(page)).toBeEnabled();
  // One of its places ticked hides the value here, and the others are left visible by the user's untick.
  await tab(page, "Findings").click();
  await moreBox(page, "Will").uncheck();
  await expect(approveButton(page)).toBeEnabled();
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will", "Flat 2", "Dana Whitlock", "Hasan Rizvi"));
  await expect(proposalGate(page)).toHaveCount(0);
});

test("Hide at the gate hides a found value that was unticked, at every place", async ({ page }) => {
  await openLease(page, { hits: { 0: [person("Will")], 2: [person("Will")] } }, [lease, note]);
  await show(page, "will-note.pdf");
  await markWord(page, note, "Will");
  await approve(page, asks());
  await show(page, "will-lease.pdf");
  await runAuto(page);
  await rowBox(page, "Will").uncheck();
  await tab(page, "Marks").click();
  await proposalGate(page).getByRole("button", { name: /^Hide Will/ }).click();
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(row(page, "Will")).toContainText("11 places");
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will", "will"));
});

/** Whether `box`, on the page as drawn, is filled: four in five of its pixels are dark, which no letters are. */
async function isBlack(page: Page, pageNumber: number, [x0, y0, x1, y1]: PointBox): Promise<boolean> {
  await toScreen(page, pageNumber, (x0 + x1) / 2, (y0 + y1) / 2);
  return page.locator(`#page-${pageNumber} canvas`).first().evaluate(
    (canvas, [left, top, right, bottom]) => {
      if (!(canvas instanceof HTMLCanvasElement)) throw new Error("No canvas");
      const [across, down] = [canvas.width / 612, canvas.height / 792];
      const pixels = canvas.getContext("2d")?.getImageData(left * across, top * down, (right - left) * across, (bottom - top) * down).data ?? [];
      const reds = [...pixels].filter((_, index) => index % 4 === 0);
      return reds.filter((red) => red < 90).length > reds.length * 0.8;
    },
    [x0 + 1, y0 + 4, x1 - 1, y1 - 4] as const,
  );
}

test("the preview hides what is ticked, in both modes, and is made again after a tick: what the page shows is what Approve does", async ({ page }) => {
  await openLease(page);
  await runAuto(page);
  await rowBox(page, "Flat 2").uncheck();
  await moreBox(page, "Will").uncheck();
  const [flat] = wordPlaces(lease, "Flat 2");
  const [will] = wordPlaces(lease, "Will");
  const [word] = wordPlaces(lease, "will");
  if (flat === undefined || will === undefined || word === undefined) throw new Error("Not the lease");

  await showCleaned(page);
  await expect(messageWith(page, "Checked: no text is left under the 5 marks")).toBeVisible();
  await expect.poll(() => isBlack(page, 1, will.box)).toBe(true);
  expect(await isBlack(page, 1, flat.box)).toBe(false);
  expect(await isBlack(page, 1, word.box)).toBe(false);
  await expect(findingsPanel(page)).toContainText("Findings can be changed on the original pages.");

  await showOriginal(page);
  await rowBox(page, "Flat 2").check();
  await showCleaned(page);
  await expect(messageWith(page, "Checked: no text is left under the 6 marks")).toBeVisible();
  await expect.poll(() => isBlack(page, 1, flat.box)).toBe(true);

  await setMode(page, "Pseudonymise");
  await expect(messageWith(page, "Checked: 6 values are replaced by stand-ins")).toBeVisible();
  await expect(page.locator("#page-1").getByRole("button", { name: /^PERSON_\d$/ })).toHaveCount(2);
  await openStandIns(page);
  // Two "Will", "Flat 2", "Dana Whitlock", and "Hasan Rizvi" at two places.
  expect((await standInRows(page)).map(([, spelling, , where]) => [spelling, where]).toSorted()).toEqual([
    ["Dana Whitlock", "1 place in 1 document"],
    ["Flat 2", "1 place in 1 document"],
    ["Hasan Rizvi", "2 places in 1 document"],
    ["Will", "2 places in 1 document"],
  ]);
  await show(page, "will-lease.pdf");
  await approve(page, /4 values hidden/);
  const hidden = at(lease, "Will", "Flat 2", "Dana Whitlock", "Hasan Rizvi");
  await lostOnly(lease, await downloadVersionFile(page, "redacted"), hidden);
  await judge(lease, await downloadVersionFile(page, "pseudonymised"), [{ check: "glyphs-absent", regions: [] }, { check: "absent", values: ["Dana Whitlock", "Hasan Rizvi", "Flat 2"] }, { check: "present", text: "PERSON_1" }, { check: "metadata" }]);
});

test("the preview can be used while Auto runs, and is made again once as the stage ends, not for each page read", async ({ page }) => {
  const model = await openLease(page, { hits: { 0: [person("Will")], 1: [person("deposit")], 2: [person("Dana Whitlock")] }, pages: { 1: "hold" } });
  await runButton(page).click();
  await expect(finding(page, "Will")).toBeVisible();
  await page.evaluate(() => {
    const seen = new Set<string>();
    Reflect.set(globalThis, "madeFiles", () => [...seen].map((text) => /the (\d+) marks/.exec(text)?.[1]));
    new MutationObserver(() => {
      for (const each of document.querySelectorAll('[aria-label="Notifications"] > li')) if (each.textContent?.includes("Checked:")) seen.add(each.textContent);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await showCleaned(page);
  await expect(messageWith(page, "under the 11 marks")).toBeVisible();
  await expect(stopButton(page)).toBeVisible();
  await model.release();
  await expect(messageWith(page, "under the 13 marks")).toBeVisible();
  await expect(runButton(page)).toBeVisible();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  const made: unknown = await page.evaluate(() => Reflect.get(globalThis, "madeFiles")());
  expect(made).toEqual(["11", "13"]);
});

test("an approved document opens no findings a tab that closed too soon left behind, and deletes their files", async ({ page }) => {
  await openLease(page);
  await runAuto(page);
  await saved(page);
  const id = await documentId(page, firstProject, "will-lease.pdf");
  const files = await Promise.all(["model.hits", "model.state", "model.run"].map((file) => findingsFile(page, id, file)));
  const before = await Promise.all(files.map((file) => storedText(page, file)));
  await approve(page, undefined);
  await saved(page);
  for (const file of files) expect(await storedText(page, file)).toBeUndefined();
  for (const [index, file] of files.entries()) await writeStored(page, file, before[index] ?? "");
  await page.reload();
  await expect(currentStep(page)).toContainText("Version 1");
  await saved(page);
  await expect(findingsPanel(page)).toHaveCount(0);
  for (const file of files) await expect.poll(() => storedText(page, file)).toBeUndefined();
});

test("findings open from a build that did not save a first run's draft are kept, in review", async ({ page }) => {
  await openLease(page);
  await runAuto(page);
  await saved(page);
  const path = `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
  const project = await storedJson(page, path);
  const documents = field(project, "documents");
  if (!Array.isArray(documents)) throw new Error("No documents");
  for (const document of documents) Reflect.deleteProperty(Object(document), "draft");
  await writeStored(page, path, JSON.stringify(project));
  await page.reload();
  await expect(findingRows(page)).toHaveCount(4);
  await expect(currentStep(page)).toContainText("4 values");
  await expect(phaseBand(page).getByRole("listitem").first()).toContainText("Auto, done");
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will", "will", "Flat 2", "Dana Whitlock", "Hasan Rizvi"));
});

test("an empty Findings tab goes away once the run has ended, with a line that says why; a value whose mark goes comes back", async ({ page }) => {
  await openLease(page, { hits: { 2: [person("Dana Whitlock")] } });
  await markWord(page, lease, "Dana Whitlock");
  await runAuto(page);
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^Findings/ })).toHaveCount(0);
  await expect(messageWith(page, nothingNewText)).toHaveCount(1);
  await undoButton(page).click();
  await expect(finding(page, "Dana Whitlock")).toBeVisible();
});

test("Remove under Marks takes a value Auto found away for good: it is no finding again, also after a reload, until the next run; Undo brings the row back", async ({ page }) => {
  await openLease(page);
  await runAuto(page);
  await rowBox(page, "Dana Whitlock").uncheck();
  await runAuto(page);
  await expect(row(page, "Dana Whitlock")).toContainText("1 place, left visible");
  await expect(findingsPanel(page)).toHaveCount(0);

  await removeMark(row(page, "Dana Whitlock"), /^Remove /);
  await expect(row(page, "Dana Whitlock")).toHaveCount(0);
  await expect(findingsPanel(page)).toHaveCount(0);
  await undoButton(page).click();
  await expect(row(page, "Dana Whitlock")).toContainText("left visible");
  await page.getByRole("banner").getByRole("button", { name: "Redo", exact: true }).click();
  await expect(row(page, "Dana Whitlock")).toHaveCount(0);
  await saved(page);
  await page.reload();
  await expect(row(page, "Hasan Rizvi")).toBeVisible();
  await expect(findingsPanel(page)).toHaveCount(0);
  await runAuto(page);
  await expect(finding(page, "Dana Whitlock")).toBeVisible();
});

test("Keep visible lists the value nowhere: no row under Marks, no finding, also after a reload and another run; Undo asks again, and the approved file shows it", async ({ page }) => {
  await openLease(page, { hits: leaseHits }, [lease, note]);
  await show(page, "will-note.pdf");
  await markWord(page, note, "Will");
  await approve(page, asks());
  await show(page, "will-lease.pdf");
  await runAuto(page);
  // As the owner met it: the only value left in Findings is unticked and hidden in another document.
  await rowBox(page, "Will").uncheck();
  await runAuto(page);
  await expect(findingRows(page)).toHaveCount(1);
  await tab(page, "Marks").click();
  const isListedNowhere = async () => {
    await expect(proposalGate(page)).toHaveCount(0);
    await expect(findingsPanel(page)).toHaveCount(0);
    await expect(marks(page)).toHaveCount(3);
    await expect(row(page, "Will")).toHaveCount(0);
    await expect(approveButton(page)).toBeEnabled();
  };
  await proposalGate(page).getByRole("button", { name: "Keep Will visible" }).click();
  await isListedNowhere();
  await undoButton(page).click();
  await expect(finding(page, "Will")).toBeVisible();
  await tab(page, "Marks").click();
  await expect(proposalGate(page)).toContainText("11 places");
  await page.getByRole("banner").getByRole("button", { name: "Redo", exact: true }).click();
  await isListedNowhere();

  await saved(page);
  await page.reload();
  await show(page, "will-lease.pdf");
  await isListedNowhere();
  await runAuto(page);
  await expect(messageWith(page, nothingNewText)).toHaveCount(1);
  await isListedNowhere();
  await approve(page, /3 values hidden/);
  await expect(marks(page)).toHaveCount(3);
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Flat 2", "Dana Whitlock", "Hasan Rizvi"));
});

test("a value kept visible is hidden at every place once it is marked by hand", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease, note);
  await show(page, "will-note.pdf");
  await markWord(page, note, "Will");
  await approve(page, asks());
  await show(page, "will-lease.pdf");
  await proposalGate(page).getByRole("button", { name: "Keep Will visible" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await markWord(page, lease, "Will");
  await expect(row(page, "Will")).toContainText("11 places");
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will", "will"));
});

test("a value marked by hand that Auto found too is not hidden once its row is removed: its value is in the approved file", async ({ page }) => {
  await openLease(page);
  await markWord(page, lease, "Hasan Rizvi");
  await runAuto(page);
  await tab(page, "Marks").click();
  await removeMark(row(page, "Hasan Rizvi"), /^Remove /);
  await tab(page, "Findings").click();
  await expect(finding(page, "Hasan Rizvi")).toHaveCount(0);
  await expect(findingRows(page)).toHaveCount(3);
  await approve(page, /3 values hidden/);
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Will", "will", "Flat 2", "Dana Whitlock"));
});

test("the box above the list says none of what Auto found: every value stays listed, unticked, after approving, and nothing is hidden", async ({ page }) => {
  await openLease(page);
  await runAuto(page);
  await findingsPanel(page).getByRole("checkbox", { name: "All findings" }).uncheck();
  await expect(findingRows(page)).toHaveCount(4);
  await approve(page, /Nothing is hidden\./);
  await expect(marks(page)).toHaveCount(4);
  for (const each of await marks(page).all()) await expect(each).toContainText("left visible");
  await lostOnly(lease, await downloadVersionFile(page), []);
});

/** Moves the stored mark of `text` to where its letters are not, so this build can't place it. */
async function lose(page: Page, text: string): Promise<void> {
  const path = `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
  const project = await storedJson(page, path);
  const documents = field(project, "documents");
  for (const document of Array.isArray(documents) ? documents : []) {
    const list = field(document, "marks");
    for (const mark of Array.isArray(list) ? list : []) {
      const target = field(mark, "target");
      const pieces = field(target, "pieces");
      if (field(target, "text") !== text || !Array.isArray(pieces)) continue;
      for (const piece of pieces) Object.assign(piece, { start: 3, end: 3 + text.length, boxes: [{ x0: 400, y0: 500, x1: 460, y1: 516 }] });
    }
  }
  await writeStored(page, path, JSON.stringify(project));
  await page.reload();
}

test("a lost mark whose text a ticked finding marks again holds back neither the preview nor Approve; unticked, it does", async ({ page }) => {
  await openLease(page, { hits: { 2: [person("Dana Whitlock")] } });
  await markWord(page, lease, "Dana Whitlock");
  await saved(page);
  await lose(page, "Dana Whitlock");
  await expect(currentStep(page)).toContainText("1 lost place");
  await expect(approveButton(page)).toBeDisabled();

  await runAuto(page);
  await expect(currentStep(page)).toContainText("1 value");
  await expect(approveButton(page)).toBeEnabled();
  await rowBox(page, "Dana Whitlock").uncheck();
  await expect(approveButton(page)).toHaveAccessibleDescription("A place no longer matches the page.");
  await rowBox(page, "Dana Whitlock").check();
  await showCleaned(page);
  await expect(messageWith(page, "Checked: no text is left under the mark")).toBeVisible();
  await approve(page, /1 value hidden/);
  await expect(marks(page)).toHaveCount(1);
  await expect(marks(page)).not.toContainText("Mark again");
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Dana Whitlock"));
});

test("findings that no longer read in the document's text stop Approve with the notice, no value named; pressed again it goes on without them", async ({ page }) => {
  await openLease(page, { hits: { 2: [person("Dana Whitlock")] } });
  await markWord(page, lease, "Hasan Rizvi");
  await runAuto(page);
  await expect(finding(page, "Dana Whitlock")).toBeVisible();
  await saved(page);
  const id = await documentId(page, firstProject, "will-lease.pdf");
  const text = (await findingsFile(page, id, "model.hits")).replace(/findings-4\/.*$/, `text/${id}.json`);
  const stored: unknown = await storedJson(page, text);
  const pages = field(stored, "pages");
  const chars = field(Array.isArray(pages) ? pages[2] : undefined, "chars");
  if (!Array.isArray(chars)) throw new Error("No characters");
  const start = chars.join("").indexOf("Dana");
  chars.splice(start, 4, ..."Dena");
  await writeStored(page, text, JSON.stringify(stored));

  await approveButton(page).click();
  await expect(messageWith(page, "The findings of this document were dropped, because its text changed.")).toHaveCount(1);
  await expect(notifications(page)).not.toContainText("Whitlock");
  await expect(approvalDialog(page)).toHaveCount(0);
  await expect(findingsPanel(page)).toHaveCount(0);
  await approve(page, /1 value hidden/);
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Hasan Rizvi"));
});

for (const damaged of ["model.hits", "model.state"] as const) {
  test(`a stored review whose ${damaged === "model.hits" ? "hits" : "ticks"} can't be read is not opened, and the document says that its findings were dropped`, async ({ page }) => {
    await openLease(page);
    await runAuto(page);
    await rowBox(page, "Flat 2").uncheck();
    await saved(page);
    const file = await findingsFile(page, await documentId(page, firstProject, "will-lease.pdf"), damaged);
    await writeStored(page, file, (await storedText(page, file))?.slice(0, 40) ?? "");
    await page.reload();
    const notice = messageWith(page, "The findings of this document were dropped, because they can't be read.");
    await expect(notice).toHaveCount(1);
    await expect(findingsPanel(page)).toHaveCount(0);
    await notice.getByRole("button", { name: /^Dismiss/ }).click();
    await saved(page);
    await page.reload();
    await expect(currentStep(page)).toContainText("In review");
    await expect(notifications(page)).not.toContainText("dropped");
  });
}

test("Discard draft works with findings open, and ends them with their files", async ({ page }) => {
  await openLease(page);
  await approve(page, /Nothing is hidden\./);
  await newVersion(page);
  await runAuto(page);
  await expect(findingRows(page)).toHaveCount(4);
  await phaseBand(page).getByRole("button", { name: "Discard draft" }).click();
  await page.getByRole("dialog", { name: "Discard this draft?" }).getByRole("button", { name: "Discard draft" }).click();
  await expect(currentStep(page)).toContainText("Version 1");
  await saved(page);
  await page.reload();
  await expect(currentStep(page)).toContainText("Version 1");
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(0);
});

test("a run going on the document holds Approve back, with its reason", async ({ page }) => {
  const model = await openLease(page, { hits: leaseHits, pages: { 1: "hold" } });
  await runButton(page).click();
  await expect(section(page, "Model")).toContainText("reading page 2 of 3");
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("Auto is still running. Wait for it to finish, or press Stop.");
  await model.release();
  await expect(approveButton(page)).toBeEnabled();
});
