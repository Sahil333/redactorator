// Round trips with no AI in the loop (docs/designs/pseudonyms-and-restore.md, Detailed
// Implementation Plan, section 5, and slice S8): the app's own pseudonymised file is the start, and
// what restore gives back is judged. A reply as text, with each change of goal G5; the pseudonymised
// PDF itself given to Restore; a reply restored after the marks and the table changed; and an older
// pseudonymised PDF restored after a link.
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  approve,
  downloadIn,
  fixturePath,
  letterA,
  lineEndValues,
  linkStandIns,
  markText,
  marks,
  notice,
  openApp,
  openPdf,
  openStandIns,
  pickType,
  restorePasted,
  restorePdfFile,
  restoreResult,
  saveFile,
  show,
  showCleaned,
  showOriginal,
  spellingBoxes,
  standInRows,
  asks,
  hideAll,
  newVersion,
  approveAndDownload,
  removeMark,
  changeType,
  review,
} from "./app";
import { test } from "./coverage";
import { judge, regionOf } from "./oracle";
import { pageText, placesOf, wordPlaces } from "./places";

const lineEndStandIns = lineEndValues.map(({ standIn }) => standIn);
// The stand-ins its pseudonymised file reads, in page order: the mark of "Theodore Blackwood" also
// marks its second place, on the last line (docs/designs/spread-in-document.md).
const lineEndRead = [...lineEndStandIns, "PERSON_2"];
const spellings = "pseudonym-spellings.pdf";
const { janeRoe, jRoe, msRoe, phone } = spellingBoxes;

/** The stand-ins a reader of the PDF at `file` finds on its first page, in reading order. */
const standInsIn = (file: string) => pageText(file).match(/\b[A-Z]+_[0-9]+\b/g) ?? [];

/** pseudonym-line-end.pdf with its five values marked in page order, and its pseudonymised file saved. */
async function lineEndPseudonymised(page: Page): Promise<string> {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/pseudonym-line-end.pdf"));
  for (const { box, type } of lineEndValues) await markText(page, 1, box, type);
  return downloadIn(page, "Pseudonymise");
}

/** Saves the restore result in front with `button`, and returns its file's path. */
const saveRestored = (page: Page, button: string) => saveFile(page, () => page.getByRole("banner").getByRole("button", { name: button }).click());

/** Gives the PDF at `file` to Restore, waits for its restored pages, and saves the restored PDF. */
async function restorePdf(page: Page, file: string): Promise<string> {
  await restorePdfFile(page, file);
  return saveRestored(page, "Download restored PDF");
}

/** Where the one place of `standIn` in the PDF at `file` is, with the room after it. */
function placeOf(file: string, standIn: string) {
  const places = placesOf(file, standIn);
  expect(places, `${standIn} is in ${basename(file)} once`).toHaveLength(1);
  const [place] = places;
  if (place === undefined) throw new Error(`${standIn} is not in ${basename(file)}`);
  return place;
}

