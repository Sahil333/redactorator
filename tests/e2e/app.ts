import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { errorText, warningText } from "../../app/errors";
import { checkRules, type CheckCode } from "../../engine/model/check";
import { imageFiles, imageFormatOf } from "../../engine/model/document";
import { isPageIndex } from "../../engine/model/geometry";
import type { Settings } from "../../engine/model/project";
import { sharedAccountId } from "./account";

export const twoPagePdf = new URL("../../fixtures/two-pages.pdf", import.meta.url).pathname;
export const noPagesPdf = new URL("../../fixtures/no-pages.pdf", import.meta.url).pathname;
export const oneWordPdf = new URL("../../fixtures/one-word.pdf", import.meta.url).pathname;
/** A path under the repository, such as a leak-vector entry's fixture, as a file path. */
export const fixturePath = (fixture: string) => new URL(`../../${fixture}`, import.meta.url).pathname;
/** The built app, as vite.config.ts writes it for the browser tests: into dist-coverage with COVERAGE=1. */
export const builtApp = fixturePath(process.env.COVERAGE === "1" ? "dist-coverage" : "dist");
export const builtAssets = `${builtApp}/assets`;
/** A built file's name or path without the hash the build adds to it. */
export const unhashed = (name: string) => name.replace(/-[\w-]{8}(\.\w+)$/, "$1");
export const imagePdf = new URL("../../fixtures/image.pdf", import.meta.url).pathname;
export const rotatedCroppedPdf = new URL("../../fixtures/rotated-cropped.pdf", import.meta.url).pathname;
export const encryptedPdf = new URL("../../fixtures/encrypted.pdf", import.meta.url).pathname;
export const lockedLetterPdf = new URL("../../fixtures/locked-letter.pdf", import.meta.url).pathname;
/** The password of `encrypted.pdf`; and of `locked-letter.pdf` and the other `locked-` files made with it (tests/oracle/make_fixtures.py). */
export const encryptedPassword = "sealed-user";
export const lockedPassword = "harbour ledger 42";
export const editLockedPdf = new URL("../../fixtures/edit-locked.pdf", import.meta.url).pathname;
export const crossPagePdf = new URL("../../fixtures/cross-page.pdf", import.meta.url).pathname;
export const tablePdf = new URL("../../fixtures/table.pdf", import.meta.url).pathname;
export const maskedImagePdf = new URL("../../fixtures/masked-image.pdf", import.meta.url).pathname;
export const longPdf = new URL("../../fixtures/long.pdf", import.meta.url).pathname;
export const tjStringsPdf = new URL("../../fixtures/tj-strings.pdf", import.meta.url).pathname;
export const letterA = new URL("../../fixtures/letter-a.pdf", import.meta.url).pathname;
export const letterB = new URL("../../fixtures/letter-b.pdf", import.meta.url).pathname;
export const logoA = new URL("../../fixtures/logo-a.pdf", import.meta.url).pathname;
export const logoB = new URL("../../fixtures/logo-b.pdf", import.meta.url).pathname;

/**
 * The reader tag this build stores a project's records under, `.localguard/<tag>/`, and the one
 * an older build used: a move of the tag changes the first line (docs/designs/ocr-and-images.md, T41).
 */
export const READER = "pdf-5";
export const OLDER_READER = `pdf-${Number(READER.slice("pdf-".length)) - 1}`;
/** The project's record, beside the reader tags' folders (docs/designs/phased-workbench.md, section 10). */
export const RECORD = "project-4.json";

/** A rectangle in the app's box convention: PDF points, origin top-left. See tests/oracle/README.md. */
export type PointBox = readonly [x0: number, y0: number, x1: number, y1: number];

// Words of one-word.pdf, from tests/oracle/README.md, in the app's box convention.
export const janeRoe: PointBox = [101.3, 99.1, 152.7, 115.6];
export const dear: PointBox = [72, 99.1, 98, 115.6];
// Words of letter-a.pdf and letter-b.pdf.
export const aJaneRoe: PointBox = [72, 79.1, 123.4, 95.6];
export const bStatement: PointBox = [72, 79.1, 126.7, 95.6];
// "Reference 4471" in logo-a.pdf, under no image.
export const reference: PointBox = [96, 328, 200, 346];
// A box over the left 90% of logo-a.pdf's logo (x 100–388, y 100–292), spilling past its other edges.
export const mostOfLogo: PointBox = [90, 90, 359.2, 302];

/** A document's value to mark: where it is, its type, and the stand-in and text it gets. */
export interface StandInValue {
  readonly box: PointBox;
  readonly type: string;
  readonly standIn: string;
  readonly text: string;
}

// pseudonym-line-end.pdf's five values, in page order, with the stand-ins they get when they are its only marks.
export const lineEndValues: readonly StandInValue[] = [
  { box: [72.0, 99.1, 167.3, 115.6], type: "Person", standIn: "PERSON_1", text: "Priya Raman-Ellis" },
  { box: [344.7, 99.1, 457.4, 115.6], type: "Person", standIn: "PERSON_2", text: "Theodore Blackwood" },
  { box: [143.4, 119.1, 261.4, 135.6], type: "Address", standIn: "ADDRESS_1", text: "4 Juniper Close, Hove" },
  { box: [159.4, 139.1, 300.3, 155.6], type: "Email", standIn: "EMAIL_1", text: "t.blackwood@example.net" },
  { box: [317.6, 139.1, 397.7, 155.6], type: "Phone", standIn: "PHONE_1", text: "01632 960 118" },
];

// pseudonym-spellings.pdf: "Jane Roe signed the lease on 3 May." / "J. Roe paid the deposit by card." /
// "Ms Roe asked Bob Lee for a receipt." / "Call 0161 496 0123 before noon."
export const spellingBoxes = {
  janeRoe: [72, 79.1, 123.4, 95.6],
  jRoe: [72, 99.1, 106.7, 115.6],
  msRoe: [72, 119.1, 113.3, 135.6],
  bobLee: [152, 119.1, 196.7, 135.6],
  phone: [96, 139.1, 176.1, 155.6],
} as const satisfies Record<string, PointBox>;

/** `text` as a regular expression that matches it as written. */
export const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The name of the `n`th project a test makes from the PDFs it chooses or drops. */
export const unnamed = (n: number) => `Unnamed (${n})`;

/** The project a test makes first: the one `openPdf` makes on the empty home screen. */
export const firstProject = unnamed(1);

export const explorer = (page: Page) => page.getByRole("navigation", { name: "Documents" });

/** The documents list's rows, each a button named by its file, leaving out each row's Remove, the locked files' controls and a visitor's Sign in. */
export const documentButtons = (page: Page) => explorer(page).getByRole("button", { name: /^(?!Remove |Sign in$|(Show|Hide|Enter) password)/ });

