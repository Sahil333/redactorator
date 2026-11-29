// A finding's identifier can be another of its candidates, and its edges can be moved: a shorter
// span applies at every place, a longer one where the wider text is present; findings whose values
// become equal are one. Every change is stored (docs/designs/auto-mode.md, slice R3). The downloads
// are judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import { applyAndDownload, documentId, firstProject, fixturePath, marks, openApp, openPdf, printTypes, projectFolder, saved, storedJson, toScreen } from "./app";
import { chooseProfile, findingOf, findingRows, findingsPanel, runButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection, type DetectionWorkerScope } from "./fakes";
import { judge } from "./oracle";

const edgesPdf = fixturePath("fixtures/auto-edges.pdf");

// auto-edges.pdf (tests/oracle/README.md): "7788 2211" after "Acct No." twice and after "Ref" once;
// "4471-2290-5531" and "4471 2290 5531", one value; and "4471.2290", which is that value's first eight digits.
const account = "7788 2211";
const member = ["4471-2290-5531", "4471 2290 5531"] as const;
const shortMember = "4471.2290";

type Evidence = { readonly kind: "checksum" | "format"; readonly level: "checked" | "format" } | { readonly kind: "label"; readonly level: "labelled"; readonly label: string };
/** A value to find at each place it is written, as `identifier`. */
type Prepared = readonly [value: string, identifier: string, evidence: Evidence];

const checked: Evidence = { kind: "checksum", level: "checked" };
const labelled: Evidence = { kind: "label", level: "labelled", label: "Acct" };

/** A detection worker that answers each page with a hit at every place each prepared value is written. */
function preparedHits(scope: DetectionWorkerScope, acted: () => void, prepared: readonly Prepared[]) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    acted();
    const text = data.chars.join("");
    const hits = prepared.flatMap(([value, identifier, evidence]) => {
      const found = [];
      for (let start = text.indexOf(value); start !== -1; start = text.indexOf(value, start + 1)) {
        found.push({ page: data.page, start, end: start + value.length, text: value, identifier, evidence: [evidence], rule: "prepared", recognizer: "prepared" });
      }
      return found;
    });
    scope.postMessage({ type: "hits", run: data.run, page: data.page, hits, errors: 0 });
  });
}

const rowOf = (page: Page, text: string): Locator => findingRows(page).filter({ has: page.getByRole("link", { name: text, exact: true }) });

const confirmButton = (page: Page): Locator => findingsPanel(page).getByRole("button", { name: /^Mark / });

const picker = (row: Locator): Locator => row.getByRole("combobox");

/** The edge handle `edge` at the `place`th of the selected finding's `of` places. */
const handle = (page: Page, edge: "Start" | "End", place: number, of: number): Locator =>
  page.getByRole("slider", { name: `${edge} of the found value, place ${place} of ${of}`, exact: true });

/** The text each place of the selected finding would remove, as its start handles tell a screen reader. */
const spanTexts = (page: Page): Promise<(string | null)[]> =>
  page.getByRole("slider", { name: /^Start of the found value/ }).evaluateAll((handles) => handles.map((each) => each.getAttribute("aria-valuetext")));

async function runAuto(page: Page, rows: number): Promise<void> {
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(rows);
}

/** Opens auto-edges.pdf with the detection worker answering with `prepared`, and runs Auto mode. */
async function reviewOf(page: Page, prepared: readonly Prepared[], rows: number): Promise<void> {
  await fakeDetection(page, preparedHits, prepared);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await runAuto(page, rows);
}

/** Selects the found value written `text` at its first place, which shows its edge handles and puts focus on the first. */
async function select(page: Page, text: string, places: number): Promise<void> {
  await rowOf(page, text).getByRole("link", { name: text, exact: true }).click();
  await expect(handle(page, "Start", 1, places)).toBeFocused();
}