test("round trip 1: a reply built from the pseudonymised file's stand-ins, with each change of G5, restores to the expected text", async ({ page }) => {
  const pseudonymised = await lineEndPseudonymised(page);
  const found = standInsIn(pseudonymised);
  expect(found).toEqual(lineEndRead);
  const [person1 = "", person2 = "", address = "", email = "", phoneNumber = ""] = found;

  const reply = [
    `# Summary of the letter from ${person1}`,
    "",
    // Small letters; emphasis with a backslash before the underscore.
    `${person1.toLowerCase()} confirms that the firm acts for **${person2.replace("_", "\\_")}**.`,
    // Quotes; brackets; mixed capitals.
    `The sale of "${address}" (${address.charAt(0)}${address.slice(1).toLowerCase()} in the deeds) completes in June.`,
    // Emphasis with one underscore; square brackets.
    `Write to _${email}_ or call [${phoneNumber}].`,
    // A possessive; a line break after the underscore; a line break between two letters.
    `${person2}'s signature is needed, and ${person2.replace("_", "_\n")} signs below. ${address.slice(0, 4)}\n${address.slice(4)} is the home of ${person1}.`,
    // Not this project's: a longer number, a number it never gave, and a longer code.
    "Not from this project: PERSON_10, PERSON_9 and MY_PERSON_1.",
  ].join("\n");
  await restorePasted(page, reply);

  await expect(notice(page, "Restored 11 stand-ins. This result is not saved.")).toBeVisible();
  const restored = await readFile(await saveRestored(page, "Download restored text"), "utf8");
  expect(restored).toBe(
    [
      "# Summary of the letter from Priya Raman-Ellis",
      "",
      "Priya Raman-Ellis confirms that the firm acts for **Theodore Blackwood**.",
      'The sale of "4 Juniper Close, Hove" (4 Juniper Close, Hove in the deeds) completes in June.',
      "Write to _t.blackwood@example.net_ or call [01632 960 118].",
      "Theodore Blackwood's signature is needed, and Theodore Blackwood signs below. 4 Juniper Close, Hove is the home of Priya Raman-Ellis.",
      "Not from this project: PERSON_10, PERSON_9 and MY_PERSON_1.",
    ].join("\n"),
  );
});

test("a value marked in part of a word comes back in its word, from the app's own pseudonymised PDF and from a pasted reply", async ({ page }) => {
  const file = fixturePath("fixtures/pseudonym-line-end.pdf");
  const [part] = wordPlaces(file, "Priy", true);
  if (part === undefined) throw new Error("pseudonym-line-end.pdf has changed");
  await openApp(page);
  await openPdf(page, file);
  await markText(page, part.page, part.box, "Person");
  const pseudonymised = await downloadIn(page, "Pseudonymise");
  // The stand-in is squeezed into the place of four letters, so the word's others touch it.
  expect(pageText(pseudonymised)).toContain("PERSON_1a Raman-Ellis");

  const restored = await restorePdf(page, pseudonymised);
  const region = placeOf(pseudonymised, "PERSON_1");
  await judge(pseudonymised, restored, [
    { check: "reads-as", region, text: "Priy" },
    { check: "absent", values: ["PERSON_1"] },
    { check: "positions", words: [], exceptions: [region] },
  ]);

  await restorePasted(page, "Dear PERSON_1a, PERSON_10a and PERSON_1 agree.");
  await expect(restoreResult(page)).toHaveText("Dear Priya, PERSON_10a and Priy agree.");
});

test("round trip 2: the app's own pseudonymised PDF given to Restore reads as each original value where its stand-in was", async ({ page }) => {
  const pseudonymised = await lineEndPseudonymised(page);
  expect(standInsIn(pseudonymised)).toEqual(lineEndRead);

  const restored = await restorePdf(page, pseudonymised);

  await expect(notice(page, "Restored 6 stand-ins. This result is not saved.")).toBeVisible();
  const places = lineEndValues.flatMap(({ standIn, text }) => placesOf(pseudonymised, standIn).map((region) => ({ region, text })));
  expect(places).toHaveLength(6);
  await judge(pseudonymised, restored, [
    ...places.map(({ region, text }) => ({ check: "reads-as" as const, region, text })),
    { check: "absent", values: lineEndStandIns },
    { check: "positions", words: [], exceptions: places.map(({ region }) => region) },
  ]);
});

