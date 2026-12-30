// Restore into a PDF (docs/designs/pseudonyms-and-restore.md, Technical Plan, sections 7 and 8, and
// slice S6): CUJ 8 on each AI-style fixture, judged by the outside checker (each stand-in the fixture
// expects restored reads as its value where it was, every other letter stays in place, and each it
// expects left is still there); a stand-in that fails restore's check is left and the rest restored;
// a value no font of the build writes stays a stand-in; one at a line's end is restored whatever the
// next line starts with (decision 58); text fields and link addresses are restored
// too, by the same rules (decision 57); and a restore worker that stops leaves the project's worker
// and documents working.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { errorText } from "../../app/errors";
import {
  eyeButton,
  fixturePath,
  lineEndValues,
  markText,
  notice,
  openApp,
  openPdf,
  openStandIns,
  restoreButton,
  restoreDialog,
  restorePdfFile,
  saveFile,
  setMode,
  show,
  showCleaned,
  standInRows,
  type StandInValue,
} from "./app";
import { test } from "./coverage";
import { stopRestoreWorker } from "./fakes";
import { judge } from "./oracle";
import { placesOf } from "./places";

interface Project {
  readonly file: string;
  readonly values: readonly StandInValue[];
}

const LINE_END: Project = { file: "pseudonym-line-end.pdf", values: lineEndValues };

// scripts-names.pdf: a Greek, a Cyrillic, a Chinese and a Hebrew name, PERSON_1 to PERSON_4. MuPDF
// reads the Hebrew name in visual order.
const SCRIPTS: Project = {
  file: "scripts-names.pdf",
  values: [
    { box: [136.8, 79.1, 302.4, 95.6], type: "Person", standIn: "PERSON_1", text: "Αλέξανδρος Παπαδόπουλος" },
    { box: [122.4, 99.1, 244.8, 115.6], type: "Person", standIn: "PERSON_2", text: "Иван Петров Ёлкин" },
    { box: [136.8, 119.1, 187.2, 135.6], type: "Person", standIn: "PERSON_3", text: "陳美玲 黃志強" },
    { box: [122.4, 139.1, 172.8, 155.6], type: "Person", standIn: "PERSON_4", text: "ןהכ דוד" },
  ],
};

// pseudonym-twelve-phones.pdf: twelve phone numbers, one a line, PHONE_1 to PHONE_12.
const TWELVE_PHONES: Project = {
  file: "pseudonym-twelve-phones.pdf",
  values: Array.from({ length: 12 }, (_, at) => ({
    box: [72, 79.1 + 20 * at, 152.1, 95.6 + 20 * at],
    type: "Phone",
    standIn: `PHONE_${at + 1}`,
    text: `01632 960 ${101 + at}`,
  })),
};

/**
 * Each AI-style fixture: the project it answers, the stand-ins of its page text it expects restored,
 * and the text it expects left; what each text field it names reads afterwards, and the addresses
 * its first page's links go to; and the count, when fields or links add to it.
 */
