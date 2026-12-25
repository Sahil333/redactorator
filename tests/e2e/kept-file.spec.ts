// Each tab keeps its eye, and a made file is kept and shown again without making it again, while it
// still matches what it was made from (docs/designs/pseudonyms-and-restore.md, section 8, decision
// 51). The file is held back as it is made, so a file made again shows "Making and checking…" and a
// kept one never does. Every case where the kept file must not be used ends in a file made again,
// and the spread and the link end in a download judged by the outside checker.
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  aJaneRoe,
  approve,
  dear,
  eyeButton,
  firstProject,
  fixturePath,
  inAccount,
  janeRoe,
  letterA,
  letterB,
  linkStandIns,
  markText,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  openStandIns,
  pickType,
  printTypes,
  projectFolder,
  restorePasted,
  setMode,
  show,
  showCleaned,
  showOriginal,
  spellingBoxes,
  splitOff,
  tablePdf,
  twoPagePdf,
  workingCopyName,
  type PointBox,
  READER,
  asks,
  hideAll,
  approveAndDownload,
  newVersion,
} from "./app";
import { test } from "./coverage";
import { delayApplied } from "./fakes";
import { judge, regionOf } from "./oracle";

/** How long the PDF worker holds back each file it makes; a kept file shows well before that. */
const HELD = 3000;

const spellings = fixturePath("fixtures/pseudonym-spellings.pdf");
const making = (page: Page, file: "cleaned" | "pseudonymised") =>
  notifications(page).getByRole("listitem").filter({ hasText: `Making and checking the ${file} file…` });
const checkedNotice = (page: Page) => notifications(page).getByRole("listitem").filter({ hasText: "Checked:" });
const standInAt = (box: PointBox, standIn: string) => ({ check: "stand-in" as const, region: regionOf(box), standIn });

/** Opens the app with the PDF worker holding back each file it makes, and the first of `files` in front. */
async function openHeld(page: Page, ...files: readonly string[]): Promise<void> {
  await delayApplied(page, HELD);
  await openApp(page);
  await openPdf(page, ...files);
  await show(page, basename(files[0] ?? ""));
}

/** Comes back to `file`, whose eye is on: its pages show at once from the kept file, and nothing is made. */
async function backToKept(page: Page, file: string): Promise<void> {
  await show(page, file);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: HELD - 1000 });
  await expect(making(page, "cleaned").or(making(page, "pseudonymised"))).toHaveCount(0);
}

/** Comes back to `file`, whose eye is on: its kept file no longer matches, so it is made again and then shows. */
async function backMadeAgain(page: Page, file: string, kind: "cleaned" | "pseudonymised"): Promise<void> {
  await show(page, file);
  await expect(making(page, kind)).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: HELD + 10_000 });
}

/** Turns the eye on, waits for the file to be made and saves it. */
async function madeAndSaved(page: Page, kind: "cleaned" | "pseudonymised"): Promise<string> {
  await eyeButton(page).click();
  await expect(making(page, kind)).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: HELD + 10_000 });
  return approveAndDownload(page);
}

test("each document's tab keeps its eye on in both modes, across another document, the Stand-ins tab and a restore tab, and shows its file again without making it", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);

  await show(page, "letter-a.pdf");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await backToKept(page, "one-word.pdf");

  // A new mode asks for its file at once; after that, the tabs of other kinds leave it kept.
  await setMode(page, "Pseudonymise");
  await expect(making(page, "pseudonymised")).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: HELD + 10_000 });
  await openStandIns(page);
  await backToKept(page, "one-word.pdf");
  await restorePasted(page, "PERSON_1 wrote back.");
  await backToKept(page, "one-word.pdf");
  await show(page, "letter-a.pdf");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await backToKept(page, "one-word.pdf");

  // The kept file is the file saved.
  const saved = await approveAndDownload(page);
  await expect(making(page, "pseudonymised")).toHaveCount(0);
  await judge(oneWordPdf, saved, [{ check: "absent", values: ["Jane Roe"] }, standInAt(janeRoe, "PERSON_1")]);
});