test("round trip 3: a reply to document A restores to the same text after a type changed, a mark removed and made again, and a link", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, fixturePath(`fixtures/${spellings}`));
  // Approving letter-a.pdf asks pseudonym-spellings.pdf about "Jane Roe", and Hide marks it there as a Person.
  await show(page, "letter-a.pdf");
  await markText(page, 1, janeRoe, "Person");
  await approve(page, asks());
  await review(page, spellings);
  await hideAll(page);
  await markText(page, 1, jRoe, "Person");
  await markText(page, 1, phone, "Phone");
  const documentA = await downloadIn(page, "Pseudonymise");
  const [person1 = "", person2 = "", phone1 = ""] = standInsIn(documentA);
  expect([person1, person2, phone1]).toEqual(["PERSON_1", "PERSON_2", "PHONE_1"]);
  const reply = `${person1} paid ${person2}'s deposit; call ${phone1}.`;
  const before = "Jane Roe paid J. Roe's deposit; call 0161 496 0123.";
  await restorePasted(page, reply);
  await expect(restoreResult(page)).toHaveText(before);

  // CUJ 9: "Jane Roe" typed again as an Address, in letter-a.pdf, approved so, and in A.
  await show(page, spellings);
  await showOriginal(page);
  await show(page, "letter-a.pdf");
  await newVersion(page);
  await changeType(marks(page), /^Change type of /);
  await pickType(page, "Address");
  await approve(page, undefined);
  await show(page, spellings);
  // A was approved for its download, so its changes are a draft of version 2.
  await newVersion(page);
  await changeType(marks(page).filter({ hasText: "Jane Roe" }), /^Change type of /);
  await pickType(page, "Address");
  // CUJ 10: "J. Roe" unmarked and marked again.
  await show(page, spellings);
  await removeMark(marks(page).filter({ hasText: "J. Roe" }), /^Remove /);
  await markText(page, 1, jRoe, "Person");
  // CUJ 12: "Ms Roe" marked and given PERSON_3; then "J. Roe" linked into it.
  await markText(page, 1, msRoe, "Person");
  await showCleaned(page);
  await openStandIns(page);
  await linkStandIns(page, "PERSON_3", ["PERSON_2"]);
  // Under their types, in the types' order (docs/designs/panels-and-page.md, section 1).
  expect(await standInRows(page)).toEqual([
    ["PERSON_3", "Ms Roe | J. Roe", "Person", "2 places in 1 document"],
    ["ADDRESS_1", "Jane Roe", "Address", "2 places in 2 documents"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
  // New files of A write the changed stand-ins.
  await show(page, spellings);
  const changedA = await approveAndDownload(page);
  await judge(fixturePath(`fixtures/${spellings}`), changedA, [
    { check: "stand-in", region: regionOf(janeRoe), standIn: "ADDRESS_1" },
    { check: "stand-in", region: regionOf(jRoe), standIn: "PERSON_3" },
    { check: "stand-in", region: regionOf(msRoe), standIn: "PERSON_3" },
    { check: "stand-in", region: regionOf(phone), standIn: "PHONE_1" },
  ]);

  await restorePasted(page, reply);
  await expect(restoreResult(page)).toHaveText(before);
});

test("an older pseudonymised PDF given to Restore after a link restores the linked-away stand-in to its own value", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath(`fixtures/${spellings}`));
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, jRoe, "Person");
  await markText(page, 1, msRoe, "Person");
  const older = await downloadIn(page, "Pseudonymise");
  expect(standInsIn(older)).toEqual(["PERSON_1", "PERSON_2", "PERSON_3"]);
  await openStandIns(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe | J. Roe", "Person", "2 places in 1 document"],
    ["PERSON_3", "Ms Roe", "Person", "1 place in 1 document"],
  ]);

  const restored = await restorePdf(page, older);

  await expect(notice(page, "Restored 3 stand-ins. This result is not saved.")).toBeVisible();
  const places = [
    { region: placeOf(older, "PERSON_1"), text: "Jane Roe" },
    { region: placeOf(older, "PERSON_2"), text: "J. Roe" },
    { region: placeOf(older, "PERSON_3"), text: "Ms Roe" },
  ];
  await judge(older, restored, [
    ...places.map(({ region, text }) => ({ check: "reads-as" as const, region, text })),
    { check: "absent", values: ["PERSON_1", "PERSON_2", "PERSON_3"] },
    { check: "positions", words: [], exceptions: places.map(({ region }) => region) },
  ]);
});
