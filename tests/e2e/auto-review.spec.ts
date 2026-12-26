// A findings review ends as its document is approved, or as Auto runs again: the ticked values become
// marks and the unticked ones are listed as left visible, which no later run offers
// (docs/designs/auto-mode.md, slice R1; docs/designs/phased-workbench.md, slice 5). Every download is
// judged by the outside checker.
import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  applyAndDownload,
  approvalDialog,
  approve,
  approveAndDownload,
  approveButton,
  currentStep,
  firstProject,
  fixturePath,
  inExplorer,
  marks,
  markText,
  notifications,
  openApp,
  openPdf,
  projectFolder,
  printTypes,
  saved,
  show,
  showOriginal,
  storedJson,
  type PointBox,
  asks,
  hideAll,
  proposalGate,
  approvalLands,
  newVersion,
  valuesPanel,
  review,
} from "./app";
import { chooseProfile, nothingNewText, findingOf, findingRows, labelled, preparedHits, runButton, settle, throughSurface } from "./auto";
import { test } from "./coverage";
import { fakeDetection, holdApprovalSearch, type DetectionWorkerScope } from "./fakes";
import { judge } from "./oracle";


const cardPdf = fixturePath("fixtures/auto-card.pdf");
const offsetPdf = fixturePath("fixtures/auto-offset.pdf");
const shapesPdf = fixturePath("fixtures/auto-shapes.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");
const namesPdf = fixturePath("fixtures/merge-names.pdf");

const card = "4111 1111 1111 1111";
const nearMiss = "4111 1111 1111 1112";
// auto-pages.pdf's cards, on pages 1, 5 and 12 (tests/oracle/README.md).
const pageCards = ["4666 6666 6666 6669", "4777 7777 7777 7778", "4888 8888 8888 8887"] as const;
const [firstCard, middleCard, lastCard] = pageCards;
// auto-shapes.pdf: two cards that touch on page 1, one across a line end there, and 300 on page 2.
const touching = ["4222222222222220", "4555555555555550"] as const;
const acrossLines = ["4333 3333", "3333 3339"] as const;
const hundreds = Array.from({ length: 300 }, (_, at) => {
  const body = `4${String(at + 1).padStart(14, "0")}`;
  return `${body}${luhnDigit(body)}`;
});

// auto-card.pdf's line "Card number 4111 1111 1111 1111" is at x 72, y 670, in 12 pt Helvetica, so
// the card number runs from x 145.4 to 262.1, and its first eight digits end at x 202.1.
const wholeCard: PointBox = [145.4, 109.1, 262.1, 125.6];
const cardStart: PointBox = [145.4, 109.1, 202.1, 125.6];
// merge-names.pdf's line "I, Shams Hasan Rizvi, of 14 Park Road" is at x 72, y 700, so "Rizvi" runs from x 160.7 to 186.7.
const surname: PointBox = [160.7, 79.1, 186.7, 95.6];
// On page 3 it ends "Later Shams called Priya Natarajan and Hasan Rizvi", from x 325.4 to 351.4.
const lastSurname: PointBox = [325.4, 79.1, 351.4, 95.6];

const projectFile = (folder: string) => `${folder}/.localguard/project-4.json`;

/** The check digit that makes `body` pass the Luhn check, as the fixture generator makes it. */
function luhnDigit(body: string): number {
  const sum = [...body].reverse().reduce((total, digit, at) => {
    const doubled = Number(digit) * (at % 2 === 0 ? 2 : 1);
    return total + (doubled > 9 ? doubled - 9 : doubled);
  }, 0);
  return (10 - (sum % 10)) % 10;
}

const rowOf = (page: Page, text: string): Locator => findingRows(page).filter({ has: page.getByText(text, { exact: true }) });

/** Runs Auto mode on the open document with no country or industry chosen, and waits for `rows` found values. */
async function runAuto(page: Page, rows: number): Promise<void> {
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(rows);
}

/** A stored document's field, from the project file the Session last saved. */
async function storedField(page: Page, name: string, field: "rejected" | "shown" | "visible"): Promise<unknown> {
  await saved(page);
  const project = await storedJson(page, projectFile(await projectFolder(page, name)));
  const documents = typeof project === "object" && project !== null ? Reflect.get(project, "documents") : undefined;
  const [document] = Array.isArray(documents) ? documents : [];
  return typeof document === "object" && document !== null ? Reflect.get(document, field) : undefined;
}