const FIXTURES: readonly {
  readonly name: string;
  readonly project: Project;
  readonly restored: readonly string[];
  readonly left: readonly string[];
  readonly fields?: readonly (readonly [string, string])[];
  readonly links?: readonly string[];
  readonly count?: number;
}[] = [
  { name: "relative-moves", project: LINE_END, restored: ["PERSON_2", "PERSON_1", "ADDRESS_1", "EMAIL_1", "PHONE_1"], left: [] },
  { name: "matrix-per-run", project: LINE_END, restored: ["PERSON_2", "ADDRESS_1"], left: [] },
  { name: "kerned-arrays", project: LINE_END, restored: ["PERSON_2", "EMAIL_1"], left: [] },
  { name: "word-per-operator", project: LINE_END, restored: ["PERSON_1", "PERSON_2"], left: [] },
  { name: "table-cell", project: LINE_END, restored: ["PERSON_1", "PHONE_1"], left: [] },
  // A stand-in split over two lines.
  { name: "split-lines", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_"] },
  // A stand-in that ends a line before a line that starts with a digit is restored all the same (decision 58).
  { name: "line-end-digit", project: LINE_END, restored: ["EMAIL_1", "PHONE_1"], left: [] },
  // The cost of decision 58, accepted by the owner: with PHONE_12 in the project too, PHONE_1 before a line that starts
  // with "2" is restored as PHONE_1's value, and the "2" stays after it.
  { name: "line-end-twelve", project: TWELVE_PHONES, restored: ["PHONE_1"], left: ["2 copies are enclosed."] },
  { name: "invented", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_9"] },
  { name: "neighbours", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_10", "MY_PERSON_1"] },
  // A stand-in for the start of a word: the word's other letters stay after its value.
  { name: "word-start", project: LINE_END, restored: ["PERSON_1"], left: ["ji for the deed, and PERSON_10ji"] },
  // A stand-in the patch does not write into fails the check, is left, and the rest is restored.
  { name: "unwritable", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_2"] },
  { name: "form-link", project: LINE_END, restored: ["EMAIL_1"], left: [], fields: [["buyer", "Priya Raman-Ellis"]], links: ["mailto:t.blackwood@example.net"], count: 3 },
  // A stand-in the project did not give stays in a field, and PERSON_1 is not found in PERSON_10.
  { name: "field-unknown", project: LINE_END, restored: [], left: [], fields: [["witness", "PERSON_9"], ["agent", "PERSON_10 for Priya Raman-Ellis"]], count: 1 },
  // A field too narrow to show the value fails restore's check and keeps its stand-in.
  { name: "field-narrow", project: LINE_END, restored: ["PERSON_1"], left: [], fields: [["seller", "PERSON_2"]] },
  // A Hebrew value, which no font of the build writes, stays a stand-in in a field too.
  { name: "field-no-font", project: SCRIPTS, restored: [], left: [], fields: [["greek", "Αλέξανδρος Παπαδόπουλος"], ["chinese", "陳美玲 黃志強"], ["hebrew", "PERSON_4"]], count: 2 },
  // Fields restore leaves: a value past MaxLen, a comb field and a rich text field. A field shown by two widgets is restored in both, and counts once; two widgets with no name are left, so the count is 1.
  { name: "field-kinds", project: LINE_END, restored: [], left: [], fields: [["limited", "PERSON_1"], ["comb", "PERSON_1"], ["rich", "PERSON_1"], ["shared", "Theodore Blackwood"]], count: 1 },
  // A mailto: and a web address are restored, a value's space written as %20; a stand-in in a host, and in a tel: address, stays.
  {
    name: "links",
    project: LINE_END,
    restored: [],
    left: [],
    links: [
      "mailto:t.blackwood@example.net?subject=Priya%20Raman-Ellis",
      "https://example.invalid/clients/Theodore%20Blackwood?phone=01632%20960%20118",
      "https://PERSON_1.example.invalid/",
      "tel:PHONE_1",
    ],
    count: 4,
  },
  { name: "scripts", project: SCRIPTS, restored: ["PERSON_1", "PERSON_2", "PERSON_3"], left: [] },
  // A Hebrew value, which no font of the build writes.
  { name: "no-font", project: SCRIPTS, restored: ["PERSON_1"], left: ["PERSON_4"] },
];

const downloadRestored = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Download restored PDF" });
const count = (restored: number) => `Restored ${restored} stand-in${restored === 1 ? "" : "s"}. This result is not saved.`;

/**
 * A project of `project`'s file with its values marked in page order, whose pseudonymised file
 * gave their stand-ins. scripts-names.pdf's Chinese and Hebrew names have no font program, so its
 * pseudonymised file is refused; the stand-ins are given before it is written (D13), all the same.
 */
async function pseudonymised(page: Page, project: Project): Promise<void> {
  await openApp(page);
  await openPdf(page, fixturePath(`fixtures/${project.file}`));
  for (const { box, type } of project.values) await markText(page, 1, box, type);
  await setMode(page, "Pseudonymise");
  await eyeButton(page).click();
  await openStandIns(page);
  await expect(async () => {
    expect((await standInRows(page)).map(([standIn, text]) => [standIn, text])).toEqual(project.values.map(({ standIn, text }) => [standIn, text]));
  }).toPass();
  await show(page, project.file);
}

/** Chooses the AI-style fixture `name` in Restore, and waits for its restored pages to show in a tab in front. */
const restorePdf = (page: Page, name: string) => restorePdfFile(page, fixturePath(`fixtures/ai-${name}.pdf`));

for (const { name, project, restored, left, fields = [], links = [], count: expected = restored.length } of FIXTURES) {
  const pageText = restored.length > 0 ? `${restored.join(", ")} restored where they were` : "no page text restored";
  const others = [...(fields.length > 0 ? ["text fields"] : []), ...(links.length > 0 ? ["links"] : [])];
  test(`CUJ 8 on ai-${name}.pdf: ${pageText}${left.length > 0 ? `, ${left.join(", ")} left` : ""}${others.length > 0 ? `; its ${others.join(" and ")} as expected` : ""}`, async ({ page }) => {
    const input = fixturePath(`fixtures/ai-${name}.pdf`);
    await pseudonymised(page, project);

    await restorePdf(page, name);

    await expect(notice(page, count(expected))).toBeVisible();
    await expect(page.getByRole("tabpanel")).toContainText("This result is not saved.");
    const output = await saveFile(page, () => downloadRestored(page).click());
    expect(basename(output)).toBe(`ai-${name}-restored.pdf`);
    const places = restored.map((standIn) => {
      const [region] = placesOf(input, standIn);
      const value = project.values.find((each) => each.standIn === standIn)?.text;
      if (region === undefined || value === undefined) throw new Error(`${standIn} is not on ai-${name}.pdf`);
      return { standIn, region, value };
    });
    await judge(input, output, [
      ...places.map(({ region, value }) => ({ check: "reads-as" as const, region, text: value })),
      { check: "positions", words: [], exceptions: places.map(({ region }) => region) },
      ...left.map((text) => ({ check: "present" as const, text })),
      ...fields.map(([field, value]) => ({ check: "field" as const, name: field, value })),
      ...links.map((address) => ({ check: "link" as const, page: 1, address })),
    ]);
  });
}

test("a link over a restored stand-in stays where it was and goes to the restored address, and a form field holding one shows the value", async ({ page }) => {
  const input = fixturePath("fixtures/ai-form-link.pdf");
  await pseudonymised(page, LINE_END);
  await restorePdf(page, "form-link");
  const output = await saveFile(page, () => downloadRestored(page).click());

  const before = new mupdf.PDFDocument(readFileSync(input)).loadPage(0);
  const restored = new mupdf.PDFDocument(readFileSync(output)).loadPage(0);
  expect(restored.getLinks().map((link) => [link.getBounds(), link.getURI()])).toEqual([[before.getLinks()[0]?.getBounds(), "mailto:t.blackwood@example.net"]]);
  const [field] = restored.getWidgets();
  expect([field?.getName(), field?.getValue(), field?.getRect()]).toEqual(["buyer", "Priya Raman-Ellis", before.getWidgets()[0]?.getRect()]);
});

/** The pixels of the first page drawn in the restore tab in front. */
const drawnPage = (page: Page) => page.getByRole("tabpanel").getByRole("img", { name: "Page 1" }).evaluate((canvas) => (canvas instanceof HTMLCanvasElement ? canvas.toDataURL() : ""));

test("a Redact annotation the AI's PDF already held is carried out with restore's own, and the rest is checked as before", async ({ page }) => {
  const input = fixturePath("fixtures/ai-own-redaction.pdf");
  await pseudonymised(page, LINE_END);
  await restorePdf(page, "own-redaction");
  await expect(notice(page, count(1))).toBeVisible();
  const output = await saveFile(page, () => downloadRestored(page).click());
  const [person] = placesOf(input, "PERSON_1");
  const [own] = placesOf(input, "keep private");
  if (person === undefined || own === undefined) throw new Error("ai-own-redaction.pdf has changed");
  await judge(input, output, [
    { check: "reads-as", region: person, text: "Priya Raman-Ellis" },
    { check: "absent", values: ["keep private"] },
    { check: "positions", words: [], exceptions: [person, own] },
  ]);
});

test("two restored PDFs each open in a tab of their own, each showing its own pages, with no copy button, and closing one keeps the other", async ({ page }) => {
  await pseudonymised(page, LINE_END);
  await restorePdf(page, "relative-moves");
  const first = await drawnPage(page);
  await restorePdf(page, "invented");
  const tabs = page.getByRole("tablist", { name: "Open tabs" });
  await expect(tabs.getByRole("tab", { name: /ai-.*\.pdf/ })).toHaveText(["ai-relative-moves.pdf", "ai-invented.pdf"]);
  await expect.poll(() => drawnPage(page)).not.toBe(first);

  await tabs.getByRole("button", { name: "Close ai-invented.pdf" }).click();
  await tabs.getByRole("tab", { name: "ai-relative-moves.pdf" }).click();
  await expect(page.getByRole("tabpanel").getByRole("img", { name: "Page 1" })).toBeVisible();
  // A restored PDF is downloaded only: its tab has no copy button (decision 63).
  await expect(page.getByRole("tabpanel").getByRole("button", { name: "Copy restored text" })).toHaveCount(0);
  const output = await saveFile(page, () => downloadRestored(page).click());
  expect(basename(output)).toBe("ai-relative-moves-restored.pdf");
});

test("a PDF that needs a password, or that is not a PDF, is refused with the reader's sentence and opens no tab", async ({ page }) => {
  await pseudonymised(page, LINE_END);
  await restoreButton(page).click();
  await restoreDialog(page).getByLabel("Choose a file").setInputFiles(fixturePath("fixtures/encrypted.pdf"));
  await expect(restoreDialog(page).getByRole("alert")).toHaveText("This PDF is encrypted. Remove its password in the app that made it, then open it again.");
  await restoreDialog(page).getByLabel("Choose a file").setInputFiles({ name: "reply.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a PDF at all") });
  await expect(restoreDialog(page).getByRole("alert")).toHaveText("This file could not be opened as a PDF. Check that it is a PDF and try again.");
  await expect(page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: /\.pdf$/ })).toHaveText([LINE_END.file]);
});

test("a restore worker that stops refuses that PDF, and the project's document and the next restore go on working", async ({ page }) => {
  await stopRestoreWorker(page);
  await pseudonymised(page, LINE_END);
  await restorePdf(page, "relative-moves");

  await restoreButton(page).click();
  await restoreDialog(page).getByLabel("Choose a file").setInputFiles(fixturePath("fixtures/ai-invented.pdf"));
  await expect(restoreDialog(page).getByRole("alert")).toHaveText(errorText({ code: "restore-failed" }) ?? "");
  await restoreDialog(page).getByRole("button", { name: "Cancel" }).click();

  // The project's worker draws its document and makes its pseudonymised file as before.
  await show(page, LINE_END.file);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await showCleaned(page);
  // A new restore worker starts for the next PDF.
  await restorePdf(page, "invented");
  await expect(notice(page, count(1))).toBeVisible();
});
