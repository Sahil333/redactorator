// A pseudonymised PDF, made by the real app and judged by the outside checker
// (docs/designs/pseudonyms-and-restore.md, slice S3): CUJs 1, 3, 4, 5, 13, 18, 20, 21 and 23, decision 56, the first
// half of CUJ 17, and the tests' half of CUJ 22. Every file made here is judged with `absent`, `order`,
// `stand-in` and `positions`.
import { copyFileSync, mkdirSync } from "node:fs";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import { errorText } from "../../app/errors";
import type { CheckCode } from "../../engine/model/check";
import readingPage from "../../fixtures/reading-page.json" with { type: "json" };
import {
  approve,
  downloadButton,
  downloadIn,
  drawBox,
  expectFound,
  eyeButton,
  firstProject,
  fixturePath,
  markText,
  modeButton,
  openApp,
  openPdf,
  projectFolder,
  saved,
  saveFile,
  setMode,
  show,
  showOriginal,
  storedJson,
  storedText,
  warnedPlaces,
  type PointBox,
  READER,
  asks,
  hideAll,
} from "./app";
import { test } from "./coverage";
import { failWrites, restoreWrites } from "./fakes";
import { openFixture } from "./leakVectors";
import { judge, regionOf } from "./oracle";

const standInAt = (pageNumber: number, box: PointBox, standIn: string) => ({ check: "stand-in" as const, region: regionOf(box, pageNumber), standIn });
const orderOf = (standIn: string, before: string, after: string, page = 1) => ({ check: "order" as const, page, standIn, places: [{ before, after }] });

// pseudonym-two-values.pdf: "Please call Jane Roe 0161 496 0123 before noon today."
const twoValues = fixturePath("fixtures/pseudonym-two-values.pdf");
const janeRoe: PointBox = [133.4, 79.1, 184.7, 95.6];
const phone: PointBox = [188.1, 79.1, 268.1, 95.6];

test("CUJ 1: each marked value is written as its stand-in, as ordinary text where it was, with no box", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, phone, "Phone");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(twoValues, output, [
    { check: "structure" },
    { check: "metadata" },
    { check: "absent", values: ["Jane Roe", "0161 496 0123"] },
    orderOf("PERSON_1", "Please call ", " PHONE_1"),
    orderOf("PHONE_1", "PERSON_1 ", " before noon today."),
    standInAt(1, janeRoe, "PERSON_1"),
    standInAt(1, phone, "PHONE_1"),
    { check: "positions", words: ["Jane Roe", "0161 496 0123"] },
  ]);
});

test("CUJ 4: a mark of the type Redacted and a drawn box are removed and boxed in Pseudonymise as in Redact", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Redacted");
  await drawBox(page, 1, [186, 77, 270, 98], "Signature");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(twoValues, output, [
    { check: "structure" },
    { check: "absent", values: ["Jane Roe", "0161 496 0123"] },
    { check: "covered", word: "Jane Roe" },
    { check: "covered", word: "0161 496 0123" },
  ]);
});

test("CUJ 3: the same value marked in two documents is written with the same stand-in in both", async ({ page }) => {
  const [first, second] = [fixturePath("fixtures/pseudonym-overlap-h-1.pdf"), fixturePath("fixtures/pseudonym-overlap-h-2.pdf")];
  await openApp(page);
  await openPdf(page, first, second);
  await show(page, "pseudonym-overlap-h-1.pdf");
  await markText(page, 1, [136, 79.1, 268.1, 95.6], "Person");
  await approve(page, asks("pseudonym-overlap-h-2.pdf"));
  await show(page, "pseudonym-overlap-h-2.pdf");
  await hideAll(page);
  await show(page, "pseudonym-overlap-h-1.pdf");
  await setMode(page, "Pseudonymise");
  const firstOutput = await downloadIn(page, "Pseudonymise");
  await show(page, "pseudonym-overlap-h-2.pdf");
  const secondOutput = await downloadIn(page, "Pseudonymise");
  await judge(first, firstOutput, [{ check: "absent", values: ["Ottilie Fairbanks-Rhodes"] }, orderOf("PERSON_1", "The trustee ", " agreed."), standInAt(1, [136, 79.1, 268.1, 95.6], "PERSON_1")]);
  await judge(second, secondOutput, [{ check: "absent", values: ["Ottilie Fairbanks-Rhodes"] }, orderOf("PERSON_1", "", " wrote again in May."), standInAt(1, [72, 79.1, 204, 95.6], "PERSON_1")]);
});