/** Downloads the cleaned file twice, without and then with each mark's type printed in its box, and has the outside checker judge both. */
async function judgedWithAndWithoutTypes(page: Page, input: string, checks: Parameters<typeof judge>[2]): Promise<void> {
  await judge(input, await applyAndDownload(page), checks);
  await showOriginal(page);
  await printTypes(page);
  await judge(input, await applyAndDownload(page), checks);
}

/**
 * A detection worker that answers each page with prepared hits: on auto-card.pdf, "Card number
 * 4111 1111" as a US bank account and the card number as a payment card, which overlap.
 */
function overlappingHits(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    acted();
    const text = data.chars.join("");
    const hit = (value: string, identifier: string) => {
      const start = text.indexOf(value);
      const evidence = [{ kind: "checksum" as const, level: "checked" as const }];
      return { page: data.page, start, end: start + value.length, text: value, identifier, evidence, rule: "prepared", recognizer: "prepared" };
    };
    const hits = [hit("Card number 4111 1111", "us-bank-account"), hit("4111 1111 1111 1111", "payment-card")];
    scope.postMessage({ type: "hits", run: data.run, page: data.page, hits, errors: 0 });
  });
}

/**
 * A detection worker that answers with hits no regular expression made: two from a model whose
 * edges fall inside words, weakest evidence first, and the card number checked.
 */
function modelHits(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    acted();
    const text = data.chars.join("");
    const hit = (value: string, identifier: string, kind: "model" | "checksum", level: "checked" | "labelled" | "format") => {
      const start = text.indexOf(value);
      return { page: data.page, start, end: start + value.length, text: value, identifier, evidence: [{ kind, level }], rule: "prepared", recognizer: "model" };
    };
    const hits = [hit("ement f", "person", "model", "format"), hit("ne 20", "date-of-birth", "model", "labelled"), hit("4111 1111 1111 1111", "payment-card", "checksum", "checked")];
    scope.postMessage({ type: "hits", run: data.run, page: data.page, hits, errors: 0 });
  });
}

/** A detection worker that answers page 1 of auto-shapes.pdf with the card number that runs across its line end, as one hit. */
function acrossLineHit(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    const text = data.chars.join("");
    const start = text.indexOf("4333 3333");
    const end = text.indexOf("3333 3339") + "3333 3339".length;
    const found = start === -1 ? [] : [{ page: data.page, start, end, text: "4333 3333 3333 3339", identifier: "payment-card", evidence: [{ kind: "checksum" as const, level: "checked" as const }], rule: "prepared", recognizer: "prepared" }];
    if (found.length > 0) acted();
    scope.postMessage({ type: "hits", run: data.run, page: data.page, hits: found, errors: 0 });
  });
}