/** The documents list's rows of files that need a password, and of files that can't be used; neither are documents. */
export const lockedSection = (page: Page) => explorer(page).getByRole("region", { name: /^Needs? a password \(\d+\)$/ });
/** Each such file's name and folder, without the rest of its row. */
export const lockedRows = (page: Page) => lockedSection(page).getByRole("listitem").locator("> div:first-child");
export const unusableRows = (page: Page) => explorer(page).getByRole("region", { name: /^Can't be used \(\d+\)$/ }).getByRole("listitem");

/** The password field of the locked file whose row is open, and what a screen reader is told that the last password came to. */
export const passwordField = (page: Page) => explorer(page).getByRole("textbox", { name: /^Password for / });
export const passwordResult = (page: Page) => explorer(page).locator('p[aria-live="polite"]');

/** Types a password over what the open field holds and tries it, on every locked file when there are more than one. */
export async function typePassword(page: Page, password: string): Promise<void> {
  await expect(passwordField(page)).toBeVisible();
  const every = lockedSection(page).getByRole("checkbox", { name: /^Use for all \d+ files$/ });
  if (await every.isVisible()) await every.check();
  await passwordField(page).fill(password);
  await passwordField(page).press("Enter");
}

/** A document's entry in the explorer, with its review state. */
export const inExplorer = (page: Page, file: string) => explorer(page).getByRole("button", { name: new RegExp(`^${literally(file)}`) });

/** The panel that lists the open document's values. */
export const valuesPanel = (page: Page) => page.getByRole("complementary", { name: "Values" });

/** Every row of the list: one for each value. */
export const valueRows = (page: Page) => valuesPanel(page).locator("li[data-row]");

/** The rows of the list that have marks, or places left visible: those the project's record holds. */
export const marks = (page: Page) => valuesPanel(page).locator("li[data-marked]");

/** Expects the document in front to have `count` marks, places hidden by its record, as the documents list counts them. */
export async function expectMarks(page: Page, count: number): Promise<void> {
  const document = explorer(page).locator('button[aria-current="true"]');
  if (count === 0) await expect(document).not.toContainText(/\d+ marks?/);
  else await expect(document).toContainText(new RegExp(`· ${count} marks?(?!\\d)`));
}

/** The messages at the bottom-right of the pages. */
export const notifications = (page: Page) => page.getByRole("list", { name: "Notifications" });
/** The notification area's message that holds `text`. */
export const messageWith = (page: Page, text: string) => notifications(page).getByRole("listitem").filter({ hasText: text });
/** The words of the notification area's message that holds `text`, to compare whole. */
export const messageText = (page: Page, text: string) => messageWith(page, text).locator("div").first();

/** The notification area's message for the files not added for `reason`. */
export const notAdded = (page: Page, reason: string) =>
  notifications(page)
    .locator(":scope > li")
    .filter({ hasText: /\d+ files? not added/ })
    .filter({ hasText: reason });

/**
 * Checks that the notification area says `files` were not added for `reason`, and names them: in
 * the message for up to three, behind "Show files" for more. Returns the message.
 */
export async function expectNotAdded(page: Page, reason: string, files: readonly string[]): Promise<Locator> {
  const message = notAdded(page, reason);
  await expect(message).toContainText(`${files.length === 1 ? "1 file" : `${files.length} files`} not added${reason}`);
  if (files.length > 3) await message.getByText("Show files").click();
  else await expect(message.getByText("Show files")).toHaveCount(0);
  await expect(message.getByRole("listitem")).toHaveText(files);
  return message;
}

/**
 * Notes, in the tab's own storage, whether the projects page shows from now until the browser
 * leaves the page; read after the trip with `projectsPageShown`.
 */
export async function watchForProjectsPage(page: Page) {
  await page.evaluate(() => {
    // The projects page's heading, or the empty one's.
    const shown = () => [...document.querySelectorAll("h2")].some((heading) => /^(Projects|Hide personal data)/.test(heading.textContent ?? ""));
    new MutationObserver(() => {
      if (shown()) sessionStorage.setItem("projects-page-shown", "yes");
    }).observe(document.body, { childList: true, subtree: true });
  });
}

export const projectsPageShown = (page: Page) => page.evaluate(() => sessionStorage.getItem("projects-page-shown") !== null);

/** Opens the settings panel at `section`. */
export async function openSettings(page: Page, section: "Appearance" | "Auto" | "Reading"): Promise<Locator> {
  await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("tab", { name: section }).click();
  return settings;
}

/** The band under the top bar: the open document's phase, with its main button (docs/designs/phased-workbench.md, section 2). */
export const phaseBand = (page: Page) => page.getByRole("region", { name: "Phase" });

/** The band's current step, by its name and detail. */
export const currentStep = (page: Page) => phaseBand(page).locator('li[aria-current="step"]');

export const approveButton = (page: Page) => phaseBand(page).getByRole("button", { name: "Approve", exact: true });

export const skipButton = (page: Page) => phaseBand(page).getByRole("button", { name: "Skip", exact: true });

/** Opens each of `files`, leaves its Auto phase with Skip and leaves the last in front: only from review on does a document say what waits at its gate. */
export async function review(page: Page, ...files: readonly string[]): Promise<void> {
  for (const file of files) {
    await show(page, file);
    await pastAuto(page);
  }
}

/** Takes a document still in its Auto phase on to review, as a user does with Skip: at Auto there is no Approve, no switch and no preview. */
export async function pastAuto(page: Page): Promise<void> {
  await expect(phaseBand(page).getByRole("button").first()).toBeVisible();
  if (await skipButton(page).isVisible()) await skipButton(page).click();
}

/** The approval's dialog. */
export const approvalDialog = (page: Page) => page.getByRole("dialog", { name: /^Approve “.+” as version \d+\?$/ });

/**
 * Approves the open document: the dialog always opens, and its Approve works once the file is
 * made and checked. `headsUp`, when given, is what the dialog must say.
 */
export async function approve(page: Page, headsUp: RegExp | undefined): Promise<void> {
  await pastAuto(page);
  await approveButton(page).click();
  await approvalLands(page, headsUp);
}

/** Starts a draft of the next version of the approved document in front (docs/designs/phased-workbench.md, section 2). */
export async function newVersion(page: Page): Promise<void> {
  await page.getByRole("banner").getByRole("button", { name: "New version", exact: true }).click();
  await expect(currentStep(page)).toContainText("In review");
}

/** Waits for the approval under way to land, agreeing to its dialog once its file is ready, as `approve` does. */
export async function approvalLands(page: Page, headsUp: RegExp | undefined): Promise<void> {
  const dialog = approvalDialog(page);
  await expect(dialog).toBeVisible();
  if (headsUp !== undefined) await expect(dialog).toContainText(headsUp);
  const agree = dialog.getByRole("button", { name: "Approve" });
  await expect(agree).not.toHaveAttribute("aria-disabled", "true");
  await agree.click();
  await expect(dialog).toHaveCount(0);
  await expect(currentStep(page)).toContainText("Approved");
}

/**
 * The gate at the top of the list: the values hidden in other documents that the open one
 * shows (docs/designs/phased-workbench.md, section 9).
 */
export const proposalGate = (page: Page) => valuesPanel(page).getByRole("region", { name: "These values are hidden in other documents" });

/** Answers every proposal of the open document with Hide all, and waits for the gate to go. */
export async function hideAll(page: Page): Promise<void> {
  await proposalGate(page).getByRole("button", { name: /^Hide all/ }).click();
  await expect(proposalGate(page)).toHaveCount(0);
}

/** What the approval dialog says when one other document will be asked about the approved document's values. */
export const asks = () => /1 other document will need checking\./;

/** The click before an approved file's download, when values hidden in other documents are readable in it or it could not be checked. */
export const downloadWarning = (page: Page) => page.getByRole("dialog", { name: /hidden in other documents (is|are) readable here\.$|^Couldn't check against your other documents\.$/ });

/**
 * Flags every mark of document `file` in the first project as new, as an earlier build's approval
 * of another document left them, and reloads.
 */
export async function flagNew(page: Page, file: string): Promise<void> {
  await saved(page);
  const path = `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
  const project = await storedJson(page, path);
  const documents: unknown = Reflect.get(Object(project), "documents");
  if (!Array.isArray(documents)) throw new Error("No documents");
  for (const document of documents) {
    const marks: unknown = Reflect.get(Object(document), "marks");
    if (Reflect.get(Object(document), "file") === file && Array.isArray(marks)) for (const mark of marks) Reflect.set(Object(mark), "isNew", true);
  }
  await writeStored(page, path, JSON.stringify(project));
  await page.reload();
}

/** Opens `file` from the explorer in its tab. */
export async function show(page: Page, file: string): Promise<void> {
  await inExplorer(page, file).click();
  await expect(frontTab(page)).toHaveText(new RegExp(literally(file)));
}

/**
 * A complete settings file in which Auto runs `auto`, OCR is `ocr` and the model's kinds are
 * switched as `kinds` says, with every other setting at its default (docs/designs/model-stage.md,
 * Detailed Implementation Plan, P2; docs/designs/ocr-and-images.md, T7).
 */
const settingsWith = (auto: Settings["auto"], ocr: Settings["ocr"], kinds: Settings["kinds"]) =>
  JSON.stringify({ format: "redactorator-settings", version: 1, appearance: { colour: "#000000", label: false }, customTypes: [], auto, kinds, ocr });

/**
 * The path of `path` inside the subfolder of the browser's storage that holds the projects and
 * settings of `account`: the shared account unless a test names another.
 */
export const inAccount = (path: string, account = sharedAccountId()): string => (path === "" ? account : `${account}/${path}`);

/**
 * Writes the settings in which Auto runs `auto` into the folder at `records` in the browser's
 * private storage, from a static file of the app's own address so that no script of the app runs
 * first; a settings file already there is left as it is, so a test that opens the app again keeps
 * what it stored.
 */
async function storeAuto(page: Page, records: string, auto: Settings["auto"], ocr: Settings["ocr"], kinds: Settings["kinds"]): Promise<void> {
  await page.goto("/favicon.svg");
  await page.evaluate(async ({ path, settings }) => {
    let records = await navigator.storage.getDirectory();
    for (const name of path.split("/")) records = await records.getDirectoryHandle(name, { create: true });
    try {
      await records.getFileHandle("settings.json");
      return;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
    }
    const writable = await (await records.getFileHandle("settings.json", { create: true })).createWritable();
    await writable.write(settings);
    await writable.close();
  }, { path: records, settings: settingsWith(auto, ocr, kinds) });
}

/** Keeps in the browser that a visitor has answered the tour's offer, so the projects page shows with none, unless a visitor's answer is there. */
async function answerTourAsVisitor(page: Page): Promise<void> {
  await page.goto("/favicon.svg");
  await page.evaluate(() => localStorage.setItem("visitor-tour", localStorage.getItem("visitor-tour") ?? "answered"));
}

/**
 * Loads the app at `path` (such as "/?label") and waits until a PDF can be chosen on the home
 * screen. First it stores the setting that Auto runs the pattern stage alone, or with `auto` as
 * "model" both stages, that OCR is off, unless `ocr` is "on", and that the model's kinds are
 * switched as `kinds` says, each kind it leaves out at its default, in the settings of
 * `account`, the shared account unless a test names the one it signed in as, or "visitor" in a
 * browser where nobody has signed in; unless `auto` is
 * "untouched", for a test that checks what is in storage: then nothing is written, and OCR is on.
 * A visitor has answered the tour's offer, unless `offer` says that they have not.
 */
export async function openApp(
  page: Page,
  path = "/",
  {
    auto = "patterns",
    ocr = "off",
    kinds = {},
    account = sharedAccountId(),
    offer = false,
  }: { readonly auto?: "patterns" | "model" | "untouched"; readonly ocr?: Settings["ocr"]; readonly kinds?: Settings["kinds"]; readonly account?: string; readonly offer?: boolean } = {},
): Promise<void> {
  if (account === "visitor" && !offer) await answerTourAsVisitor(page);
  if (auto !== "untouched") await storeAuto(page, inAccount(".localguard", account), auto === "model" ? "patterns-and-model" : "patterns", ocr, kinds);
  await page.goto(path);
  await expect(page.getByLabel("Choose files")).toBeEnabled();
}

/** Chooses PDFs on the empty home screen, which makes them a new project. */
export async function openPdf(page: Page, ...paths: readonly string[]): Promise<void> {
  await page.getByLabel("Choose files").setInputFiles([...paths]);
}

/** Shows the page thumbnails, which the workbench hides at first. */
export async function showPageList(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Pages" })).toBeVisible();
}

/** Adds PDFs to the open project. */
export async function addDocuments(page: Page, ...paths: readonly string[]): Promise<void> {
  await page.getByLabel("Add documents").setInputFiles([...paths]);
}

/** Waits until every change to the open project is stored. */
export async function saved(page: Page): Promise<void> {
  await expect(page.getByRole("banner").getByText(/^(Saving…|Saved)$/)).toHaveText("Saved");
}

/** The names of the entries in the shared account's subfolder of the browser's private storage, where its projects live. */
export const storedNames = (page: Page): Promise<string[]> => storedNamesIn(page, inAccount(""));

/** Counts the dark pixels drawn on a canvas: a page or a thumbnail. */
export async function inkedPixels(canvas: Locator): Promise<number> {
  return canvas.evaluate((element) => {
    if (!(element instanceof HTMLCanvasElement)) throw new Error("not a canvas");
    const context = element.getContext("2d");
    if (context === null) throw new Error("the canvas has no 2d context");
    const { data } = context.getImageData(0, 0, element.width, element.height);
    const dark = (channel: number | undefined) => (channel ?? 255) < 128;
    let inked = 0;
    for (let i = 0; i < data.length; i += 4) if ((data[i + 3] ?? 0) > 128 && dark(data[i]) && dark(data[i + 1]) && dark(data[i + 2])) inked++;
    return inked;
  });
}

type Point = readonly [x: number, y: number];

/** CSS pixels per point that page `pageNumber` is shown at: pages zoom, and shrink to fit a narrow pane. */
async function pageScale(page: Page, pageNumber: number): Promise<number> {
  const frame = page.locator(`#page-${pageNumber}`);
  await expect(frame.getByRole("img")).toBeVisible();
  return frame.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error("The page frame is not an element");
    return element.getBoundingClientRect().width / Number(element.dataset.pointsWide);
  });
}

/** Scrolls the pages so the middle of `points` (on one page, in points) is mid-view, and returns them on screen. */
async function onScreen(page: Page, pageNumber: number, points: readonly Point[]): Promise<[number, number][]> {
  const frame = page.locator(`#page-${pageNumber}`);
  const k = await pageScale(page, pageNumber);
  const mean = (axis: 0 | 1) => (points.reduce((sum, point) => sum + point[axis], 0) / points.length) * k;
  await frame.evaluate((element, { x, y }) => {
    const pane = element.closest("main");
    if (pane === null) throw new Error("The page is not in the pages pane");
    const view = pane.getBoundingClientRect();
    const at = element.getBoundingClientRect();
    pane.scrollBy(at.left + x - (view.left + view.width / 2), at.top + y - (view.top + view.height / 2));
  }, { x: mean(0), y: mean(1) });
  const bounds = await frame.boundingBox();
  if (bounds === null) throw new Error(`Page ${pageNumber} is not on screen`);
  return points.map(([x, y]) => [bounds.x + x * k, bounds.y + y * k]);
}

export async function toScreen(page: Page, pageNumber: number, x: number, y: number): Promise<[number, number]> {
  const [point] = await onScreen(page, pageNumber, [[x, y]]);
  if (point === undefined) throw new Error("No point");
  return point;
}

async function drag(page: Page, pageNumber: number, from: Point, to: Point): Promise<void> {
  const [start, end] = await onScreen(page, pageNumber, [from, to]);
  if (start === undefined || end === undefined) throw new Error("No points");
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(...end, { steps: 5 });
  await page.mouse.up();
}

/** A place on one page, in points: page number, x, y. */
export type PagePoint = readonly [pageNumber: number, x: number, y: number];

/**
 * Drags from one page to a later one as a user would: holding the pointer near the bottom of
 * the pages pane until the target scrolls into view, then moving onto it and letting go.
 */
export async function dragAcrossPages(page: Page, [fromPage, fx, fy]: PagePoint, [toPage, tx, ty]: PagePoint) {
  const [start] = await onScreen(page, fromPage, [[fx, fy]]);
  const pane = await page.locator("main").boundingBox();
  if (start === undefined || pane === null) throw new Error("The pages are not on screen");
  const target = page.locator(`#page-${toPage}`);
  const k = await pageScale(page, fromPage);
  const targetY = async () => ((await target.boundingBox())?.y ?? Infinity) + ty * k;
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height - 10, { steps: 5 });
  await expect.poll(targetY).toBeLessThan(pane.y + pane.height - 100);
  // Out of the scrolling edge, then wait for the pane to stop, so the target stays put.
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2, { steps: 2 });
  let last = Infinity;
  await expect.poll(async () => {
    const now = await targetY();
    const still = now === last;
    last = now;
    return still;
  }).toBe(true);
  const bounds = await target.boundingBox();
  if (bounds === null) throw new Error(`Page ${toPage} is not on screen`);
  await page.mouse.move(bounds.x + tx * k, bounds.y + ty * k, { steps: 5 });
  await page.mouse.up();
}