test("CUJ 5: a name marked inside an email address gives the email's stand-in only", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-overlap-i.pdf");
  await openApp(page);
  await openPdf(page, fixture);
  await markText(page, 1, [116.7, 79.1, 243.6, 95.6], "Email");
  await markText(page, 1, [116.7, 79.1, 160, 95.6], "Person");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(fixture, output, [
    { check: "absent", values: ["jane.roe@example.com", "jane.roe"] },
    orderOf("EMAIL_1", "Write to ", " for help."),
    standInAt(1, [116.7, 79.1, 243.6, 95.6], "EMAIL_1"),
    { check: "positions", words: ["jane.roe@example.com"] },
  ]);
});

// The scan's hidden text is another program's layer, which preparation deletes; with OCR on, the
// fake engine reads the scan's words, and the name is marked on our layer
// (docs/designs/ocr-and-images.md, T7).
test("CUJ 13: on a scan, the picture under a hidden name is blanked and the stand-in written visibly over it", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-image-invisible.pdf");
  const name: PointBox = [140, 79.1, 280.8, 95.6];
  // The padded region of the name's two words as our reading boxes them, the scan's dark bars: blank
  // once it is written (docs/designs/ocr-and-images.md, T26).
  const padded: PointBox = [137.94, 82.76, 282.86, 92.84];
  await openFixture(page, "fixtures/pseudonym-image-invisible.pdf");
  await markText(page, 1, name, "Person");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(fixture, output, [
    { check: "absent", values: ["Gwendolyn Ashworth-Pike"] },
    orderOf("PERSON_1", "Scanned for ", " on 3 May."),
    standInAt(1, name, "PERSON_1"),
    { check: "pixels", region: regionOf(padded).box },
  ]);
});

test("CUJ 21: punctuation at a mark's end stays in the file after the stand-in, and a bracket whose partner is inside the value goes with it", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-punctuation.pdf");
  await openApp(page);
  await openPdf(page, fixture);
  await markText(page, 1, [207.4, 79.1, 262.1, 95.6], "Person");
  await markText(page, 1, [96, 99.1, 178, 115.6], "Phone");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(fixture, output, [
    { check: "absent", values: ["Jane Roe", "(555) 123-4567"] },
    orderOf("PERSON_1", "signed by ", ", on 3 May."),
    orderOf("PHONE_1", "Call ", " after noon."),
    standInAt(1, [207.4, 79.1, 258.6, 95.6], "PERSON_1"),
    standInAt(1, [96, 99.1, 178, 115.6], "PHONE_1"),
    { check: "present", text: "," },
  ]);
  const table = await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`);
  expect(table).toMatchObject({ given: [{ standIn: "PERSON_1", text: "Jane Roe" }, { standIn: "PHONE_1", text: "(555) 123-4567" }] });
});

// pseudonym-brackets.pdf, a line for each case of decision 56: "Ring (555) 123-4567, or write." /
// "Deliver to 12 High Street (rear), Leeds." / "Witness (Jane Roe) signed; Jane Roe paid." /
// "Fax [(555) 987-6543] only." / "Ref (Ext 12 open."
const brackets = fixturePath("fixtures/pseudonym-brackets.pdf");
const bracketsLine = (line: number, x0: number, x1: number): PointBox => [x0, 79.1 + 20 * line, x1, 95.6 + 20 * line];
const ringPhone = bracketsLine(0, 100, 182.1);

test("decision 56: a bracket at a mark's end stays in the value when its partner is inside it; a pair around the whole value, and other end punctuation, stay in the file", async ({ page }) => {
  await openApp(page);
  await openPdf(page, brackets);
  await markText(page, 1, bracketsLine(0, 100, 185.4), "Phone");
  await markText(page, 1, bracketsLine(1, 126, 238.7), "Address");
  await markText(page, 1, bracketsLine(2, 118, 177.4), "Person");
  await markText(page, 1, bracketsLine(2, 222.7, 274.1), "Person");
  await markText(page, 1, bracketsLine(3, 95.3, 184.1), "Phone");
  await markText(page, 1, bracketsLine(4, 94, 132), "Phone");
  const output = await downloadIn(page, "Pseudonymise");
  const values: [PointBox, string][] = [
    [ringPhone, "PHONE_1"],
    [bracketsLine(1, 126, 235.4), "ADDRESS_1"],
    [bracketsLine(2, 122, 173.4), "PERSON_1"],
    [bracketsLine(2, 222.7, 274.1), "PERSON_1"],
    [bracketsLine(3, 98.7, 180.7), "PHONE_2"],
    [bracketsLine(4, 98, 132), "PHONE_3"],
  ];
  await judge(brackets, output, [
    { check: "absent", values: ["(555) 123-4567", "12 High Street (rear)", "Jane Roe", "(555) 987-6543", "Ext 12"] },
    orderOf("PHONE_1", "Ring ", ", or write."),
    orderOf("ADDRESS_1", "Deliver to ", ", Leeds."),
    { check: "order", page: 1, standIn: "PERSON_1", places: [{ before: "Witness (", after: ") signed; " }, { before: "signed; ", after: " paid." }] },
    orderOf("PHONE_2", "Fax [", "] only."),
    orderOf("PHONE_3", "Ref (", " open."),
    ...values.map(([box, standIn]) => standInAt(1, box, standIn)),
    { check: "positions", words: [], exceptions: values.map(([box]) => regionOf(box)) },
  ]);
  const table = await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`);
  expect(table).toMatchObject({
    given: [
      { standIn: "PHONE_1", text: "(555) 123-4567" },
      { standIn: "ADDRESS_1", text: "12 High Street (rear)" },
      { standIn: "PERSON_1", text: "Jane Roe" },
      { standIn: "PHONE_2", text: "(555) 987-6543" },
      { standIn: "PHONE_3", text: "Ext 12" },
    ],
  });
});