test("approving with the findings open hides every place of each ticked value with its identifier; the unticked value is listed as left visible, and a later run does not offer it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);

  await rowOf(page, middleCard).getByRole("checkbox").uncheck();
  for (const tool of await page.getByRole("group", { name: "Tool" }).getByRole("button").all()) await expect(tool).toBeEnabled();
  await approve(page, /2 values hidden/);

  await expect(findingRows(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText([firstCard, middleCard, lastCard].map((card) => new RegExp(`${card}.*Payment card · 1 place${card === middleCard ? ", left visible" : ""}`)));
  expect(await storedField(page, firstProject, "rejected")).toEqual([]);
  expect(await storedField(page, firstProject, "visible")).toHaveLength(1);
  const output = await applyAndDownload(page);
  await judge(pagesPdf, output, [{ check: "absent", values: [firstCard, lastCard] }, { check: "kept", values: [middleCard] }, { check: "structure" }]);
  await showOriginal(page);
  // A file is had by approving, so the later run is in a draft of version 2.
  await newVersion(page);

  await runButton(page).click();
  await expect(notifications(page)).toContainText(nothingNewText);
  await expect(findingRows(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(3);
});

test("a value a hand mark covers in part is offered, and approving adds its own mark beside the hand mark", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await markText(page, 1, cardStart, "Redacted");
  await expect(marks(page)).toHaveText([/4111 1111.*Redacted/]);

  await runAuto(page, 1);
  expect(await findingOf(findingRows(page).first())).toEqual({ text: card, identifier: "payment-card", places: 1 });
  await judgedWithAndWithoutTypes(page, cardPdf, [{ check: "absent", values: [card] }, { check: "kept", values: [nearMiss] }, { check: "structure" }]);
  await expect(marks(page)).toHaveCount(2);
});

test("two prepared hits that overlap are two rows, and approving makes two overlapping marks that the writer removes, with and without types printed", async ({ page }) => {
  await fakeDetection(page, overlappingHits);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAuto(page, 2);
  for (const row of await findingRows(page).all()) await expect(row.getByRole("checkbox")).toBeChecked();

  await judgedWithAndWithoutTypes(page, cardPdf, [
    { check: "absent", values: ["Card number", card] },
    { check: "kept", values: [nearMiss, "Statement for June 2026"] },
    { check: "structure" },
  ]);
  // Payment card is a general type, which comes before the identifiers.
  await expect(marks(page)).toHaveText([new RegExp(`${card}.*Payment card`), /Card number 4111 1111.*Bank account/]);
});

test("hits no regular expression made, with edges inside words, are listed under their types, and removed once approved", async ({ page }) => {
  await fakeDetection(page, modelHits);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);

  // Each under its type, in the types' order (owner's feedback of 2026-12-19, item 1).
  expect(await Promise.all((await findingRows(page).all()).map(findingOf))).toEqual([
    { text: "ement f", identifier: "person", places: 1 },
    { text: "ne 20", identifier: "date-of-birth", places: 1 },
    { text: card, identifier: "payment-card", places: 1 },
  ]);
  // A model's finding says "strong match" when it is, and nothing of the model otherwise (docs/designs/model-stage.md, appendix C, C-6).
  await rowOf(page, "ne 20").getByRole("link").click();
  await expect(rowOf(page, "ne 20")).toContainText("strong match");
  await rowOf(page, "ement f").getByRole("link").click();
  await expect(rowOf(page, "ement f")).not.toContainText("model");

  const output = await applyAndDownload(page);
  await expect(marks(page)).toHaveCount(3);
  await judge(cardPdf, output, [
    { check: "absent", values: ["ement f", "ne 20", card] },
    { check: "kept", values: ["Stat", "or Ju", "26", nearMiss] },
    { check: "structure" },
  ]);
});

test("a value kept visible gets no row, and a run after that lists it unticked, which the gate does not ask about again (docs/designs/phased-workbench.md, section 9)", async ({ page }) => {
  const copy = join(await mkdtemp(join(tmpdir(), "auto-copy-")), "card-copy.pdf");
  await copyFile(cardPdf, copy);
  await openApp(page);
  await openPdf(page, cardPdf, copy);
  await chooseProfile(page, []);
  await show(page, "card-copy.pdf");
  await markText(page, 1, wholeCard, "Payment card");
  await approve(page, asks());
  await review(page, "auto-card.pdf");
  await proposalGate(page).getByRole("button", { name: `Keep ${card} visible` }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(0);
  expect(await storedField(page, firstProject, "shown")).toHaveLength(1);

  await runButton(page).click();
  await expect(rowOf(page, card)).toContainText("left visible");
  await expect(rowOf(page, card).getByRole("checkbox").first()).not.toBeChecked();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(approveButton(page)).toBeEnabled();
  // Ticked, it is hidden, and no longer kept visible.
  await rowOf(page, card).getByRole("checkbox").first().check();
  await approve(page, /1 value hidden/);
  expect(await storedField(page, firstProject, "shown")).toEqual([]);
});

// auto-pages.pdf's "Statement page 1" is at x 72, y 700, in 12 pt Helvetica: "Statement" ends at x 126.7.
const statement: PointBox = [72, 79.1, 126.7, 95.6];

test("a run again turns the ticked values into marks and lists the unticked one as left visible; undo reaches none of it, and takes back only what comes after", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);
  await rowOf(page, middleCard).getByRole("checkbox").uncheck();
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeEnabled();

  await settle(page);
  await expect(marks(page)).toHaveText([firstCard, middleCard, lastCard].map((card) => new RegExp(`${card}.*1 place${card === middleCard ? ", left visible" : ""}`)));
  expect(await storedField(page, firstProject, "rejected")).toEqual([]);
  expect(await storedField(page, firstProject, "visible")).toHaveLength(1);
  await expect(undo).toBeDisabled();

  await markText(page, 1, statement, "Redacted");
  await expect(marks(page)).toHaveCount(4);
  await undo.click();
  await expect(marks(page)).toHaveCount(3);
  await expect(undo).toBeDisabled();
});