/** Drags across the text inside `box` with the Select text tool, along its longer side. */
export async function selectText(page: Page, pageNumber: number, [x0, y0, x1, y1]: PointBox): Promise<void> {
  const [midX, midY] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const along = x1 - x0 >= y1 - y0;
  await dragText(page, pageNumber, along ? [x0 + 1, midY, x1 - 1, midY] : [midX, y0 + 1, midX, y1 - 1]);
}

/** Drags with the Select text tool from (x0, y0) to (x1, y1), in points. */
export async function dragText(page: Page, pageNumber: number, [x0, y0, x1, y1]: PointBox): Promise<void> {
  await page.getByRole("button", { name: "Select text" }).click();
  // A page is drawn once it nears the screen, so go to it as a user would.
  await page.locator(`#page-${pageNumber}`).scrollIntoViewIfNeeded();
  await expect(page.getByRole("img", { name: `Page ${pageNumber}` })).toBeVisible();
  // A drag selects nothing until the page's text has reached the page, so drag until the picker opens.
  await expect(async () => {
    await drag(page, pageNumber, [x0, y0], [x1, y1]);
    await expect(page.getByRole("combobox", { name: "Type for this mark" })).toBeVisible({ timeout: 500 });
  }).toPass();
}

/** Selects the text inside `box`, then picks `type`. */
export async function markText(page: Page, pageNumber: number, box: PointBox, type: string): Promise<void> {
  await selectText(page, pageNumber, box);
  await pickType(page, type);
}

