// `.txt` files from end to end (docs/designs/text-documents.md, slice 3): what is added and what is
// refused, the sheet and its words, the preview and versions, and the model's results part by part.
import { copyFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  addDocuments,
  aJaneRoe,
  approve,
  currentStep,
  documentButtons,
  downloadVersionFile,
  dropFiles,
  expectNotAdded,
  eyeButton,
  hideAll,
  inPoints,
  letterA,
  marks,
  markText,
  messageWith,
  newVersion,
  oneWordPdf,
  openApp,
  openPdf,
  proposalGate,
  saved,
  setMode,
  show,
  showCleaned,
  showOriginal,
  skipButton,
  valueRows,
  valuesPanel,
} from "./app";
import { accountIdOf, newIdentity, signedOut, signInAs } from "./account";
import { openWithModel, runButton, runProgress, sectionRows, section, stageText, stopButton } from "./auto";
import { test } from "./coverage";
import type { FakeModelHit } from "./fakes";
import { judge } from "./oracle";
import { markLetters, sheet, textFile, textShows } from "./textFiles";

const NAME = "Rajesh Sharma";
const notice = `Dear ${NAME},\n\nPAN: ABCPS1234F\n\n> On Monday ${NAME} wrote\n> to us.\n`;

/** The places the find bar outlines on the sheet. */
const searchMatches = (page: Page) => page.locator("#page-1 [data-search-match]");

/** Opens the app with one text, `notice.txt`, in front. */
async function openNotice(page: Page, text: string = notice): Promise<string> {
  const path = await textFile("notice.txt", text);
  await openApp(page);
  await openPdf(page, path);
  await textShows(page, "notice.txt");
  return path;
}

const plainText = "Not added: this file is not plain text the app can read. Save it as UTF-8 and add it again.";

test("a text that is too long, not UTF-8 or empty is refused with its reason, and a text that is no .txt file is no document", async ({ page }) => {
  await openApp(page);
  /** Chooses `files`, all of them refused for `reason`. */
  async function refused(reason: string, ...files: readonly (readonly [name: string, text: string | Uint8Array])[]) {
    await openPdf(page, ...(await Promise.all(files.map(([name, text]) => textFile(name, text)))));
    await expectNotAdded(page, reason, files.map(([name]) => name));
  }

  // Each emoji is one character, however it is stored.
  await refused("Not added: this text has 300,001 characters, and the most is 300,000. Remove some, or add it in parts.", ["long.txt", `${"a".repeat(299_999)}\u{1F64F}\u{1F64F}`]);
  // One too large to be read whole is not counted.
  await refused("Not added: this text is too long, and the most is 300,000 characters. Remove some, or add it in parts.", ["huge.txt", "a".repeat(1_200_001)]);
  await refused(plainText, ["latin.txt", Uint8Array.from([0x52, 0xe9])], ["utf-16.txt", Buffer.from("Dear Rajesh", "utf16le")]);
  await refused("Not added: there is no text in it.", ["empty.txt", ""], ["spaces.txt", " \n\t\u200b\r\n"]);
  await refused("Not added: this is not a PDF, PNG, JPEG, WebP or .txt file.", ["notes.md", "# Notes"]);
  await expect(documentButtons(page)).toHaveCount(0);
});

test("a .txt file dropped on the open project is added", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);

  await dropFiles(page, page.getByRole("main"), [await textFile("notice.txt", notice)]);

  await textShows(page, "notice.txt");
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf1 page/, /^notice\.txtText/]);
});

test.describe("on a free account", () => {
  test.use(signedOut);

  test("a folder's notes are left out, and only its PDF uses a free document; a text chosen by name uses one, and one refused none", async ({ page }) => {
    await signInAs(page, newIdentity("email"));
    await openApp(page, "/", { account: await accountIdOf(page) });
    const folder = await mkdtemp(join(tmpdir(), "with-notes-"));
    await copyFile(oneWordPdf, join(folder, "a.pdf"));
    await writeFile(join(folder, "notes.txt"), notice);

    await page.getByLabel("Choose a folder").setInputFiles(folder);

    await expectNotAdded(page, "Not added: text files in a folder are left out. Choose them by name.", ["notes.txt"]);
    await expect(documentButtons(page)).toHaveText([/^a\.pdf/]);
    await expect(page.getByText("9 free documents left.")).toBeVisible();

    await addDocuments(page, join(folder, "notes.txt"), await textFile("empty.txt", ""));
    await expect(documentButtons(page)).toHaveText([/^a\.pdf/, /^notes\.txt/]);
    await expect(page.getByText("8 free documents left.")).toBeVisible();
  });
});