test("leaving a tab before its file shows keeps its eye on, and coming back shows the kept file", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await eyeButton(page).click();
  await expect(making(page, "cleaned")).toHaveCount(1);

  // Another document opens once the file is made, so the file is kept.
  await show(page, "letter-a.pdf");
  await expect(making(page, "cleaned")).toHaveCount(0, { timeout: HELD + 5000 });
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await backToKept(page, "one-word.pdf");
});

test("a tab that is closed forgets its eye", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA);
  await showCleaned(page);
  await page.getByRole("button", { name: "Close one-word.pdf" }).click();
  await show(page, "one-word.pdf");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("a mark added, removed or retyped is never served from the file kept before it", async ({ page }) => {
  // Each file is had by approving, three times over.
  test.slow();
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await showOriginal(page);
  await show(page, "letter-a.pdf");
  await show(page, "one-word.pdf");

  await markText(page, 1, dear, "Redacted");
  await judge(oneWordPdf, await madeAndSaved(page, "pseudonymised"), [{ check: "absent", values: ["Dear", "Jane Roe"] }, standInAt(janeRoe, "PERSON_1")]);
  // Each file is had by approving, so each change is a draft of the next version.
  await newVersion(page);

  await page.getByRole("button", { name: "Remove mark Dear on page 1" }).click();
  await judge(oneWordPdf, await madeAndSaved(page, "pseudonymised"), [{ check: "kept", values: ["Dear"] }, standInAt(janeRoe, "PERSON_1")]);
  await newVersion(page);

  await page.getByRole("complementary", { name: "Marks" }).getByRole("button", { name: "Change type of Jane Roe on page 1" }).click();
  await pickType(page, "Email");
  await judge(oneWordPdf, await madeAndSaved(page, "pseudonymised"), [{ check: "absent", values: ["Jane Roe"] }, standInAt(janeRoe, "EMAIL_1")]);
});

test("an approval of another document keeps this one's file, and Hide there makes it again", async ({ page }) => {
  await openHeld(page, letterA, letterB);
  await show(page, "letter-b.pdf");
  await showCleaned(page);

  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());

  // Nothing changed in letter-b.pdf: its file shows again as it was.
  await backToKept(page, "letter-b.pdf");
  await showOriginal(page);
  await hideAll(page);
  const saved = await madeAndSaved(page, "cleaned");
  await judge(letterB, saved, [
    { check: "absent", values: ["JANE ROE", "Jane Roe"] },
    { check: "present", text: "Monroe Street" },
  ]);
});

test("a change of appearance makes the file again", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await show(page, "letter-a.pdf");
  await printTypes(page);
  await backMadeAgain(page, "one-word.pdf", "cleaned");
});

test("a change of mode makes the file again, in the new mode", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await show(page, "letter-a.pdf");
  await setMode(page, "Pseudonymise");

  await backMadeAgain(page, "one-word.pdf", "pseudonymised");
  const saved = await approveAndDownload(page);
  await judge(oneWordPdf, saved, [{ check: "absent", values: ["Jane Roe"] }, standInAt(janeRoe, "PERSON_1")]);
});