/** Presses the item named `name` of a row's ⋯ menu, such as "Remove Dear on page 1". */
async function inRowMenu(within: Page | Locator, name: string | RegExp): Promise<void> {
  const item = within.getByRole("menuitem", { name, includeHidden: true }).first();
  const menu = await item.locator("xpath=..").getAttribute("id");
  await within.locator(`button[popovertarget="${menu}"]`).click();
  await item.click();
}

/** Takes a row away with Remove in its ⋯ menu; `name` is the item's name, "Remove Dear on page 1". */
export const removeMark = inRowMenu;

/** Opens the type picker of a row from its ⋯ menu; `name` is the item's name, "Change type of Dear on page 1". */
export const changeType = inRowMenu;

/** Draws `box` with the Draw box tool, then picks `type`. */
export async function drawBox(page: Page, pageNumber: number, box: PointBox, type: string): Promise<void> {
  await drawOnly(page, pageNumber, box);
  await pickType(page, type);
}

/** Draws `box` with the Draw box tool, leaving the type picker open. */
export async function drawOnly(page: Page, pageNumber: number, [x0, y0, x1, y1]: PointBox): Promise<void> {
  await page.getByRole("button", { name: "Draw box" }).click();
  await page.locator(`#page-${pageNumber}`).scrollIntoViewIfNeeded();
  await expect(page.getByRole("img", { name: `Page ${pageNumber}` })).toBeVisible();
  await drag(page, pageNumber, [x0, y0], [x1, y1]);
}

/** Presses Tab until `target` has focus, as a keyboard user would reach it. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  // WebKit on macOS, like Safari, tabs only to form fields unless Option is held.
  const tab = page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab";
  for (let presses = 0; presses < 40; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(tab);
  }
  throw new Error("Tab never reached the target");
}

/** Saves the download that `start` sets off to a temporary file, and returns its path. */
export async function saveDownload(page: Page, start: () => Promise<void>): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent("download"), start()]);
  const path = join(await mkdtemp(join(tmpdir(), "download-")), download.suggestedFilename());
  await download.saveAs(path);
  return path;
}

/** How the stand-in for Chrome's save dialog ends the next save. */
type SaveOutcome = "save" | "cancel" | "fail" | "no-gesture";

/**
 * Stands in for Chrome's save dialog, which a test can't drive. "save" keeps the file in the
 * page for `saveFile`; "cancel" ends as a user's cancel does; "fail" fails the write;
 * "no-gesture" refuses to open once, as Chrome does when the click that asked was too long ago,
 * and then saves. Like Chrome, it takes a moment to open and refuses a second dialog while one
 * is open. `window.dialogs` counts the dialogs asked for.
 */
export async function standInForSaveDialog(page: Page, outcome: SaveOutcome): Promise<void> {
  await page.evaluate((outcome) => {
    Reflect.deleteProperty(window, "savedFile");
    Reflect.set(window, "dialogs", 0);
    let open = false;
    let gestureRefused = false;
    Reflect.set(window, "showSaveFilePicker", async ({ suggestedName }: { readonly suggestedName: string }) => {
      Reflect.set(window, "dialogs", Number(Reflect.get(window, "dialogs")) + 1);
      if (outcome === "no-gesture" && !gestureRefused) {
        gestureRefused = true;
        throw new DOMException("Must be handling a user gesture to show a file picker.", "SecurityError");
      }
      if (open) {
        Reflect.set(window, "refusedDialogs", Number(Reflect.get(window, "refusedDialogs") ?? 0) + 1);
        throw new DOMException("File picker already active.", "NotAllowedError");
      }
      open = true;
      await new Promise((resolve) => setTimeout(resolve, 100));
      open = false;
      if (outcome === "cancel") throw new DOMException("The user aborted a request.", "AbortError");
      const parts: BlobPart[] = [];
      return {
        createWritable: async () => ({
          write: async (data: BlobPart) => {
            if (outcome === "fail") throw new DOMException("The disk is full.", "QuotaExceededError");
            parts.push(data);
          },
          close: async () => Reflect.set(window, "savedFile", new File(parts, suggestedName)),
          abort: async () => undefined,
        }),
      };
    });
  }, outcome);
}

/** Saves the file that `start` asks Chrome's save dialog for to a temporary file, and returns its path. */
export async function saveFile(page: Page, start: () => Promise<void>): Promise<string> {
  await standInForSaveDialog(page, "save");
  await start();
  await page.waitForFunction(() => Reflect.get(window, "savedFile") instanceof File);
  const saved = await page.evaluate(async () => {
    const file: unknown = Reflect.get(window, "savedFile");
    return file instanceof File ? { name: file.name, bytes: [...new Uint8Array(await file.arrayBuffer())] } : undefined;
  });
  if (saved === undefined) throw new Error("Nothing was saved");
  const path = join(await mkdtemp(join(tmpdir(), "download-")), saved.name);
  await writeFile(path, Uint8Array.from(saved.bytes));
  return path;
}