test("a text opened after a PDF shows its own words on one sheet, with no tools, pages or page of the PDF, and its files hold the text alone", async ({ page }) => {
  const path = await textFile("notice.txt", notice);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await page.getByRole("button", { name: "Draw box" }).click();
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await addDocuments(page, path);
  await show(page, "notice.txt");
  await textShows(page, "notice.txt");

  await expect(page.getByRole("img", { name: /^Page/ })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Tool" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pages", exact: true })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
  await expect(page.getByRole("application", { name: "Text, select text" })).toBeVisible();

  // Text is selected, though Draw box was chosen on the PDF.
  await markLetters(page, path, notice, { find: NAME, nth: 1 }, "Person");
  await expect(marks(page)).toHaveText([/^Rajesh Sharma.*2 places/]);
  await approve(page, undefined);
  const [first, second] = [notice.indexOf(NAME), notice.lastIndexOf(NAME)];
  const ranges = [first, second].map((at) => ({ at: [at, at + NAME.length] as const, put: "PERSON_1" }));
  await judge(path, await downloadVersionFile(page, "pseudonymised"), [{ check: "text-exact", ranges }]);
});

test("the preview shows the cleaned text in each mode, and says how many values are hidden at how many places", async ({ page }) => {
  const path = await openNotice(page);
  await markLetters(page, path, notice, { find: NAME, nth: 1 }, "Person");
  await markLetters(page, path, notice, { find: "ABCPS1234F", nth: 1 }, "PAN");

  await showCleaned(page);

  await expect(messageWith(page, "Checked: 2 values are hidden, at 3 places. This is a preview until you approve.")).toBeVisible();
  await expect(eyeButton(page)).toHaveAccessibleName("Show original text");
  await expect(valuesPanel(page)).toContainText("Values can be changed on the original text.");
  await expect(page.locator("#mark-1")).toHaveCount(0);
  const drawn = () => sheet(page).locator("canvas").first().evaluate((canvas) => (canvas instanceof HTMLCanvasElement ? canvas.toDataURL() : ""));
  const redacted = await drawn();
  await setMode(page, "Pseudonymise");
  await expect(page.locator("#page-1").getByRole("button", { name: "PERSON_1" })).toHaveCount(2);
  await expect(page.locator("#page-1").getByRole("button", { name: "PAN_1" })).toHaveCount(1);
  expect(await drawn()).not.toBe(redacted);
  await showOriginal(page);
  await expect(page.locator("#mark-1")).toBeVisible();
});

test("the find bar over the cleaned text finds and outlines its words where they stand there, and a step to a hidden place stays where it is", async ({ page }) => {
  const text = `${NAME} and ${NAME} sent the ledger.\n${"No reply was received.\n".repeat(120)}`;
  const path = await openNotice(page, text);
  await markLetters(page, path, text, { find: NAME, nth: 1 }, "Person");
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("search", { name: "Find in this document" });
  await find.getByRole("searchbox", { name: "Find" }).fill("ledger");
  await expect(searchMatches(page)).toHaveCount(1);
  const [original] = await inPoints(page, 1, searchMatches(page));

  await showCleaned(page);

  // Two stand-ins, each shorter than the name, moved the word to the left.
  await expect.poll(async () => (await inPoints(page, 1, searchMatches(page)))[0]).toBeLessThan(original - 5);
  await find.getByRole("searchbox", { name: "Find" }).fill(NAME);
  await expect(find).toContainText("No matches");
  await valueRows(page).getByRole("button", { name: /2 places/ }).click();
  await valuesPanel(page).getByRole("list", { name: `Places of ${NAME}` }).getByRole("button").first().click();
  await expect.poll(() => page.getByRole("main").evaluate((pane) => pane.scrollTop)).toBe(0);
});

test("a second version of a text hides what was marked since, and the first stays as it was", async ({ page }) => {
  const path = await openNotice(page);
  await markLetters(page, path, notice, { find: NAME, nth: 1 }, "Person");
  await approve(page, undefined);
  const first = await readFile(await downloadVersionFile(page, "redacted"), "utf8");
  await newVersion(page);
  await markLetters(page, path, notice, { find: "ABCPS1234F", nth: 1 }, "PAN");
  await approve(page, undefined);

  const second = await downloadVersionFile(page, "redacted");

  expect(first).toBe(notice.replaceAll(NAME, "[REDACTED]"));
  expect(await readFile(second, "utf8")).toBe(first.replace("ABCPS1234F", "[REDACTED]"));
  // The kept file shows again after a reload, laid out from its bytes.
  await page.reload();
  await show(page, "notice.txt");
  await textShows(page, "notice.txt");
  await setMode(page, "Pseudonymise");
  await eyeButton(page).click();
  await expect(page.locator("#page-1").getByRole("button", { name: "PAN_1" })).toHaveCount(1);
});

test("a value an approved PDF hides is asked about in the text, and gets the same stand-in", async ({ page }) => {
  const reply = "Jane Roe called about the statement.\n";
  const path = await textFile("reply.txt", reply);
  await openApp(page);
  await openPdf(page, letterA);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, undefined);
  await addDocuments(page, path);
  await show(page, "reply.txt");
  await skipButton(page).click();

  await expect(proposalGate(page)).toContainText("Jane Roe");
  await hideAll(page);
  await approve(page, undefined);

  await judge(path, await downloadVersionFile(page, "pseudonymised"), [{ check: "text-exact", ranges: [{ at: [0, 8], put: "PERSON_1" }] }]);
});