test("while the approval's dialog is open, the undo and redo keys do nothing behind it, and Cancel leaves the ticks and undo as they were", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);
  await rowOf(page, middleCard).getByRole("checkbox").uncheck();
  await rowOf(page, lastCard).getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rowOf(page, lastCard).getByRole("checkbox")).toBeChecked();

  await approveButton(page).click();
  await expect(approvalDialog(page)).toContainText("2 values hidden");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await approvalDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(approvalDialog(page)).toHaveCount(0);

  await expect(marks(page)).toHaveCount(0);
  await expect(rowOf(page, middleCard).getByRole("checkbox")).not.toBeChecked();
  await expect(rowOf(page, lastCard).getByRole("checkbox")).toBeChecked();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(rowOf(page, lastCard).getByRole("checkbox")).not.toBeChecked();
});

test("Approve is on with the findings open, says nothing of them, and takes them with it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAuto(page, 1);

  await expect(approveButton(page)).toBeEnabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("");
  await expect(approveButton(page)).not.toHaveAttribute("title");
  await approve(page, /1 value hidden/);
  await expect(inExplorer(page, "auto-card.pdf")).toContainText("Approved");
  await expect(findingRows(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(1);
});

test("Hide of a value approved in another document that marks the only found value, unticked here, takes the Findings tab away, also after a reload", async ({ page }) => {
  const copy = join(await mkdtemp(join(tmpdir(), "auto-copy-")), "card-copy.pdf");
  await copyFile(cardPdf, copy);
  await openApp(page);
  await openPdf(page, cardPdf, copy);
  await chooseProfile(page, []);
  await show(page, "card-copy.pdf");
  await markText(page, 1, wholeCard, "Payment card");
  await show(page, "auto-card.pdf");
  await runAuto(page, 1);
  // Ticked, it would answer the gate by itself.
  await findingRows(page).first().getByRole("checkbox").uncheck();

  await show(page, "card-copy.pdf");
  await approveButton(page).click();
  await approvalLands(page, asks());

  await review(page, "auto-card.pdf");
  await hideAll(page);
  await expect(findingRows(page)).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Findings and marks" })).toHaveCount(0);
  await expect(marks(page)).toHaveText([new RegExp(card)]);
  await expect(approveButton(page)).toBeEnabled();

  await saved(page);
  await page.reload();
  await show(page, "auto-card.pdf");
  await expect(marks(page)).toHaveText([new RegExp(card)]);
  await expect(findingRows(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();

  // Everything the next run finds is marked too.
  await runButton(page).click();
  await expect(notifications(page)).toContainText(nothingNewText);
  await expect(findingRows(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText([new RegExp(card)]);
  await approve(page, undefined);
});

test("a finding widened to a full name stays when Hide of a value approved in another document marks the short value inside it, and the whole name is removed", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["Rizvi", "person", labelled]]);
  const copy = join(await mkdtemp(join(tmpdir(), "auto-copy-")), "names-copy.pdf");
  await copyFile(namesPdf, copy);
  await openApp(page);
  await openPdf(page, namesPdf, copy);
  await chooseProfile(page, []);
  await show(page, "names-copy.pdf");
  await markText(page, 1, surname, "Person");
  await show(page, "merge-names.pdf");
  await runAuto(page, 1);
  await findingRows(page).getByRole("link", { name: "Rizvi", exact: true }).click();
  await expect(page.getByRole("slider", { name: "Start of the finding, place 1 of 3", exact: true })).toBeFocused();
  for (let letter = 0; letter < "Hasan".length; letter++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator(":focus")).toHaveAttribute("aria-valuetext", "Hasan Rizvi");
  // Ticked, it hides the short value too, so the gate would not ask.
  await findingRows(page).first().getByRole("checkbox").uncheck();

  await show(page, "names-copy.pdf");
  await approve(page, asks());
  await review(page, "merge-names.pdf");
  await hideAll(page);
  expect(await findingOf(findingRows(page).first())).toEqual({ text: "Rizvi", identifier: "person", places: 3 });
  await findingRows(page).first().getByRole("checkbox").check();
  await approve(page, asks());
  await expect(marks(page)).toHaveText([/^Hasan Rizvi.* · 3 places/, /^Rizvi.* · 3 places/]);
  await judge(namesPdf, await applyAndDownload(page), [
    { check: "absent", values: ["Rizvi", "Hasan"] },
    { check: "kept", values: ["of 14 Park Road", "The lease was signed by", "in front of the agent.", "Later Shams called Priya Natarajan and"] },
    { check: "structure" },
  ]);
});

test("a marked place whose value is widened comes back into the finding, and focus stays on the handle being moved", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["Rizvi", "person", labelled]]);
  // While the search for its other places is held, the mark does not spread, so only this place is marked.
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, namesPdf);
  await chooseProfile(page, []);
  await markText(page, 1, surname, "Person");
  await runAuto(page, 1);
  await findingRows(page).getByRole("link", { name: "Rizvi", exact: true }).click();
  await expect(page.getByRole("slider", { name: "Start of the finding, place 1 of 2", exact: true })).toBeFocused();

  await page.locator('[id="finding-0-rizvi"]').click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await page.getByRole("slider", { name: "Start of the finding, place 1 of 2", exact: true }).focus();

  // Page 1's place, marked by hand, comes back before page 2's, which is picked and whose handle has focus.
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("slider", { name: "Start of the finding, place 1 of 3", exact: true })).toHaveAttribute("aria-valuetext", "n Rizvi");
  await expect(page.getByRole("slider", { name: "Start of the finding, place 2 of 3", exact: true })).toBeFocused();
  await expect(page.locator('[id="finding-1-rizvi"]')).toHaveAttribute("data-picked", "");
  await expect(page.locator("[data-picked]")).toHaveCount(1);
  for (let letter = 1; letter < "Hasan".length; letter++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator(":focus")).toHaveAttribute("aria-valuetext", "Hasan Rizvi");
  // The five presses are one step, though the first changed the place's number.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("slider", { name: "Start of the finding, place 1 of 2", exact: true })).toHaveAttribute("aria-valuetext", "Rizvi");
  await page.getByRole("button", { name: "Redo", exact: true }).click();

  // Selected at page 1's place, which leaves again as page 3's edge goes back: page 3's handle keeps focus.
  await findingRows(page).getByRole("link", { name: "Rizvi", exact: true }).click();
  await expect(page.getByRole("slider", { name: "Start of the finding, place 1 of 3", exact: true })).toBeFocused();
  await page.getByRole("slider", { name: "Start of the finding, place 3 of 3", exact: true }).focus();
  for (let letter = 0; letter < "Hasan".length; letter++) await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("slider", { name: "Start of the finding, place 2 of 2", exact: true })).toBeFocused();
  for (let letter = 0; letter < "Hasan".length; letter++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator(":focus")).toHaveAttribute("aria-valuetext", "Hasan Rizvi");

  await release();
  await judge(namesPdf, await applyAndDownload(page), [{ check: "absent", values: ["Rizvi", "Hasan"] }, { check: "structure" }]);
});