export async function pickType(page: Page, type: string): Promise<void> {
  const picker = page.getByRole("combobox", { name: /^Type for / });
  await picker.fill(type);
  await picker.press("Enter");
  await expect(picker).toHaveCount(0);
}

/** Adds `name` as a new type through its own row, which a name that is part of a built-in type's name needs. */
export async function addType(page: Page, name: string): Promise<void> {
  const picker = page.getByRole("combobox", { name: /^Type for / });
  await picker.fill(name);
  await page.getByRole("listbox", { name: "Types" }).getByRole("option", { name: `Add “${name}” as a new type` }).click();
  await expect(picker).toHaveCount(0);
}

/** Turns on the setting that prints each mark's type in its box. */
export async function printTypes(page: Page): Promise<void> {
  const settings = await openSettings(page, "Appearance");
  const print = settings.getByRole("switch", { name: "Print type in the redaction box" });
  await print.click();
  await expect(print).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
}

/** The top bar's eye, which switches between the original and the cleaned or pseudonymised pages. */
export const eyeButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: /^Show (cleaned|pseudonymised|original) (pages|text)$/ });

/**
 * The band's Download, an approved document's: a menu of its last version's files. A preview is
 * never downloaded (owner, 25 December 2026): a file is had by approving.
 */
export const downloadButton = (page: Page): Locator => phaseBand(page).getByRole("button", { name: "Download", exact: true });

/** The menu the band's Download opens. */
export const downloadMenu = (page: Page): Locator => page.getByRole("menu", { name: "Download" });

/** The files a version's Download offers, by the words after "Download" in their names. */
type VersionFile = "redacted" | "pseudonymised" | "both (.zip)";

/** Opens the band's Download and picks `file`. */
export async function pickDownload(page: Page, file: VersionFile): Promise<void> {
  await downloadButton(page).click();
  await downloadMenu(page).getByRole("menuitem", { name: `Download ${file}`, exact: true }).click();
}

/** The file the switch's mode names: the pseudonymised one in Pseudonymise, else the redacted one. */
export const fileShown = async (page: Page): Promise<VersionFile> => ((await modeButton(page, "Pseudonymise").isChecked()) ? "pseudonymised" : "redacted");

/** Saves the approved document's last version's `file`, by default the one the switch's mode names, from the band's Download. */
export async function downloadVersionFile(page: Page, file?: VersionFile): Promise<string> {
  const picked = file ?? (await fileShown(page));
  return saveFile(page, () => pickDownload(page, picked));
}

/** The top bar's menu of the open document's versions. */
const versionsButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Versions", exact: true });

/** Saves `file` of version `number` from the top bar's Versions menu: its row opens the menu of its files beside it. */
export async function downloadFromVersions(page: Page, number: number, file: VersionFile = "redacted"): Promise<string> {
  return saveFile(page, () => pickFromVersions(page, number, file));
}

/** Version `number`'s row in the open Versions menu, named for its number, date and size, which opens the menu of its files beside it. */
export const versionRow = (page: Page, number: number): Locator =>
  page.getByRole("menu", { name: /^Versions of / }).getByRole("menuitem", { name: new RegExp(`^Version ${number} \\d`) });

/** Opens the Versions menu, then version `number`'s files, and picks `file`. */
export async function pickFromVersions(page: Page, number: number, file: VersionFile): Promise<void> {
  await versionsButton(page).click();
  await versionRow(page, number).click();
  await page.getByRole("menu", { name: `Files of version ${number}` }).getByRole("menuitem", { name: `Version ${number} ${file}`, exact: true }).click();
}

/** Approves the open document, unless it is approved already. */
async function approveIfNeeded(page: Page): Promise<void> {
  await pastAuto(page);
  await expect(approveButton(page).or(downloadButton(page))).toBeVisible();
  if (await approveButton(page).isVisible()) await approve(page, undefined);
}

/** Turns the eye on and waits for the cleaned file to be made, checked and shown. */
export async function showCleaned(page: Page): Promise<void> {
  await pastAuto(page);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
}

/**
 * Expects the check to have found `code` in the file just made in `mode`, on the 1-based
 * `pageNumber`, or in the whole file without one (docs/designs/warn-never-refuse.md). While its rule
 * warns, the cleaned pages show and the warning's sentence is read out as an alert, and the file is
 * given out: true. While it refuses, the refusal's sentence shows over the original pages: false.
 */
export async function expectFound(page: Page, code: CheckCode, pageNumber: number | undefined, mode: "Redact" | "Pseudonymise"): Promise<boolean> {
  const index = pageNumber === undefined ? undefined : pageNumber - 1;
  if (index !== undefined && !isPageIndex(index)) throw new Error(`${pageNumber} is not a page`);
  if (checkRules[code] === "refuse") {
    await expect(page.getByRole("alert")).toHaveText(errorText({ code, ...(index !== undefined && { data: { page: index } }) }) ?? code);
    await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
    return false;
  }
  const sentence = warningText({ code, ...(index !== undefined && { page: index }) }, mode === "Redact" ? "redact" : "pseudonymise");
  await expect(page.getByRole("alert").filter({ hasText: sentence })).toHaveText([sentence]);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  return true;
}

/** The boxes the warnings of the check highlight on the 1-based page `pageNumber`. */
export const warnedPlaces = (page: Page, pageNumber: number): Locator => page.locator(`#page-${pageNumber} [data-warned]`);

/** Where `shown`, drawn over page `pageNumber`, lies on the page, in points from its top-left corner. */
export async function inPoints(page: Page, pageNumber: number, shown: Locator): Promise<PointBox> {
  const k = await pageScale(page, pageNumber);
  const [frame, box] = await Promise.all([page.locator(`#page-${pageNumber}`).boundingBox(), shown.boundingBox()]);
  if (frame === null || box === null) throw new Error(`Page ${pageNumber} or its highlight is not on screen`);
  return [(box.x - frame.x) / k, (box.y - frame.y) / k, (box.x + box.width - frame.x) / k, (box.y + box.height - frame.y) / k];
}

/** Turns the eye off: the original pages, with their marks, show again. */
export async function showOriginal(page: Page): Promise<void> {
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
}

/** Approves the open document unless it is approved already, then saves its version's file in the mode shown to a temporary file, the eye left as it is. */
export async function approveAndDownload(page: Page): Promise<string> {
  await approveIfNeeded(page);
  return downloadVersionFile(page);
}

/** Turns the eye on, unless it is on already, and waits for the cleaned pages. */
async function eyeOn(page: Page): Promise<void> {
  await pastAuto(page);
  if ((await eyeButton(page).getAttribute("aria-pressed")) !== "true") await showCleaned(page);
}

/**
 * Shows the cleaned pages, approves the open document unless it is approved already, then saves
 * its version's file in the mode shown to a temporary file: a file is had only by approving.
 */
export async function applyAndDownload(page: Page): Promise<string> {
  await eyeOn(page);
  await approveIfNeeded(page);
  return downloadVersionFile(page);
}

/** Approves the open document unless it is approved already, saves its version's file in the mode shown, then shows its pages (docs/designs/phased-workbench.md, section 8). */
async function downloadAndShow(page: Page): Promise<string> {
  await approveIfNeeded(page);
  const saved = await downloadVersionFile(page);
  await eyeOn(page);
  return saved;
}