test("a text with Hindi says in review that it is not searched, and what is marked in it by hand is hidden", async ({ page }) => {
  const mixed = "प्रिय राजेश शर्मा,\nDear Rajesh Sharma,\n";
  const path = await openNotice(page, mixed);
  const line = valuesPanel(page).getByText("Hindi is not searched. Hide names in it by hand.");
  await expect(line).toHaveCount(0);

  await skipButton(page).click();
  await expect(line).toBeVisible();
  await markLetters(page, path, mixed, { find: "राजेश शर्मा", nth: 1 }, "Person");
  await approve(page, undefined);

  await expect(line).toHaveCount(0);
  expect(await readFile(await downloadVersionFile(page, "redacted"), "utf8")).toBe(mixed.replace("राजेश शर्मा", "[REDACTED]"));
});

test("an emoji is drawn as its invisible characters make it: a red heart is red", async ({ page }) => {
  await openNotice(page, "Thank you \u2764\ufe0f\n");

  const red = await sheet(page).locator("canvas").first().evaluate((canvas) => {
    const pixels = canvas instanceof HTMLCanvasElement ? canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data : undefined;
    let count = 0;
    for (let at = 0; pixels !== undefined && at < pixels.length; at += 4) if ((pixels[at] ?? 0) > 180 && (pixels[at + 1] ?? 255) < 90 && (pixels[at + 3] ?? 0) > 200) count++;
    return count;
  });

  expect(red).toBeGreaterThan(20);
});

test("a stored text is drawn after a reload as it was when it was added, ₹ in the app's font too", async ({ page }) => {
  await openNotice(page, "Paid ₹18,45,000 to José.\n");
  const drawn = () => sheet(page).locator("canvas").first().evaluate((canvas) => (canvas instanceof HTMLCanvasElement ? canvas.toDataURL() : ""));
  const added = await drawn();
  await saved(page);

  await page.reload();
  await show(page, "notice.txt");
  await textShows(page, "notice.txt");

  // The font's second file, which has ₹, may arrive after the sheet is first drawn.
  await expect.poll(drawn).toBe(added);
});

test.describe("the model reads a text in parts", () => {
  const found = (text: string): FakeModelHit => ({ text, identifier: "person", label: "person", strong: true });
  const hits = { 0: [found("Asha Rao"), found("Vikram Iyer"), found("Meera Nair")] };
  const letter = "Asha Rao met Vikram Iyer.\n\nMeera Nair wrote it down.\n";

  /** Opens the letter with Auto running, the model holding before the first of its three parts. */
  async function reading(page: Page) {
    const model = await openWithModel(page, { hits, parts: 3 });
    await openPdf(page, await textFile("letter.txt", letter));
    await textShows(page, "letter.txt");
    await runButton(page).click();
    await expect(currentStep(page)).toContainText("Reading part 1 of 3");
    return model;
  }

  test("each part's names are listed as it is read, and all are kept once it has ended", async ({ page }) => {
    const model = await reading(page);
    await expect(stageText(page, "Model")).toHaveText("reading part 1 of 3");
    await expect(sectionRows(page, "Model")).toHaveCount(0);

    await model.release();
    await expect(stageText(page, "Model")).toHaveText("1 · reading part 2 of 3");
    expect(await runProgress(page)).toBeCloseTo(1 / 3, 1);
    await expect(sectionRows(page, "Model")).toHaveText([/^Asha Rao/]);
    // A row can be worked on while the rest is read.
    await valueRows(page).first().getByRole("checkbox").first().uncheck();

    await model.release();
    await expect(sectionRows(page, "Model")).toHaveCount(2);
    await model.release();
    await expect(stageText(page, "Model")).toHaveText("3");
    await expect(currentStep(page)).toContainText("2 values");
    await expect(section(page, "Model").getByText(/did not read|parts of the text/)).toHaveCount(0);
  });

  test("Stop keeps what the parts read gave and says how far the model came, also after a reload", async ({ page }) => {
    const model = await reading(page);
    await model.release();
    await expect(sectionRows(page, "Model")).toHaveCount(1);

    await stopButton(page).click();

    const kept = async () => {
      await expect(sectionRows(page, "Model")).toHaveText([/^Asha Rao/]);
      await expect(section(page, "Model")).toContainText("The model read 1 of 3 parts of the text.");
    };
    await kept();
    await saved(page);
    await page.reload();
    await show(page, "letter.txt");
    await kept();
  });

  test("a reload before the first part is read says the model read none of the text", async ({ page }) => {
    await reading(page);
    await saved(page);

    await page.reload();
    await show(page, "letter.txt");

    await expect(messageWith(page, "The model stopped before it read any of the text.")).toBeVisible();
  });

  test("a reload while the model reads keeps the parts read", async ({ page }) => {
    const model = await reading(page);
    await model.release();
    await model.release();
    await expect(sectionRows(page, "Model")).toHaveCount(2);
    await saved(page);

    await page.reload();
    await show(page, "letter.txt");

    await expect(sectionRows(page, "Model")).toHaveCount(2);
    await expect(section(page, "Model")).toContainText("The model read 2 of 3 parts of the text.");
  });
});
