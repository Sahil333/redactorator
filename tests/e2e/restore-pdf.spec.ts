// Restore into a PDF (docs/designs/pseudonyms-and-restore.md, Technical Plan, sections 7 and 8, and
// slice S6): CUJ 8 on each AI-style fixture, judged by the outside checker (each stand-in the fixture
// expects restored reads as its value where it was, every other letter stays in place, and each it
// expects left is still there); a stand-in that fails restore's check is left and the rest restored;
// a value no font of the build writes stays a stand-in; links and form fields stay; and a restore
// worker that stops leaves the project's worker and documents working.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { errorText } from "../../app/errors";
import { eyeButton, fixturePath, markText, notifications, openApp, openPdf, openStandIns, restoreButton, saveFile, setMode, show, showCleaned, standInRows, type PointBox } from "./app";
import { test } from "./coverage";
import { stopRestoreWorker } from "./fakes";
import { judge } from "./oracle";

type Region = { readonly page: number; readonly box: readonly [number, number, number, number] };

/** A document's value to mark: where it is, its type, and the stand-in and text it gets. */
interface Value {
  readonly box: PointBox;
  readonly type: string;
  readonly standIn: string;
  readonly text: string;
}

interface Project {
  readonly file: string;
  readonly values: readonly Value[];
}

// pseudonym-line-end.pdf's five values, in page order: PERSON_1, PERSON_2, ADDRESS_1, EMAIL_1, PHONE_1.
const LINE_END: Project = {
  file: "pseudonym-line-end.pdf",
  values: [
    { box: [72.0, 99.1, 167.3, 115.6], type: "Person", standIn: "PERSON_1", text: "Priya Raman-Ellis" },
    { box: [344.7, 99.1, 457.4, 115.6], type: "Person", standIn: "PERSON_2", text: "Theodore Blackwood" },
    { box: [143.4, 119.1, 261.4, 135.6], type: "Address", standIn: "ADDRESS_1", text: "4 Juniper Close, Hove" },
    { box: [159.4, 139.1, 300.3, 155.6], type: "Email", standIn: "EMAIL_1", text: "t.blackwood@example.net" },
    { box: [317.6, 139.1, 397.7, 155.6], type: "Phone", standIn: "PHONE_1", text: "01632 960 118" },
  ],
};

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