/** The top bar's switch between the two outputs. */
export const modeButton = (page: Page, mode: "Redact" | "Pseudonymise"): Locator =>
  page.getByRole("banner").getByRole("radiogroup", { name: "Output" }).getByRole("radio", { name: mode });

/** Sets the top bar's switch to `mode`, by clicking its icon, as a user does. */
export async function setMode(page: Page, mode: "Redact" | "Pseudonymise"): Promise<void> {
  if (!(await page.getByRole("banner").getByRole("radiogroup", { name: "Output" }).isVisible())) await pastAuto(page);
  await page.getByRole("banner").getByRole("radiogroup", { name: "Output" }).getByTitle(mode, { exact: true }).click();
  await expect(modeButton(page, mode)).toBeChecked();
}

/** The Stand-ins tab, pinned first in the tab row while the switch is on Pseudonymise. */
export const standInsTab = (page: Page): Locator => page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: "Stand-ins", exact: true });

/** Brings the Stand-ins tab to the front. */
export async function openStandIns(page: Page): Promise<void> {
  await standInsTab(page).click();
  await expect(standInsTab(page)).toHaveAttribute("aria-selected", "true");
}

/** The rows the Stand-ins tab shows, each as the words of its cells: stand-in, spellings (joined by " | "), type and where; not the header row of each type. */
export const standInRows = (page: Page): Promise<string[][]> =>
  page
    .getByRole("tabpanel")
    .getByRole("table")
    .locator("tbody tr:not([data-group])")
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.children].slice(0, 4).map((cell) => {
          const spellings = [...cell.querySelectorAll("li")].map((li) => li.firstChild?.textContent ?? "");
          return spellings.length > 0 ? spellings.join(" | ") : (cell.textContent ?? "");
        }),
      ),
    );

/** The Stand-ins tab's row of `standIn`. */
export const standInRow = (page: Page, standIn: string): Locator => page.getByRole("tabpanel").getByRole("row", { name: new RegExp(`^${standIn} `) });

/** Links `others` into `survivor` on the Stand-ins tab in front: chooses the survivor, ticks each other, and confirms. */
export async function linkStandIns(page: Page, survivor: string, others: readonly string[]): Promise<void> {
  const panel = page.getByRole("tabpanel");
  await standInRow(page, survivor).getByRole("button", { name: "One value merge" }).click();
  for (const other of others) await panel.getByRole("checkbox", { name: `Link ${other} into ${survivor}` }).check();
  await panel.getByRole("button", { name: `Link ${others.length} stand-in${others.length === 1 ? "" : "s"} into ${survivor}` }).click();
  await expect(panel.getByRole("group", { name: `Linking into ${survivor}` })).toHaveCount(0);
}

/** Splits `spelling` off the stand-in it is linked to, on the Stand-ins tab in front. */
export async function splitOff(page: Page, spelling: string): Promise<void> {
  const split = page.getByRole("tabpanel").getByRole("button", { name: `Split off ${spelling}`, exact: true });
  await split.click();
  await expect(split).toHaveCount(0);
}

/** Sets the switch to `mode`, then approves unless approved already, saves the version's file of that mode and shows the cleaned pages. */
export async function downloadIn(page: Page, mode: "Redact" | "Pseudonymise"): Promise<string> {
  await setMode(page, mode);
  return downloadAndShow(page);
}

/** Drops files on `target` as a person dragging them from their desktop would. */
export async function dropFiles(page: Page, target: Locator, paths: readonly string[]): Promise<void> {
  const files = await Promise.all(
    paths.map(async (path) => {
      const bytes = await readFile(path);
      const format = imageFormatOf(bytes);
      return { name: basename(path), type: format !== undefined ? imageFiles[format].type : path.endsWith(".txt") ? "text/plain" : "application/pdf", data: bytes.toString("base64") };
    }),
  );
  const transfer = await page.evaluateHandle((dropped) => {
    const data = new DataTransfer();
    for (const { name, type, data: base64 } of dropped) {
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type }));
    }
    return data;
  }, files);
  await target.dispatchEvent("dragover", { dataTransfer: transfer });
  await target.dispatchEvent("drop", { dataTransfer: transfer });
}

/**
 * The text of the file at the full path `path` in the browser's private storage, or undefined
 * while it or its folder doesn't exist yet or a write is replacing it, so `expect.poll` can wait
 * for the write to land.
 */
async function textAt(page: Page, path: string): Promise<string | undefined> {
  return page.evaluate(async (path) => {
    const names = path.split("/");
    const name = names.pop() ?? "";
    try {
      let folder = await navigator.storage.getDirectory();
      for (const each of names) folder = await folder.getDirectoryHandle(each);
      return await (await (await folder.getFileHandle(name)).getFile()).text();
    } catch (error) {
      if (error instanceof DOMException && (error.name === "NotFoundError" || error.name === "NotReadableError")) return undefined;
      throw error;
    }
  }, path);
}

/** The text of the file at `path` in the shared account's subfolder, as `textAt` reads it. */
export const storedText = (page: Page, path: string): Promise<string | undefined> => textAt(page, inAccount(path));

/** The JSON file at the full path `path` in the browser's private storage, unchecked. */
async function jsonAt(page: Page, path: string): Promise<unknown> {
  const text = await textAt(page, path);
  if (text === undefined) throw new Error(`${path} is not in the browser's private storage`);
  return JSON.parse(text);
}

/** The JSON file at `path` in the shared account's subfolder of the browser's private storage, unchecked. */
export const storedJson = (page: Page, path: string): Promise<unknown> => jsonAt(page, inAccount(path));

/** The project file in a project's records folder, at a full path, wherever the build that wrote it kept it: format 4's record, else an earlier build's. */
async function storedProjectText(page: Page, records: string): Promise<string | undefined> {
  const record = await textAt(page, `${records}/${RECORD}`);
  if (record !== undefined) return record;
  for (const place of [`${READER}/`, `${OLDER_READER}/`, ""]) {
    const text = await textAt(page, `${records}/${place}project.json`);
    if (text !== undefined) return text;
  }
  return undefined;
}

/** The folders under the full path `within` in the browser's private storage of the projects named `name`. */
async function foldersNamed(page: Page, name: string, within: string): Promise<string[]> {
  const folders = (await storedNamesIn(page, within)).filter((folder) => folder !== ".localguard");
  const named: string[] = [];
  for (const folder of folders) {
    const text = await storedProjectText(page, `${within}/${folder}/.localguard`);
    if (text !== undefined && Reflect.get(Object(JSON.parse(text)), "name") === name) named.push(folder);
  }
  return named;
}

/**
 * The folder, in the browser's private storage under the full path `within` (the shared account's
 * subfolder by default), of the project named `name`, found by reading each project file there:
 * this build's, an older reader's, or one kept in `.localguard/` itself. A project file that a
 * save is replacing reads as missing for a moment, so the search waits until it finds one.
 */
export async function projectFolder(page: Page, name: string, within = inAccount("")): Promise<string> {
  let named: string[] = [];
  await expect
    .poll(async () => (named = await foldersNamed(page, name, within)).length, { message: `One project is named “${name}”` })
    .toBe(1);
  const [only] = named;
  if (only === undefined) throw new Error(`No project is named “${name}”`);
  return only;
}

/** The record this build stored for the project named `project`, `project-4.json`, in the account's subfolder `within` (the shared account's by default). */
export async function projectFile(page: Page, project: string, within = inAccount("")): Promise<unknown> {
  return jsonAt(page, `${within}/${await projectFolder(page, project, within)}/.localguard/${RECORD}`);
}