/** Lengthens the account number at its first place over "No. " in front of it, from the keyboard. */
async function lengthenAccount(page: Page): Promise<void> {
  await select(page, account, 3);
  // Left from "7" passes the space and the dot, which are joiners, and takes "o", then "N".
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(handle(page, "Start", 1, 3)).toHaveAttribute("aria-valuetext", `No. ${account}`);
}

/** Shortens the member number's end from the keyboard, four letters back, so it ends after "2290" at both its places. */
async function shortenMember(page: Page): Promise<void> {
  await select(page, member[0], 2);
  await handle(page, "End", 1, 2).focus();
  for (let press = 0; press < 4; press++) await page.keyboard.press("ArrowLeft");
}

async function confirmFindings(page: Page, title: string): Promise<void> {
  await confirmButton(page).click();
  await page.getByRole("dialog", { name: title }).getByRole("button", { name: "Confirm" }).click();
  await expect(findingsPanel(page)).toHaveCount(0);
}

const field = (json: unknown, name: string): unknown => (typeof json === "object" && json !== null ? Reflect.get(json, name) : undefined);

test("the identifier picker lists the candidates as strong as the default, then the others; the mark carries the one chosen", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", labelled], [account, "in-bank-account", labelled], [account, "phone", { kind: "format", level: "format" }]], 1);
  const row = rowOf(page, account);
  expect(await findingOf(row)).toEqual({ text: account, identifier: "us-bank-account", places: 3 });
  await expect(picker(row)).toHaveAccessibleName(`Type of ${account}`);
  await expect(picker(row).locator("option")).toHaveText(["Bank account number (US)", "Bank account number (India)", "Phone"]);
  await expect(picker(row).locator("optgroup")).toHaveAttribute("label", "Other possible types (1)");
  await expect(picker(row).locator("optgroup option")).toHaveText(["Phone"]);

  await picker(row).selectOption({ label: "Bank account number (India)" });
  await expect(row).toHaveAttribute("data-identifier", "in-bank-account");
  await expect(row).toContainText("next to the label Acct");
  await confirmFindings(page, "Mark 1 value for removal?");

  await expect(marks(page)).toHaveText([new RegExp(`^${account}Bank account number \\(India\\) · 3 places`)]);
});

test("a value found once has no picker", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked]], 1);
  await expect(picker(rowOf(page, account))).toHaveCount(0);
  await expect(rowOf(page, account)).toContainText("Bank account number (US)");
});

test("a lengthened edge marks the wider text where it is present, and the value as found elsewhere: wider in 2 of 3 places", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked]], 1);
  await lengthenAccount(page);

  await expect(findingsPanel(page)).toContainText("Wider in 2 of 3 places.");
  expect(await spanTexts(page)).toEqual([`No. ${account}`, `No. ${account}`, account]);
  await confirmFindings(page, "Mark 1 value for removal?");

  // The marks panel lists a value's marks as one row.
  await expect(marks(page)).toHaveText([new RegExp(`^No. ${account}.* · 2 places`), new RegExp(`^${account}Bank account number \\(US\\) · page 1`)]);
});