test("decision 56: a value with a bracket at its end is hidden across documents with its bracket, in Redact and in Pseudonymise", async ({ page }) => {
  const other = fixturePath("fixtures/pseudonym-punctuation.pdf");
  await openApp(page);
  await openPdf(page, brackets, other);
  await show(page, "pseudonym-brackets.pdf");
  await markText(page, 1, bracketsLine(0, 100, 185.4), "Phone");
  await approve(page, asks("pseudonym-punctuation.pdf"));
  await show(page, "pseudonym-punctuation.pdf");
  await hideAll(page);
  // The mark Hide made covers the opening bracket, so Redact deletes it with the rest of the value.
  const redacted = await downloadIn(page, "Redact");
  await judge(other, redacted, [{ check: "absent", values: ["(555) 123-4567"] }, { check: "covered", word: "(555) 123-4567" }]);
  await showOriginal(page);
  const pseudonymised = await downloadIn(page, "Pseudonymise");
  await judge(other, pseudonymised, [
    { check: "absent", values: ["(555) 123-4567"] },
    orderOf("PHONE_1", "Call ", " after noon."),
    standInAt(1, [96, 99.1, 178, 115.6], "PHONE_1"),
  ]);
  await showOriginal(page);
  await show(page, "pseudonym-brackets.pdf");
  const own = await downloadIn(page, "Pseudonymise");
  await judge(brackets, own, [orderOf("PHONE_1", "Ring ", ", or write."), standInAt(1, ringPhone, "PHONE_1")]);
});

test("CUJ 17: setting the switch changes nothing; the first pseudonymised file gives every document's values stand-ins, in order, and saves them", async ({ page }) => {
  const files = ["pseudonym-two-values.pdf", "pseudonym-short-value.pdf", "pseudonym-rise.pdf"];
  await openApp(page);
  await openPdf(page, ...files.map((file) => fixturePath(`fixtures/${file}`)));
  await show(page, "pseudonym-rise.pdf");
  await markText(page, 1, [128.7, 76.1, 244.1, 92.6], "Person");
  await show(page, "pseudonym-short-value.pdf");
  // Narrower than it is tall, so the drag goes along it only when the box is kept low.
  await markText(page, 1, [127.7, 83, 142.7, 92], "Person");
  await show(page, "pseudonym-two-values.pdf");
  await markText(page, 1, phone, "Phone");
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  const folder = await projectFolder(page, firstProject);
  const before = await storedText(page, `${folder}/.localguard/${READER}/project.json`);

  await setMode(page, "Pseudonymise");
  await saved(page);
  expect(await storedText(page, `${folder}/.localguard/${READER}/project.json`)).toBe(before);
  expect(await storedText(page, `${folder}/.localguard/stand-ins.json`)).toBeUndefined();

  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  // Documents as the project lists them (by name), then pages, then the place on the page.
  await expect
    .poll(async () => JSON.stringify(await storedText(page, `${folder}/.localguard/stand-ins.json`)))
    .toContain("PERSON_3");
  expect(await storedJson(page, `${folder}/.localguard/stand-ins.json`)).toMatchObject({
    given: [
      { standIn: "PERSON_1", text: "Augustina Pemberton" },
      { standIn: "PERSON_2", text: "Al" },
      { standIn: "PERSON_3", text: "Jane Roe" },
      { standIn: "PHONE_1", text: "0161 496 0123" },
    ],
  });
});

