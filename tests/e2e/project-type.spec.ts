// The project's type wins (docs/designs/text-documents.md, section 6): a value another document
// hides is found in the type it has there, so both files write one stand-in. A type picked by hand
// holds, and an approval elsewhere changes the list and the preview of a review that is open.
import { copyFile, mkdtemp } from "node:fs/promises";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  aJaneRoe,
  approve,
  approveAndDownload,
  asks,
  changeType,
  dear,
  eyeButton,
  firstProject,
  fixturePath,
  janeRoe,
  letterA,
  markText,
  newVersion,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  openStandIns,
  pickType,
  saved,
  setMode,
  show,
  showCleaned,
  showOriginal,
  standInRows,
  storeUnderOlderReader,
  valueRows,
  type PointBox,
} from "./app";
import { chooseProfile, findingOf, findingRows, labelled, preparedHits, runAuto, saysReason, type Prepared } from "./auto";
import { test } from "./coverage";
import { delayApplied, fakeDetection } from "./fakes";
import { judge, regionOf } from "./oracle";

// auto-card.pdf (tests/oracle/README.md): its card number, in 12 pt Helvetica.
const cardPdf = fixturePath("fixtures/auto-card.pdf");
const card = "4111 1111 1111 1111";
const cardBox: PointBox = [145.4, 109.1, 262.2, 125.6];

const jane: readonly Prepared[] = [["Jane Roe", "person", labelled]];

const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
const foundType = async (page: Page, text: string) => (await findingOf(findingRows(page).filter({ hasText: text }))).identifier;
const standInAt = (box: PointBox, standIn: string) => ({ check: "stand-in" as const, region: regionOf(box), standIn });

/** Opens letter-a.pdf and one-word.pdf, which both say "Jane Roe", with Auto finding it as a Person. */
async function openJane(page: Page): Promise<void> {
  await fakeDetection(page, preparedHits, jane);
  await openApp(page);
  await openPdf(page, letterA, oneWordPdf);
  await chooseProfile(page, []);
}

/** Marks "Jane Roe" in letter-a.pdf as `type`, and approves it. */
async function approveJaneInA(page: Page, type: string, headsUp: RegExp | undefined): Promise<void> {
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, type);
  await approve(page, headsUp);
}

test("a number hidden as Tax ID in one PDF, and found as a payment card in another, is listed as Tax ID and written with the same stand-in", async ({ page }) => {
  const copy = join(await mkdtemp(join(tmpdir(), "project-type-")), "card-copy.pdf");
  await copyFile(cardPdf, copy);
  await openApp(page);
  await openPdf(page, cardPdf, copy);
  await chooseProfile(page, []);
  await show(page, basename(cardPdf));
  await markText(page, 1, cardBox, "Tax ID");
  await approve(page, asks());
  await setMode(page, "Pseudonymise");
  const first = await approveAndDownload(page);

  await show(page, "card-copy.pdf");
  await runAuto(page);
  await expect(findingRows(page)).toHaveCount(1);
  expect(await foundType(page, card)).toBe("tax-id");
  await saysReason(page, card, "Type from another document");
  const second = await approveAndDownload(page);

  for (const [source, output] of [[cardPdf, first], [copy, second]] as const) await judge(source, output, [{ check: "absent", values: [card] }, standInAt(cardBox, "TAXID_1")]);
});

test("a type picked by hand holds: after undo and redo, and once the value is approved elsewhere in another type", async ({ page }) => {
  await openJane(page);
  await approveJaneInA(page, "Company", asks());
  await show(page, "one-word.pdf");
  await runAuto(page);
  const type = () => foundType(page, "Jane Roe");
  await expect.poll(type).toBe("company");

  await changeType(findingRows(page), /^Change type of Jane Roe/);
  await pickType(page, "Email");
  await expect.poll(type).toBe("email");
  await saysReason(page, "Jane Roe", "Chosen by user");
  await undoButton(page).click();
  await expect.poll(type).toBe("company");
  await redoButton(page).click();
  await expect.poll(type).toBe("email");

  await show(page, "letter-a.pdf");
  await newVersion(page);
  await changeType(page, /^Change type of Jane Roe/);
  await pickType(page, "Address");
  await approve(page, undefined);
  await show(page, "one-word.pdf");
  await expect.poll(type).toBe("email");
  // What it goes back to is the type of the last approval.
  await undoButton(page).click();
  await expect.poll(type).toBe("address");
  await redoButton(page).click();

  await setMode(page, "Pseudonymise");
  await judge(oneWordPdf, await approveAndDownload(page), [{ check: "absent", values: ["Jane Roe"] }, standInAt(janeRoe, "EMAIL_1")]);
});

test("a name hidden as Redacted in one document is Redacted where Auto finds it in another, and gets no stand-in", async ({ page }) => {
  await openJane(page);
  await approveJaneInA(page, "Redacted", asks());
  await show(page, "one-word.pdf");
  await runAuto(page);
  await expect.poll(() => foundType(page, "Jane Roe")).toBe("other");

  // A second value, so that the file has a stand-in to give.
  await markText(page, 1, dear, "Company");
  await setMode(page, "Pseudonymise");
  await judge(oneWordPdf, await approveAndDownload(page), [{ check: "absent", values: ["Jane Roe", "Dear"] }, standInAt(dear, "COMPANY_1")]);
  await openStandIns(page);
  expect((await standInRows(page)).map(([standIn]) => standIn)).toEqual(["COMPANY_1"]);
});

test("approving one document changes the list and the preview of another whose review is open, and what is approved is what its list shows", async ({ page }) => {
  test.slow();
  // Held back, so that a preview made again shows that it is, and one kept shows at once.
  await delayApplied(page, 3000);
  await openJane(page);
  await show(page, "one-word.pdf");
  await runAuto(page);
  await expect.poll(() => foundType(page, "Jane Roe")).toBe("person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);

  await approveJaneInA(page, "Company", undefined);

  await show(page, "one-word.pdf");
  await expect(notifications(page).getByRole("listitem").filter({ hasText: "Making and checking the pseudonymised file…" })).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  await openStandIns(page);
  // The first preview's stand-in stays given; the new one is the value's now.
  expect((await standInRows(page)).map(([standIn, spellings]) => [standIn, spellings])).toContainEqual(["COMPANY_1", "Jane Roe"]);
  await show(page, "one-word.pdf");
  await showOriginal(page);
  await expect.poll(() => foundType(page, "Jane Roe")).toBe("company");

  await judge(oneWordPdf, await approveAndDownload(page), [{ check: "absent", values: ["Jane Roe"] }, standInAt(janeRoe, "COMPANY_1")]);
});

test("an update of the app settles an open review in the type the value has in the other document", async ({ page }) => {
  await openJane(page);
  await approveJaneInA(page, "Company", asks());
  await show(page, "one-word.pdf");
  await runAuto(page);
  await expect.poll(() => foundType(page, "Jane Roe")).toBe("company");
  await saved(page);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();

  await show(page, "one-word.pdf");
  await expect(valueRows(page)).toHaveCount(1);
  await expect(findingRows(page)).toHaveCount(0);
  await setMode(page, "Pseudonymise");
  await judge(oneWordPdf, await approveAndDownload(page), [{ check: "absent", values: ["Jane Roe"] }, standInAt(janeRoe, "COMPANY_1")]);
});