test("a finding selected at its last place, which leaves it again, is selected at the last it still has, and is no longer picked", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["Rizvi", "person", labelled]]);
  // While the search for its other places is held, the mark does not spread, so only this place is marked.
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, namesPdf);
  await chooseProfile(page, []);
  await markText(page, 3, lastSurname, "Person");
  await runAuto(page, 1);
  await findingRows(page).getByRole("link", { name: "Rizvi", exact: true }).click();
  await page.keyboard.press("ArrowLeft");
  const next = findingRows(page).getByRole("button", { name: /^Next place/ });
  await next.click();
  await next.click();
  await expect(findingRows(page).first()).toContainText("3 of 3");
  // From its row, as on the page the hand mark inside the widened value is the smaller of the two, and takes the click.
  await findingRows(page).getByRole("link", { name: "Rizvi", exact: true }).click({ modifiers: ["ControlOrMeta"] });
  await expect(valuesPanel(page).getByRole("button", { name: "Merge", exact: true })).toHaveCount(1);
  await page.getByRole("slider", { name: "Start of the finding, place 3 of 3", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  // The hand mark is still at the third place, so the row still lists it.
  await expect(findingRows(page).first()).toContainText("2 of 3");
  await expect(page.locator("[data-picked]")).toHaveCount(0);
  await expect(valuesPanel(page).getByRole("button", { name: "Merge", exact: true })).toHaveCount(0);
  await release();
});