test("CUJ 18: when the table cannot be saved, no pseudonymised file is shown, also when no stand-in is new", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  await setMode(page, "Pseudonymise");
  await failWrites(page);
  await eyeButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(errorText({ code: "save-failed" }) ?? "");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");

  // Once saved, the same file is shown; then with nothing new to give, a failed save still stops it.
  await restoreWrites(page);
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await eyeButton(page).click();
  await setMode(page, "Redact");
  await failWrites(page);
  await markText(page, 1, phone, "Redacted");
  await setMode(page, "Pseudonymise");
  await eyeButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(errorText({ code: "save-failed" }) ?? "");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("CUJ 20: a name drawn as shapes under its hidden text gives out the pseudonymised file with a warning of its own reason, and shows where", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-drawn-name.pdf");
  await openApp(page);
  await openPdf(page, fixture);
  await markText(page, 1, [150, 79.1, 240.7, 95.6], "Person");
  await setMode(page, "Pseudonymise");
  await eyeButton(page).click();
  if (await expectFound(page, "drawing-under-value", 1, "Pseudonymise")) {
    await expect(warnedPlaces(page, 1)).toHaveCount(1);
    const output = await saveFile(page, () => downloadButton(page).click());
    expect(basename(output)).toBe("pseudonym-drawn-name-pseudonymised-preview.pdf");
    await showOriginal(page);
  }
  // Redact judges the same drawing by its own rule: the name's box covers part of it. Its file's warning takes the place of the last.
  await setMode(page, "Redact");
  await eyeButton(page).click();
  await expectFound(page, "partly-covered-drawing", 1, "Redact");
  await expect(page.getByRole("alert")).toHaveCount(1);
});

test("a drawn box that holds the whole drawn name, its curve's reach included, makes the file in Pseudonymise with the name still marked", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-drawn-name.pdf");
  await openApp(page);
  await openPdf(page, fixture);
  await markText(page, 1, [150, 79.1, 240.7, 95.6], "Person");
  // The curve's bounds, with its control points and half its stroke, run over x 149.5-296.5, y 67.5-102.5.
  const box: PointBox = [135, 55, 311, 115];
  await drawBox(page, 1, box, "Signature");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(fixture, output, [
    { check: "structure" },
    { check: "absent", values: ["Konstantin Avery"] },
    { check: "covered", word: "Konstantin Avery" },
    { check: "drawings", boxes: [regionOf(box)] },
  ]);
});

test("a shading painted through a clipping path elsewhere on the page gives no warning for a name clear of it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/pseudonym-gradient-tab.pdf"));
  // "Cordelia Ravenscroft", 150 points above the tab the shading is painted through.
  await markText(page, 1, [133.4, 79.1, 245.4, 95.6], "Person");
  await setMode(page, "Pseudonymise");
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(warnedPlaces(page, 1)).toHaveCount(0);
});

test("a value on a line turned half a turn is deleted, and nothing else on the page moves", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-rotated.pdf");
  // "Copied to Dorothea Vanstone", drawn upside down.
  const name: PointBox = [241.9, 388.4, 345.3, 404.9];
  await openApp(page);
  await openPdf(page, fixture);
  await markText(page, 1, name, "Person");
  const output = await downloadIn(page, "Pseudonymise");
  // No `order` check: PDFium reads a stand-in on a half-turned line before the line's first words,
  // while pypdf reads it in place. The owner accepted that risk on 3 December 2026.
  await judge(fixture, output, [
    { check: "absent", values: ["Dorothea Vanstone"] },
    { check: "positions", words: [], exceptions: [regionOf(name)] },
  ]);
});

