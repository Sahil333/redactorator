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
  downloadButton,
  fixturePath,
  letterA,
  linkStandIns,
  markText,
  marks,
  notifications,
  openApp,
  openPdf,
  openStandIns,
  pickType,
  restoreButton,
  restorePasted,
  saveFile,
  setMode,
  show,
  showCleaned,
  showOriginal,
  standInRows,
  type PointBox,
} from "./app";
import { test } from "./coverage";
import { judge } from "./oracle";
import { pageText, placesOf } from "./places";

// pseudonym-line-end.pdf's five values, in page order.
const lineEnd = "pseudonym-line-end.pdf";
const LINE_END_VALUES: readonly (readonly [box: PointBox, type: string, text: string])[] = [
  [[72.0, 99.1, 167.3, 115.6], "Person", "Priya Raman-Ellis"],
  [[344.7, 99.1, 457.4, 115.6], "Person", "Theodore Blackwood"],
  [[143.4, 119.1, 261.4, 135.6], "Address", "4 Juniper Close, Hove"],
  [[159.4, 139.1, 300.3, 155.6], "Email", "t.blackwood@example.net"],
  [[317.6, 139.1, 397.7, 155.6], "Phone", "01632 960 118"],
];

// pseudonym-spellings.pdf: "Jane Roe signed the lease on 3 May." / "J. Roe paid the deposit by card." /
// "Ms Roe asked Bob Lee for a receipt." / "Call 0161 496 0123 before noon."
const spellings = "pseudonym-spellings.pdf";
const janeRoe: PointBox = [72, 79.1, 123.4, 95.6];
const jRoe: PointBox = [72, 99.1, 106.7, 115.6];
const msRoe: PointBox = [72, 119.1, 113.3, 135.6];
const phone: PointBox = [96, 139.1, 176.1, 155.6];

const HEIGHT = 792;
/** A box in the app's convention as the outside checker's region: points from the page's bottom-left corner. */
const region = ([x0, y0, x1, y1]: PointBox) => ({ page: 1, box: [x0, HEIGHT - y1, x1, HEIGHT - y0] as const });

const dialog = (page: Page) => page.getByRole("dialog", { name: "Restore" });
const frontTab = (page: Page) => page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { selected: true });
const notice = (page: Page, text: string) => notifications(page).getByText(text, { exact: true });

/** The stand-ins a reader of the PDF at `file` finds on its first page, in reading order. */
const standInsIn = (file: string) => pageText(file).match(/\b[A-Z]+_[0-9]+\b/g) ?? [];

/** Shows `file`'s pseudonymised pages, made now, and saves the file they show. */
async function downloadPseudonymised(page: Page, file: string): Promise<string> {
  await show(page, file);
  if ((await page.getByRole("banner").getByRole("button", { name: "Show original pages" }).count()) === 0) await showCleaned(page);
  return saveFile(page, () => downloadButton(page).click());
}

/** pseudonym-line-end.pdf with its five values marked in page order, and its pseudonymised file saved. */
async function lineEndPseudonymised(page: Page): Promise<string> {
  await openApp(page);
  await openPdf(page, fixturePath(`fixtures/${lineEnd}`));
  for (const [box, type] of LINE_END_VALUES) await markText(page, 1, box, type);
  await setMode(page, "Pseudonymise");
  return downloadPseudonymised(page, lineEnd);
}

/** Saves the restore result in front with `button`, and returns its file's path. */
const saveRestored = (page: Page, button: string) => saveFile(page, () => page.getByRole("banner").getByRole("button", { name: button }).click());