test("a shortened edge, dragged with the pointer, applies at every place; a later run offers the whole value again, ticked", async ({ page }) => {
  await reviewOf(page, [[member[0], "us-bank-account", checked], [member[1], "us-bank-account", checked]], 1);
  await select(page, member[0], 2);
  // "Member 4471-2290-5531 since 2019" is at x 72, y 610, in 12 pt Helvetica: the "0" ending "2290" runs from x 170.0 to 176.7.
  const end = handle(page, "End", 1, 2);
  const to = await toScreen(page, 1, 174, 178);
  const from = await end.boundingBox();
  if (from === null) throw new Error("The end handle is not on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();

  expect(await spanTexts(page)).toEqual(["4471-2290", "4471 2290"]);
  await expect(findingsPanel(page)).not.toContainText("Wider in");
  // From the keyboard the end passes the dash between digits, and comes back.
  await end.focus();
  await page.keyboard.press("ArrowRight");
  await expect(end).toHaveAttribute("aria-valuetext", "4471-2290-5");
  await page.keyboard.press("ArrowLeft");
  await expect(end).toHaveAttribute("aria-valuetext", "4471-2290");
  await confirmFindings(page, "Mark 1 value for removal?");
  await expect(marks(page)).toHaveText([/^4471-2290.* · 2 places/]);

  await runAuto(page, 1);
  expect(await findingOf(findingRows(page).first())).toEqual({ text: member[0], identifier: "us-bank-account", places: 2 });
  await expect(findingRows(page).first().getByRole("checkbox")).toBeChecked();
});

test("two findings whose values become equal are one, ticked if either was, and unticking it unticks all of it", async ({ page }) => {
  await reviewOf(page, [[member[0], "us-bank-account", checked], [member[1], "us-bank-account", checked], [shortMember, "us-bank-account", checked]], 2);
  await rowOf(page, shortMember).getByRole("checkbox").uncheck();
  // Four letters back from the end, past "5531", "4471-2290-" reads as "4471.2290" does.
  await shortenMember(page);

  await expect(findingRows(page)).toHaveCount(1);
  const row = findingRows(page).first();
  expect(await findingOf(row)).toEqual({ text: "4471-2290", identifier: "us-bank-account", places: 3 });
  await expect(row.getByRole("checkbox")).toBeChecked();
  await row.getByRole("checkbox").uncheck();
  await expect(row.getByRole("checkbox")).not.toBeChecked();
  await row.getByRole("checkbox").check();
  await confirmFindings(page, "Mark 1 value for removal?");

  await expect(marks(page)).toHaveText([/^4471-2290.* · 3 places/]);
});

test("a chosen candidate and a moved edge are stored: a reload shows both, and runs nothing", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked], [account, "phone", { kind: "format", level: "format" }]], 1);
  await picker(rowOf(page, account)).selectOption({ label: "Phone" });
  await lengthenAccount(page);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-edges.pdf");
  const findings = `${await projectFolder(page, firstProject)}/.redactorator/pdf-3/findings/${document}`;
  const run = field(await storedJson(page, `${findings}.run.json`), "run");
  expect(field(await storedJson(page, `${findings}.state.json`), "changes")).toEqual({ "77882211": { candidate: "phone", edge: "no. 77882211" } });

  await page.reload();
  // The row reads as its first place's span does.
  const row = rowOf(page, `No. ${account}`);
  await expect(row).toHaveAttribute("data-identifier", "phone");
  await expect(findingsPanel(page)).toContainText("Wider in 2 of 3 places.");
  await select(page, `No. ${account}`, 3);
  expect(await spanTexts(page)).toEqual([`No. ${account}`, `No. ${account}`, account]);
  expect(field(await storedJson(page, `${findings}.run.json`), "run")).toEqual(run);
  await expect(marks(page)).toHaveCount(0);
});

test("the download of a lengthened and a shortened value passes the outside checker, with and without types printed", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked], [member[0], "us-bank-account", checked], [member[1], "us-bank-account", checked]], 2);
  await lengthenAccount(page);
  await shortenMember(page);
  expect(await spanTexts(page)).toEqual(["4471-2290", "4471 2290"]);
  await confirmFindings(page, "Mark 2 values for removal?");

  // The wider text is gone from its two places, the value as found from the third; only the shortened part of the other is gone.
  const checks = [
    { check: "absent", values: ["No.", account, "4471-2290", "4471 2290"] },
    { check: "kept", values: ["Acct", "opened", "closed", "Ref", "held", "5531", shortMember] },
    { check: "structure" },
  ] as const;
  await judge(edgesPdf, await applyAndDownload(page), checks);
  await page.getByRole("button", { name: "Back to editing" }).click();
  await printTypes(page);
  await judge(edgesPdf, await applyAndDownload(page), checks);
});