// Each kind of text the patch writes no stand-in for: the value is deleted and nothing is written in
// its place (docs/designs/ocr-and-images.md, T35). A picture drawn over a value hides letters
// preparation deletes (T30), so it is the leak entry pseudonym-refused-picture-over-benedict's instead.
const deletedHere: readonly { readonly fixture: string; readonly box: PointBox; readonly value: string }[] = [
  { fixture: "pseudonym-refused-clip-modes", box: [116, 79.1, 210, 95.6], value: "Cassius Ambrose" },
  { fixture: "pseudonym-refused-type3", box: [136, 79.1, 188, 95.6], value: "Ezra Quill" },
  { fixture: "pseudonym-refused-scaling", box: [403.3, 99.1, 488.7, 115.6], value: "Caspian Thorne" },
  { fixture: "pseudonym-fonts-a-b-a", box: [72, 99.1, 221.4, 115.6], value: "Ignatius Featherstonehaugh" },
];

for (const { fixture, box, value } of deletedHere) {
  test(`CUJ 23: in ${fixture} the value is deleted in Pseudonymise with nothing written in its place, and nothing else moves`, async ({ page }) => {
    const file = fixturePath(`fixtures/${fixture}.pdf`);
    await openApp(page);
    await openPdf(page, file);
    await markText(page, 1, box, "Person");
    const output = await downloadIn(page, "Pseudonymise");
    await judge(file, output, [{ check: "structure" }, { check: "absent", values: [value, "PERSON_1"] }, { check: "positions", words: [value] }]);
  });
}

// Letters of the value that MuPDF's deletion does not reach stay in its place: inside a pattern or a
// soft mask, and the first letter of text written down the page. A line turned 30 degrees loses
// letters beside the value with no box over them. Each pseudonymised file is given out with a warning
// that names the value's page, and its box is highlighted (T35, T28; docs/designs/warn-never-refuse.md).
const refusedHere: readonly { readonly fixture: string; readonly box: PointBox; readonly code: CheckCode }[] = [
  { fixture: "pseudonym-refused-vertical", box: [296, 102.6, 309, 294.6], code: "stand-in-missing" },
  { fixture: "pseudonym-refused-pattern", box: [98.7, 139.1, 154.1, 155.6], code: "stand-in-missing" },
  { fixture: "pseudonym-refused-soft-mask", box: [117.3, 139.1, 210.7, 155.6], code: "stand-in-missing" },
  { fixture: "pseudonym-refused-turned-30", box: [110, 120, 190, 160], code: "extra-text-removed" },
];

for (const { fixture, box, code } of refusedHere) {
  test(`CUJ 23: ${fixture} gives out the pseudonymised file with a warning of ${code} and shows the value's page and box`, async ({ page }) => {
    await openApp(page);
    await openPdf(page, fixturePath(`fixtures/${fixture}.pdf`));
    await setMode(page, "Pseudonymise");
    await markText(page, 1, box, "Person");
    await eyeButton(page).click();
    if (await expectFound(page, code, 1, "Pseudonymise")) await expect(warnedPlaces(page, 1)).not.toHaveCount(0);
    await expect(modeButton(page, "Pseudonymise")).toBeChecked();
  });
}

// A copy of a value's letter inside a pattern, which the deletion does not reach, a fraction of a point
// off it: the reader takes it for the letter itself, so it is left where the page had no letter
// (docs/designs/ocr-and-images.md, T35, "no letter left" as the author widened it on 16 December
// 2026). In copy-in-own-stand-in.pdf it lies in the value's own stand-in's box, which was written
// with the copy in it since slice S7. In copy-in-other-stand-in.pdf "Al" and "Benedict" with the word
// below it are marked, and the copy of the "B" lies in the stand-in of "Al", where only "other ink"
// refused it before. One drag down from the "B" marks "Benedict" and "Ellsworthy", which ends just
// before it. Redact finds both too: the copy stays under the box. Each file is given out with a warning.
const copies: readonly { readonly fixture: string; readonly marks: readonly PointBox[] }[] = [
  { fixture: "copy-in-own-stand-in", marks: [[112.7, 79.1, 207.4, 95.6]] },
  { fixture: "copy-in-other-stand-in", marks: [[112, 81, 124, 89], [126.9, 80, 128.1, 105]] },
];
for (const { fixture, marks } of copies) {
  for (const [mode, code] of [["Pseudonymise", "stand-in-missing"], ["Redact", "check-failed"]] as const) {
    test(`${fixture}: a copy of a value's letter that the reader took for the letter is found in ${mode}, with ${code}`, async ({ page }) => {
      await openApp(page);
      await openPdf(page, fixturePath(`fixtures/${fixture}.pdf`));
      await setMode(page, mode);
      for (const box of marks) await markText(page, 1, box, "Person");
      await eyeButton(page).click();
      await expectFound(page, code, 1, mode);
    });
  }
}