/** The id of document `file` in the project named `project`. */
export async function documentId(page: Page, project: string, file: string, within = inAccount("")): Promise<string> {
  const stored = await projectFile(page, project, within);
  const documents: unknown = typeof stored === "object" && stored !== null ? Reflect.get(stored, "documents") : undefined;
  const document: unknown = Array.isArray(documents) ? documents.find((each: unknown) => typeof each === "object" && each !== null && Reflect.get(each, "file") === file) : undefined;
  const id: unknown = typeof document === "object" && document !== null ? Reflect.get(document, "id") : undefined;
  if (typeof id !== "string") throw new Error(`${file} is not in ${project}`);
  return id;
}

/** Deletes `file`'s stored text in this build's tag folder, so opening it prepares it again. */
export async function deleteStoredText(page: Page, file: string): Promise<void> {
  const text = `${await projectFolder(page, firstProject)}/.localguard/${READER}/text/${await documentId(page, firstProject, file)}.json`;
  await removeStored(page, text);
}

/** Removes the file at the full path `path` in the browser's private storage, or reads its bytes. */
async function atPath(page: Page, path: string, action: "remove" | "bytes"): Promise<number[] | undefined> {
  return page.evaluate(
    async ({ path, action }) => {
      const names = path.split("/");
      const name = names.pop() ?? "";
      let at = await navigator.storage.getDirectory();
      for (const each of names) at = await at.getDirectoryHandle(each);
      if (action === "remove") {
        await at.removeEntry(name);
        return undefined;
      }
      return [...new Uint8Array(await (await (await at.getFileHandle(name)).getFile()).arrayBuffer())];
    },
    { path, action },
  );
}

/** Removes the file at `path` in the account's folder of the browser's private storage. */
export async function removeStored(page: Page, path: string): Promise<void> {
  await atPath(page, inAccount(path), "remove");
}