/** Gives the PDF at `file` to Restore, waits for its restored pages, and saves the restored PDF. */
async function restorePdf(page: Page, file: string): Promise<string> {
  await restoreButton(page).click();
  await dialog(page).getByLabel("Choose a file").setInputFiles(file);
  await expect(dialog(page)).toHaveCount(0);
  await expect(frontTab(page)).toHaveText(basename(file));
  await expect(page.getByRole("tabpanel").getByRole("img", { name: "Page 1" })).toBeVisible();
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
  expect(found).toEqual(["PERSON_1", "PERSON_2", "ADDRESS_1", "EMAIL_1", "PHONE_1"]);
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

test("round trip 2: the app's own pseudonymised PDF given to Restore reads as each original value where its stand-in was", async ({ page }) => {
  const pseudonymised = await lineEndPseudonymised(page);
  const standIns = standInsIn(pseudonymised);
  expect(standIns).toEqual(["PERSON_1", "PERSON_2", "ADDRESS_1", "EMAIL_1", "PHONE_1"]);

  const restored = await restorePdf(page, pseudonymised);

  await expect(notice(page, "Restored 5 stand-ins. This result is not saved.")).toBeVisible();
  const places = standIns.map((standIn, index) => ({ region: placeOf(pseudonymised, standIn), text: LINE_END_VALUES[index]?.[2] ?? "" }));
  await judge(pseudonymised, restored, [
    ...places.map(({ region, text }) => ({ check: "reads-as" as const, region, text })),
    { check: "absent", values: standIns },
    { check: "positions", words: [], exceptions: places.map(({ region }) => region) },
  ]);
});

test("round trip 3: a reply to document A restores to the same text after a type changed by another approval, a mark removed and made again, and a link", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, fixturePath(`fixtures/${spellings}`));
  // Approving letter-a.pdf marks "Jane Roe" as a Person in pseudonym-spellings.pdf too.
  await show(page, "letter-a.pdf");
  await markText(page, 1, janeRoe, "Person");
  await approve(page, /hides 1 place in pseudonym-spellings.pdf/);
  await show(page, spellings);
  await markText(page, 1, jRoe, "Person");
  await markText(page, 1, phone, "Phone");
  await setMode(page, "Pseudonymise");
  const documentA = await downloadPseudonymised(page, spellings);
  const [person1 = "", person2 = "", phone1 = ""] = standInsIn(documentA);
  expect([person1, person2, phone1]).toEqual(["PERSON_1", "PERSON_2", "PHONE_1"]);
  const reply = `${person1} paid ${person2}'s deposit; call ${phone1}.`;
  const before = "Jane Roe paid J. Roe's deposit; call 0161 496 0123.";
  await restorePasted(page, reply);
  await expect(page.getByRole("tabpanel").getByRole("article")).toHaveText(before);

  // CUJ 9: letter-a.pdf approved again with "Jane Roe" as an Address makes it an Address in A.
  await show(page, spellings);
  await showOriginal(page);
  await show(page, "letter-a.pdf");
  await marks(page).getByRole("button", { name: /^Change type of / }).first().click();
  await pickType(page, "Address");
  await approve(page, /./);
  // CUJ 10: "J. Roe" unmarked and marked again.
  await show(page, spellings);
  await marks(page).filter({ hasText: "J. Roe" }).getByRole("button", { name: /^Remove mark / }).click();
  await markText(page, 1, jRoe, "Person");
  // CUJ 12: "Ms Roe" marked and given PERSON_3; then "J. Roe" linked into it.
  await markText(page, 1, msRoe, "Person");
  await showCleaned(page);
  await openStandIns(page);
  await linkStandIns(page, "PERSON_3", ["PERSON_2"]);
  expect(await standInRows(page)).toEqual([
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
    ["ADDRESS_1", "Jane Roe", "Address", "2 places in 2 documents"],
    ["PERSON_3", "Ms Roe | J. Roe", "Person", "2 places in 1 document"],
  ]);
  // New files of A write the changed stand-ins.
  const changedA = await downloadPseudonymised(page, spellings);
  await judge(fixturePath(`fixtures/${spellings}`), changedA, [
    { check: "stand-in", region: region(janeRoe), standIn: "ADDRESS_1" },
    { check: "stand-in", region: region(jRoe), standIn: "PERSON_3" },
    { check: "stand-in", region: region(msRoe), standIn: "PERSON_3" },
    { check: "stand-in", region: region(phone), standIn: "PHONE_1" },
  ]);

  await restorePasted(page, reply);
  await expect(page.getByRole("tabpanel").getByRole("article")).toHaveText(before);
});

test("an older pseudonymised PDF given to Restore after a link restores the linked-away stand-in to its own value", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath(`fixtures/${spellings}`));
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, jRoe, "Person");
  await markText(page, 1, msRoe, "Person");
  await setMode(page, "Pseudonymise");
  const older = await downloadPseudonymised(page, spellings);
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