test("a link, and a split, in the Stand-ins tab make the file again with the stand-ins as they are then", async ({ page }) => {
  // Each file is had by approving, twice over.
  test.slow();
  const { janeRoe: spelledJaneRoe, jRoe } = spellingBoxes;
  await openHeld(page, spellings, letterA);
  await markText(page, 1, spelledJaneRoe, "Person");
  await markText(page, 1, jRoe, "Person");
  await setMode(page, "Pseudonymise");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await showCleaned(page);
  await show(page, "letter-a.pdf");

  await openStandIns(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  await backMadeAgain(page, "pseudonym-spellings.pdf", "pseudonymised");
  const linked = await approveAndDownload(page);
  await judge(spellings, linked, [{ check: "absent", values: ["Jane Roe", "J. Roe"] }, standInAt(spelledJaneRoe, "PERSON_1"), standInAt(jRoe, "PERSON_1")]);

  // Approved for its download: the split goes in a draft of version 2, whose cleaned pages show.
  await newVersion(page);
  await showCleaned(page);
  await show(page, "letter-a.pdf");
  await openStandIns(page);
  await splitOff(page, "J. Roe");
  await backMadeAgain(page, "pseudonym-spellings.pdf", "pseudonymised");
  const split = await approveAndDownload(page);
  await judge(spellings, split, [{ check: "absent", values: ["Jane Roe", "J. Roe"] }, standInAt(spelledJaneRoe, "PERSON_1"), standInAt(jRoe, "PERSON_2")]);
});

test("documents prepared again make the file again", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await show(page, "letter-a.pdf");

  // Its working copy is gone, so opening it again prepares the project's documents again.
  const working = inAccount(`${await projectFolder(page, firstProject)}/.localguard/${READER}/working/${await workingCopyName(page, firstProject, "one-word.pdf")}`);
  await page.evaluate(async (path) => {
    const names = path.split("/");
    const name = names.pop() ?? "";
    let at = await navigator.storage.getDirectory();
    for (const each of names) at = await at.getDirectoryHandle(each);
    await at.removeEntry(name);
  }, working);

  // The engine may show the kept file before it finds the working copy gone; once it prepares the
  // document again, the file is made again, while the pages last shown stay.
  await show(page, "one-word.pdf");
  await expect(making(page, "cleaned")).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: HELD + 10_000 });
  await expect(making(page, "cleaned")).toHaveCount(0, { timeout: HELD + 5000 });
  const saved = await approveAndDownload(page);
  await expect(making(page, "cleaned")).toHaveCount(0);
  await judge(oneWordPdf, saved, [{ check: "absent", values: ["Jane Roe"] }]);
});

test("the files of at most four documents are kept: the oldest is made again", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA, letterB, twoPagePdf, tablePdf);
  for (const file of ["one-word.pdf", "letter-a.pdf", "letter-b.pdf", "two-pages.pdf", "table.pdf"]) {
    await show(page, file);
    await showCleaned(page);
  }
  await backToKept(page, "letter-a.pdf");
  await backMadeAgain(page, "one-word.pdf", "cleaned");
});

test("coming back to a tab whose kept file is shown again raises no new Checked notice, in both modes and across every kind of tab", async ({ page }) => {
  test.setTimeout(120_000);
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await expect(checkedNotice(page)).toHaveCount(1);

  // Opening another document puts the notice away; coming back, from any kind of tab, brings none.
  const awayAndBack = async () => {
    for (let round = 0; round < 3; round += 1) {
      await show(page, "letter-a.pdf");
      await backToKept(page, "one-word.pdf");
      await expect(checkedNotice(page)).toHaveCount(0);
    }
    await restorePasted(page, "PERSON_1 wrote back.");
    await backToKept(page, "one-word.pdf");
    await expect(checkedNotice(page)).toHaveCount(0);
  };
  await awayAndBack();

  // The Stand-ins tab is there in Pseudonymise, whose file is a new one with its own notice.
  await setMode(page, "Pseudonymise");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: HELD + 10_000 });
  await expect(checkedNotice(page)).toHaveCount(1);
  await awayAndBack();
  await openStandIns(page);
  await backToKept(page, "one-word.pdf");
  await expect(checkedNotice(page)).toHaveCount(0);
});

test("coming back to a tab whose file had to be made again raises the Checked notice", async ({ page }) => {
  await openHeld(page, oneWordPdf, letterA);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await show(page, "letter-a.pdf");
  await backToKept(page, "one-word.pdf");
  await expect(checkedNotice(page)).toHaveCount(0);

  await show(page, "letter-a.pdf");
  await printTypes(page);
  await backMadeAgain(page, "one-word.pdf", "cleaned");
  await expect(checkedNotice(page)).toHaveCount(1);
});