/** The stored text this build keeps of document `file`'s pages in the first project, as each page's characters. */
export async function storedPages(page: Page, file: string): Promise<string[]> {
  const stored = await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/${READER}/text/${await documentId(page, firstProject, file)}.json`);
  const pages: unknown = Reflect.get(Object(stored), "pages");
  return Array.isArray(pages) ? pages.map((each: unknown) => {
    const chars: unknown = Reflect.get(Object(each), "chars");
    return Array.isArray(chars) ? chars.join("") : "";
  }) : [];
}

/** The stored name of the working copy preparation made of document `file` in the project named `project`. */
export async function workingCopyName(page: Page, project: string, file: string): Promise<string> {
  return `${await documentId(page, project, file)}.not-redacted.pdf`;
}

/** The removal kinds preparing document `file` recorded, as its stored reading lists them. */
export async function removedKinds(page: Page, project: string, file: string): Promise<unknown[]> {
  const reading = await storedJson(page, `${await projectFolder(page, project)}/.localguard/${READER}/text/${await documentId(page, project, file)}.json`);
  const removed: unknown = typeof reading === "object" && reading !== null ? Reflect.get(reading, "removed") : undefined;
  return Array.isArray(removed) ? removed : [];
}

/**
 * The working copy of document `file` in the project named `project`, saved to a temporary file
 * whose path is returned: what the app shows, marks and writes from.
 */
export async function workingCopy(page: Page, project: string, file: string): Promise<string> {
  const stored = inAccount(`${await projectFolder(page, project)}/.localguard/${READER}/working/${await workingCopyName(page, project, file)}`);
  const bytes = (await atPath(page, stored, "bytes")) ?? [];
  const path = join(await mkdtemp(join(tmpdir(), "working-")), `${file}.not-redacted.pdf`);
  await writeFile(path, Uint8Array.from(bytes));
  return path;
}

/** Writes `content` to the file at `path` in the shared account's subfolder of the browser's private storage, making its folders. */
export async function writeStored(page: Page, path: string, content: string | Uint8Array): Promise<void> {
  await page.evaluate(
    async ({ path, content }) => {
      const names = path.split("/");
      const name = names.pop() ?? "";
      let at = await navigator.storage.getDirectory();
      for (const each of names) at = await at.getDirectoryHandle(each, { create: true });
      const writable = await (await at.getFileHandle(name, { create: true })).createWritable();
      await writable.write(typeof content === "string" ? content : Uint8Array.from(content));
      await writable.close();
    },
    { path: inAccount(path), content: typeof content === "string" ? content : [...content] },
  );
}

/**
 * Makes the project named `project` look as if an older build, with the reader tag `OLDER_READER`,
 * had stored it: every file under its `READER` folder moves to the older one, and its record names
 * that reader. Read document ids first.
 */
export async function storeUnderOlderReader(page: Page, project: string): Promise<void> {
  await page.evaluate(async ({ path, tags, record }) => {
    let records = await navigator.storage.getDirectory();
    for (const name of path.split("/")) records = await records.getDirectoryHandle(name);
    async function copy(from: FileSystemDirectoryHandle, into: FileSystemDirectoryHandle) {
      for await (const [name, handle] of from.entries()) {
        if (handle instanceof FileSystemDirectoryHandle) await copy(handle, await into.getDirectoryHandle(name, { create: true }));
        if (handle instanceof FileSystemFileHandle) {
          const writable = await (await into.getFileHandle(name, { create: true })).createWritable();
          await writable.write(await handle.getFile());
          await writable.close();
        }
      }
    }
    await copy(await records.getDirectoryHandle(tags.reader), await records.getDirectoryHandle(tags.older, { create: true }));
    await records.removeEntry(tags.reader, { recursive: true });
    // A format-3 project's record is in the folder just moved.
    const file = await records.getFileHandle(record).catch(() => undefined);
    if (file === undefined) return;
    const stored = JSON.parse(await (await file.getFile()).text());
    const writable = await file.createWritable();
    await writable.write(JSON.stringify({ ...stored, reader: tags.older }));
    await writable.close();
  }, { path: inAccount(`${await projectFolder(page, project)}/.localguard`), tags: { reader: READER, older: OLDER_READER }, record: RECORD });
}

/** Makes the text the older reader stored for `file` of the project named `project` unreadable, once `storeUnderOlderReader` moved it. `document`: its id. */
export const damageOlderText = async (page: Page, project: string, document: string): Promise<void> =>
  writeStored(page, `${await projectFolder(page, project)}/.localguard/${OLDER_READER}/text/${document}.json`, "damaged");

/** Puts `bytes` at `path` inside the first project's folder, as a delete that did not land leaves a file. */
export const leaveBehind = async (page: Page, path: string, bytes: Uint8Array): Promise<void> => writeStored(page, `${await projectFolder(page, firstProject)}/${path}`, bytes);

/** Every file in the shared account's subfolder of the browser's private storage, by path inside it. */
export async function storedFiles(page: Page): Promise<Map<string, Uint8Array>> {
  const files = await page.evaluate(async (account) => {
    const found: [string, number[]][] = [];
    async function walk(folder: FileSystemDirectoryHandle, path: string) {
      for await (const [name, handle] of folder.entries()) {
        if (handle instanceof FileSystemDirectoryHandle) await walk(handle, `${path}${name}/`);
        if (handle instanceof FileSystemFileHandle) found.push([`${path}${name}`, [...new Uint8Array(await (await handle.getFile()).arrayBuffer())]]);
      }
    }
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(account), "");
    return found;
  }, inAccount(""));
  return new Map(files.map(([path, bytes]) => [path, Uint8Array.from(bytes)]));
}

/** The files under `folder` on disk, by path relative to it. */
export async function filesIn(folder: string): Promise<Map<string, Buffer>> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => relative(folder, join(entry.parentPath, entry.name)));
  return new Map(await Promise.all(paths.sort().map(async (path): Promise<[string, Buffer]> => [path, await readFile(join(folder, path))])));
}

/**
 * Puts the files under `folder` on disk into the shared account's subfolder of the browser's
 * private storage, as a build stored them, then reloads the app to read them.
 */
export async function loadStorage(page: Page, folder: string): Promise<void> {
  const files = await filesIn(folder);
  await page.evaluate(async ({ account, files }) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(account, { create: true });
    for (const [path, bytes] of files) {
      const names = path.split("/");
      const name = names.pop() ?? "";
      let at = root;
      for (const each of names) at = await at.getDirectoryHandle(each, { create: true });
      const writable = await (await at.getFileHandle(name, { create: true })).createWritable();
      await writable.write(Uint8Array.from(bytes));
      await writable.close();
    }
  }, { account: inAccount(""), files: [...files].map(([path, bytes]): [string, number[]] => [path, [...bytes]]) });
  await page.reload();
}

/** The names of the entries in the folder at the full path `path` in the browser's private storage; "" is its top. */
export async function storedNamesIn(page: Page, path: string): Promise<string[]> {
  return page.evaluate(async (path) => {
    let folder = await navigator.storage.getDirectory();
    for (const name of path.split("/").filter((name) => name !== "")) folder = await folder.getDirectoryHandle(name);
    const names: string[] = [];
    for await (const name of folder.keys()) names.push(name);
    return names.sort();
  }, path);
}

/**
 * Stands in for Chrome's folder picker, which a test can't drive: from now on, and after a
 * reload, it gives the folder at the full path `path` in the browser's private storage, made if
 * need be. Such a folder works as one on disk does; the app makes the account's subfolder in it.
 */
export async function standInForFolderPicker(page: Page, path: string): Promise<void> {
  const install = (path: string) =>
    Reflect.set(window, "showDirectoryPicker", async ({ id }: { readonly id?: string }) => {
      const ids: unknown = Reflect.get(window, "pickerIds");
      Reflect.set(window, "pickerIds", [...(Array.isArray(ids) ? ids : []), id]);
      let folder = await navigator.storage.getDirectory();
      for (const name of path.split("/")) folder = await folder.getDirectoryHandle(name, { create: true });
      return folder;
    });
  await page.addInitScript(install, path);
  if (page.url().startsWith("http")) await page.evaluate(install, path);
}

/** The ids the app has asked the folder picker to remember its folder under, since the page loaded, in order. */
export const pickerIds = (page: Page): Promise<unknown> => page.evaluate(() => Reflect.get(window, "pickerIds") ?? []);

/** Makes Chrome ask again before the page may use a picked folder, as it can on a later visit, until the user agrees. */
export async function permissionAsksAgain(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let granted = false;
    Reflect.set(FileSystemHandle.prototype, "queryPermission", async () => (granted ? "granted" : "prompt"));
    Reflect.set(FileSystemHandle.prototype, "requestPermission", async () => {
      granted = true;
      return "granted";
    });
  });
}

/** The top bar's Restore button, which opens Restore's dialog. */
export const restoreButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Restore", exact: true });

/** The restored text in the restore tab in front. */
export const restoreResult = (page: Page): Locator => page.getByRole("tabpanel").getByRole("article");

export const frontTab = (page: Page): Locator => page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { selected: true });

export const notice = (page: Page, text: string): Locator => notifications(page).getByText(text, { exact: true });

export const restoreDialog = (page: Page): Locator => page.getByRole("dialog", { name: "Restore" });

/** Opens Restore, pastes `reply` and confirms; waits for the result's tab to come to the front. */
export async function restorePasted(page: Page, reply: string): Promise<void> {
  await restoreButton(page).click();
  await restoreDialog(page).getByRole("textbox", { name: "Reply" }).fill(reply);
  await restoreDialog(page).getByRole("button", { name: "Restore", exact: true }).click();
  await expect(restoreDialog(page)).toHaveCount(0);
  await expect(frontTab(page)).toHaveText("Pasted reply");
}

/** Opens Restore and chooses a file named `name` that holds `content`. */
export async function chooseFile(page: Page, name: string, content: string | Buffer): Promise<void> {
  await restoreButton(page).click();
  const mimeType = name.endsWith(".md") ? "text/markdown" : "text/plain";
  await restoreDialog(page).getByLabel("Choose a file").setInputFiles({ name, mimeType, buffer: typeof content === "string" ? Buffer.from(content) : content });
}

/** Chooses the PDF at `path` in Restore, and waits for its restored pages to show in a tab in front. */
export async function restorePdfFile(page: Page, path: string): Promise<void> {
  await restoreButton(page).click();
  await restoreDialog(page).getByLabel("Choose a file").setInputFiles(path);
  await expect(restoreDialog(page)).toHaveCount(0);
  await expect(frontTab(page)).toHaveText(basename(path));
  await expect(page.getByRole("tabpanel").getByRole("img", { name: "Page 1" })).toBeVisible();
}

/**
 * Makes the project named `name` look as today's build kept it, before versions: format 3 in this
 * build's tag folder, findings in `findings/`, no `project-4.json` and no versions. Returns the
 * `project.json` written.
 */
export async function asTodaysBuild(page: Page, name = firstProject): Promise<string> {
  await saved(page);
  const folder = await projectFolder(page, name);
  const stored = Object(await storedJson(page, `${folder}/.localguard/${RECORD}`));
  const documents: unknown[] = Array.isArray(stored.documents) ? stored.documents : [];
  const hidden: unknown[] = Array.isArray(stored.hidden) ? stored.hidden : [];
  const three = {
    format: "redactorator-project",
    version: 3,
    id: stored.id,
    name: stored.name,
    created: stored.created,
    archived: stored.archived,
    documents: documents.map((each) => {
      const document = Object(each);
      const marks: unknown[] = Array.isArray(document.marks) ? document.marks : [];
      const review = document.versions.length > 0 ? "approved" : document.draft !== undefined ? "in-review" : "not-started";
      return {
        id: document.id,
        file: document.file,
        sha256: document.sha256,
        pages: document.pages,
        marks: marks.map((mark) => {
          const { source: _source, ...rest } = Object(mark);
          return rest;
        }),
        review,
        download: "none",
        shown: document.shown,
        removedSeen: document.removedSeen,
        rejected: document.rejected,
      };
    }),
    hidden: hidden.map((each) => {
      const value = Object(each);
      return { ...value, from: value.documents[0] };
    }),
  };
  const written = JSON.stringify(three);
  await writeStored(page, `${folder}/.localguard/${READER}/project.json`, written);
  await page.evaluate(async (records) => {
    let at = await navigator.storage.getDirectory();
    for (const name of records.split("/")) at = await at.getDirectoryHandle(name);
    await at.removeEntry("project-4.json");
    await at.removeEntry("versions", { recursive: true }).catch(() => undefined);
    const tag = await at.getDirectoryHandle("pdf-5");
    const from = await tag.getDirectoryHandle("findings-4").catch(() => undefined);
    if (from === undefined) return;
    const into = await tag.getDirectoryHandle("findings", { create: true });
    for await (const [name, entry] of from.entries()) {
      if (!(entry instanceof FileSystemFileHandle)) continue;
      const writable = await (await into.getFileHandle(name, { create: true })).createWritable();
      await writable.write(await entry.getFile());
      await writable.close();
    }
    await tag.removeEntry("findings-4", { recursive: true });
  }, inAccount(`${folder}/.localguard`));
  return written;
}