/** Each AI-style fixture: the project it answers, the stand-ins it expects restored, and the text it expects left. */
const FIXTURES: readonly { readonly name: string; readonly project: Project; readonly restored: readonly string[]; readonly left: readonly string[] }[] = [
  { name: "relative-moves", project: LINE_END, restored: ["PERSON_2", "PERSON_1", "ADDRESS_1", "EMAIL_1", "PHONE_1"], left: [] },
  { name: "matrix-per-run", project: LINE_END, restored: ["PERSON_2", "ADDRESS_1"], left: [] },
  { name: "kerned-arrays", project: LINE_END, restored: ["PERSON_2", "EMAIL_1"], left: [] },
  { name: "word-per-operator", project: LINE_END, restored: ["PERSON_1", "PERSON_2"], left: [] },
  { name: "table-cell", project: LINE_END, restored: ["PERSON_1", "PHONE_1"], left: [] },
  // A stand-in split over two lines.
  { name: "split-lines", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_"] },
  // A stand-in that ends a line before a line that starts with a digit.
  { name: "line-end-digit", project: LINE_END, restored: ["EMAIL_1"], left: ["PHONE_1"] },
  { name: "invented", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_9"] },
  { name: "neighbours", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_10", "MY_PERSON_1"] },
  // A stand-in the patch does not write into fails the check, is left, and the rest is restored.
  { name: "unwritable", project: LINE_END, restored: ["PERSON_1"], left: ["PERSON_2"] },
  { name: "form-link", project: LINE_END, restored: ["EMAIL_1"], left: [] },
  { name: "scripts", project: SCRIPTS, restored: ["PERSON_1", "PERSON_2", "PERSON_3"], left: [] },
  // A Hebrew value, which no font of the build writes.
  { name: "no-font", project: SCRIPTS, restored: ["PERSON_1"], left: ["PERSON_4"] },
];

const dialog = (page: Page) => page.getByRole("dialog", { name: "Restore" });
const frontTab = (page: Page) => page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { selected: true });
const downloadRestored = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Download restored PDF" });
const notice = (page: Page, text: string) => notifications(page).getByText(text, { exact: true });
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
async function restorePdf(page: Page, name: string): Promise<void> {
  await restoreButton(page).click();
  await dialog(page).getByLabel("Choose a file").setInputFiles(fixturePath(`fixtures/ai-${name}.pdf`));
  await expect(dialog(page)).toHaveCount(0);
  await expect(frontTab(page)).toHaveText(`ai-${name}.pdf`);
  await expect(page.getByRole("tabpanel").getByRole("img", { name: "Page 1" })).toBeVisible();
}

/**
 * Where each place of `standIn` on the input's first page is, and where its value may be written:
 * from its first letter up to the next letter on its line, or the page's edge, at its full height.
 * In PDF user space, as the outside checker reads it.
 */
function placesOf(input: string, standIn: string): Region[] {
  const document = new mupdf.PDFDocument(readFileSync(input));
  const page = document.loadPage(0);
  const [, , width, height] = page.getBounds();
  const chars: { c: string; quad: mupdf.Quad }[] = [];
  const text = page.toStructuredText("preserve-whitespace");
  text.walk({ onChar: (c, _origin, _font, _size, quad) => chars.push({ c, quad }) });
  text.destroy();
  const all = chars.map(({ c }) => c).join("");
  // A letter, digit or underscore that touches the place on its line makes it part of a longer word.
  const touches = (index: number, from: number, side: "before" | "after") => {
    const char = chars[index];
    const place = chars[from];
    if (char === undefined || place === undefined || !/[\p{L}\p{N}_]/u.test(char.c)) return false;
    // A quad's left edge is at its index 0 and its right edge at 2.
    return Math.abs(side === "before" ? char.quad[2] - place.quad[0] : char.quad[0] - place.quad[2]) < 1;
  };
  const regions: Region[] = [];
  for (let at = all.indexOf(standIn); at !== -1; at = all.indexOf(standIn, at + 1)) {
    // Only the stand-in itself: not PERSON_1 inside PERSON_10 or MY_PERSON_1.
    if (touches(at - 1, at, "before") || touches(at + standIn.length, at + standIn.length - 1, "after")) continue;
    const own = chars.slice(at, at + standIn.length);
    const [first] = own;
    if (first === undefined) continue;
    const [top, bottom] = [Math.min(...own.map(({ quad }) => quad[1])), Math.max(...own.map(({ quad }) => quad[5]))];
    const next = chars.slice(at + standIn.length).find(({ c, quad }) => c.trim() !== "" && Math.abs(quad[5] - first.quad[5]) < 1);
    regions.push({ page: 1, box: [first.quad[0], height - bottom, next?.quad[0] ?? width, height - top] });
  }
  return regions;
}

for (const { name, project, restored, left } of FIXTURES) {
  test(`CUJ 8 on ai-${name}.pdf: ${restored.join(", ")} restored where they were${left.length > 0 ? `, ${left.join(", ")} left` : ""}`, async ({ page }) => {
    const input = fixturePath(`fixtures/ai-${name}.pdf`);
    await pseudonymised(page, project);

    await restorePdf(page, name);

    await expect(notice(page, count(restored.length))).toBeVisible();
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
    ]);
  });
}

test("a link over a restored stand-in, and a form field holding one, stay in the restored PDF", async ({ page }) => {
  await pseudonymised(page, LINE_END);
  await restorePdf(page, "form-link");
  const output = await saveFile(page, () => downloadRestored(page).click());

  const restored = new mupdf.PDFDocument(readFileSync(output)).loadPage(0);
  expect(restored.getLinks().map((link) => link.getURI())).toEqual(["mailto:EMAIL_1"]);
  expect(restored.getWidgets().map((widget) => [widget.getName(), widget.getValue()])).toEqual([["buyer", "PERSON_1"]]);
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

test("two restored PDFs each open in a tab of their own, each showing its own pages, and closing one keeps the other", async ({ page }) => {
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
  const output = await saveFile(page, () => downloadRestored(page).click());
  expect(basename(output)).toBe("ai-relative-moves-restored.pdf");
});

test("a PDF that needs a password, or that is not a PDF, is refused with the reader's sentence and opens no tab", async ({ page }) => {
  await pseudonymised(page, LINE_END);
  await restoreButton(page).click();
  await dialog(page).getByLabel("Choose a file").setInputFiles(fixturePath("fixtures/encrypted.pdf"));
  await expect(dialog(page).getByRole("alert")).toHaveText("This PDF is encrypted. Remove its password in the app that made it, then open it again.");
  await dialog(page).getByLabel("Choose a file").setInputFiles({ name: "reply.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a PDF at all") });
  await expect(dialog(page).getByRole("alert")).toHaveText("This file could not be opened as a PDF. Check that it is a PDF and try again.");
  await expect(page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: /\.pdf$/ })).toHaveText([LINE_END.file]);
});

test("a restore worker that stops refuses that PDF, and the project's document and the next restore go on working", async ({ page }) => {
  await stopRestoreWorker(page);
  await pseudonymised(page, LINE_END);
  await restorePdf(page, "relative-moves");

  await restoreButton(page).click();
  await dialog(page).getByLabel("Choose a file").setInputFiles(fixturePath("fixtures/ai-invented.pdf"));
  await expect(dialog(page).getByRole("alert")).toHaveText(errorText({ code: "restore-failed" }) ?? "");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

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