test("CUJ 23: a stencil value made Redacted is boxed in Pseudonymise", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-refused-clip-modes.pdf");
  await openApp(page);
  await openPdf(page, fixture);
  await setMode(page, "Pseudonymise");
  await markText(page, 1, [116, 79.1, 210, 95.6], "Redacted");
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
});

/**
 * The reading page's text in the order of its content stream, each value as the file writes it: its
 * stand-in, with any character at its two ends that is neither a letter nor a digit kept beside it.
 */
function readingPlaces(): Map<string, { readonly before: string; readonly after: string }> {
  const marked = /\[([^|\]]+)\|([^\]]+)\]/g;
  const written = (value: string, standIn: string) => {
    const [, lead = "", , tail = ""] = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(value) ?? [];
    return `${lead}\0${standIn}\0${tail}`;
  };
  const text = readingPage.lines.map(({ text: line }) => line.replace(marked, (_, value: string, standIn: string) => written(value, standIn))).join(" ");
  const pieces = text.split("\0");
  const places = new Map<string, { before: string; after: string }>();
  for (let at = 1; at < pieces.length; at += 2) places.set(pieces[at] ?? "", { before: pieces.slice(0, at).join("").slice(-20), after: pieces.slice(at + 1).join("").slice(0, 20) });
  return places;
}

// pseudonym-reading-page.pdf's 15 values in page order, with the types that give the reading test's stand-ins.
const readingValues: readonly { readonly box: PointBox; readonly type: string }[] = [
  { box: [371.6, 60.2, 460.2, 75.3], type: "Person" },
  { box: [292.1, 75.2, 397.3, 90.3], type: "Address" },
  { box: [283, 90.2, 400.5, 105.3], type: "Email" },
  { box: [198.6, 105.2, 260.9, 120.3], type: "SSN" },
  { box: [94, 135.2, 174.1, 150.3], type: "Person" },
  { box: [177.1, 135.2, 266.1, 150.3], type: "Phone" },
  { box: [72, 150.2, 145.4, 165.3], type: "Date of birth" },
  { box: [72, 165.2, 168, 180.3], type: "Financial account" },
  { box: [72, 210.2, 163.7, 225.3], type: "Insurance claim number" },
  { box: [72, 240.2, 185.1, 255.3], type: "Person" },
  { box: [324, 210.2, 382.7, 225.3], type: "EIN" },
  { box: [362.5, 240.2, 481.3, 255.3], type: "Email" },
  { box: [120.2, 294.2, 224.1, 309.3], type: "Person" },
  { box: [292.5, 294.2, 381.5, 309.3], type: "Phone" },
  { box: [438.3, 294.2, 498.8, 309.3], type: "Date of birth" },
];

test("CUJ 22: on the reading page, PDFium and pypdf read every stand-in in its sentence", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-reading-page.pdf");
  await openApp(page);
  await openPdf(page, fixture);
  for (const { box, type } of readingValues) await markText(page, 1, box, type);
  const output = await downloadIn(page, "Pseudonymise");
  const places = readingPlaces();
  expect(places.size).toBe(15);
  await judge(fixture, output, [
    { check: "absent", values: readingPage.lines.flatMap(({ text }) => [...text.matchAll(/\[([^|\]]+)\|/g)].map(([, value = ""]) => value.replace(/^\+/, ""))) },
    ...[...places].map(([standIn, place]) => ({ check: "order" as const, page: 1, standIn, places: [place] })),
    { check: "positions", words: [] , exceptions: readingValues.map(({ box }) => regionOf(box)) },
  ]);
  // The owner uploads this file to Claude and to ChatGPT (open question Q3).
  if (process.env.READING_PAGE_OUT !== undefined) {
    mkdirSync(process.env.READING_PAGE_OUT, { recursive: true });
    copyFileSync(output, `${process.env.READING_PAGE_OUT}/pseudonym-reading-page-pseudonymised.pdf`);
  }
});