test("approving with nothing ticked hides nothing and lists the value as left visible, and a later run does not offer it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAuto(page, 1);
  await findingRows(page).first().getByRole("checkbox").uncheck();
  await approve(page, /Nothing is hidden\./);

  await expect(findingRows(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText([/1 place, left visible/]);
  expect(await storedField(page, firstProject, "rejected")).toEqual([]);
  await judge(cardPdf, await approveAndDownload(page), [{ check: "kept", values: [card, nearMiss] }, { check: "structure" }]);

  await newVersion(page);
  await runButton(page).click();
  await expect(notifications(page)).toContainText(nothingNewText);
  await expect(marks(page)).toHaveText([/1 place, left visible/]);
});

test("one checkbox ticks or unticks every finding, and shows a dash when some are ticked", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);
  const all = valuesPanel(page).getByRole("checkbox", { name: "Hide every value" });
  const ticks = findingRows(page).getByRole("checkbox");
  await expect(all).toBeChecked();

  await rowOf(page, middleCard).getByRole("checkbox").uncheck();
  await expect(all).not.toBeChecked();
  expect(await all.evaluate((box) => box instanceof HTMLInputElement && box.indeterminate)).toBe(true);
  await all.click();
  for (const tick of await ticks.all()) await expect(tick).toBeChecked();
  await all.click();
  for (const tick of await ticks.all()) await expect(tick).not.toBeChecked();
  expect(await all.evaluate((box) => box instanceof HTMLInputElement && box.indeterminate)).toBe(false);
  await expect(currentStep(page)).toContainText("0 values");
  await all.click();
  await expect(currentStep(page)).toContainText("3 values");
  await approve(page, /3 values hidden/);
  await expect(marks(page)).toHaveCount(3);
});

test("a card number after a character stored as two units and a ligature is removed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, offsetPdf);
  await chooseProfile(page, []);
  await runAuto(page, 1);

  const output = await applyAndDownload(page);
  await judge(offsetPdf, output, [{ check: "absent", values: ["4000 0000 0000 0002"] }, { check: "kept", values: ["in full"] }, { check: "structure" }]);
});

test("cards that touch and 300 cards on one page are all removed, with and without types printed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, shapesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 302);

  await judgedWithAndWithoutTypes(page, shapesPdf, [
    { check: "absent", values: [...touching, ...hundreds] },
    { check: "kept", values: [...acrossLines, "Cards on file"] },
    { check: "structure" },
  ]);
});

test("a found value that runs across a line end is removed on both lines", async ({ page }) => {
  await fakeDetection(page, acrossLineHit);
  await openApp(page);
  await openPdf(page, shapesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 1);
  await judgedWithAndWithoutTypes(page, shapesPdf, [{ check: "absent", values: [...acrossLines] }, { check: "kept", values: ["Paid with card", "on 3 May"] }, { check: "structure" }]);
  await expect(marks(page)).toHaveText([/4333 3333 3333 3339.*Payment card/]);
});

test("once an approval takes its button away, focus is on the panel's heading", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);
  await approveButton(page).focus();
  await page.keyboard.press("Enter");
  const agree = approvalDialog(page).getByRole("button", { name: "Approve" });
  await expect(agree).not.toHaveAttribute("aria-disabled", "true");
  await agree.press("Enter");
  await expect(currentStep(page)).toContainText("Approved");
  await expect(valuesPanel(page).getByRole("heading", { name: "Values" })).toBeFocused();
});
