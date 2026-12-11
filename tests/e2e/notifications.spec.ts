// The notification area at the bottom-right of the pages, and its rules (docs/designs/auto-mode-polish.md, piece 2).
import { expect, type Page } from "@playwright/test";
import { dear, downloadButton, eyeButton, fixturePath, janeRoe, markText, notifications, oneWordPdf, openApp, openPdf, openSettings, saved, show } from "./app";
import { announced, chooseProfile, recordAnnouncements, runButton, stopButton } from "./auto";
import { test } from "./coverage";
import { delayApplied, failWrites, fakeDetection, refuseApply, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");
const nothingNew = "Auto mode found nothing new in this document.";
const stopped = "Stopped. Pages 1 to 1 were not searched.";

/** A detection worker that loads any packs and never answers a page. */
function neverAnswers(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
    else acted();
  });
}

/** A detection worker that answers the first page it is asked for a second later, with nothing found, and never answers another. */
function answersFirstPageLate(scope: DetectionWorkerScope, acted: () => void) {
  let asked = 0;
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    acted();
    asked += 1;
    if (asked === 1) setTimeout(() => scope.postMessage({ type: "hits", run: data.run, page: data.page, hits: [], errors: 0 }), 1000);
  });
}

const messages = (page: Page) => notifications(page).getByRole("listitem");
const message = (page: Page, text: string) => messages(page).filter({ hasText: text });

/** Runs Auto mode with a worker that never answers, and stops it: the run leaves "Stopped." and opens no panel. */
async function runAndStop(page: Page): Promise<void> {
  await runButton(page).click();
  await stopButton(page).click();
  await expect(message(page, stopped)).toHaveCount(1);
}

test("a message that reports success goes by itself after about six seconds, and is announced", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await expect(notifications(page)).toHaveAttribute("aria-live", "polite");

  await runButton(page).click();

  await expect(message(page, nothingNew)).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(message(page, nothingNew)).toBeVisible();
  await expect(message(page, nothingNew)).toHaveCount(0, { timeout: 5000 });
});

test("a success message stays while the pointer is over it, and goes once it leaves", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await message(page, nothingNew).hover();

  await page.waitForTimeout(8000);
  await expect(message(page, nothingNew)).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(message(page, nothingNew)).toHaveCount(0, { timeout: 9000 });
});

test("any other message stays until it is dismissed, and Dismiss works from the keyboard", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAndStop(page);

  await page.waitForTimeout(7000);
  await expect(message(page, stopped)).toBeVisible();
  await message(page, stopped).getByRole("button", { name: "Dismiss" }).focus();
  await page.keyboard.press("Enter");

  await expect(messages(page)).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Marks" }).getByRole("heading", { name: "Marks" })).toBeFocused();
});

test("a newer message of the same kind takes the place of the older", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAndStop(page);

  await runButton(page).click();
  // During the run the area shows nothing: no progress and no lock's line (owner, 11 December 2026).
  await expect(stopButton(page)).toBeVisible();
  await expect(messages(page)).toHaveCount(0);
  await stopButton(page).click();

  await expect(messages(page)).toHaveCount(1);
  await expect(message(page, stopped)).toHaveCount(1);
});

test("a cleaned file's Checked line takes the place of its refusal, goes by itself, and leaves the cleaned pages showing", async ({ page }) => {
  await refuseApply(page, [{ code: "apply-failed" }]);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await eyeButton(page).click();
  await expect(notifications(page).getByRole("alert")).toHaveText("The marks could not be applied. Try again.");
  await eyeButton(page).click();

  await expect(messages(page)).toHaveCount(1);
  await expect(message(page, "Checked: no text is left under the mark")).toContainText("This document isn't approved yet, so this is a preview.");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(messages(page)).toHaveCount(0, { timeout: 9000 });
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(downloadButton(page)).toHaveAccessibleName("Download preview");
});

test("opening another document puts away the messages; the first document's own come back with it", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf, oneWordPdf);
  await show(page, "auto-card.pdf");
  await chooseProfile(page, []);
  await runAndStop(page);
  await saved(page);
  await failWrites(page);
  await show(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await expect(message(page, "Your latest changes could not be saved.")).toHaveCount(1);
  await expect(message(page, stopped)).toHaveCount(0);

  await show(page, "auto-card.pdf");

  await expect(message(page, "Your latest changes could not be saved.")).toHaveCount(0);
  await expect(page.getByRole("banner").getByText("Not saved")).toBeVisible();
  await expect(message(page, stopped)).toHaveCount(1);
});

test("at most three messages show, newest at the bottom; older ones fold into a count that shows them", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await refuseApply(page, [{ code: "apply-failed" }]);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await runAndStop(page);
  await markText(page, 1, janeRoe, "Person");
  await eyeButton(page).click();
  await expect(message(page, "The marks could not be applied.")).toHaveCount(1);
  await saved(page);
  await failWrites(page);
  await markText(page, 1, dear, "Person");
  await expect(message(page, "Your latest changes could not be saved.")).toHaveCount(1);
  await (await openSettings(page, "Appearance")).getByText("White", { exact: true }).click();
  await page.keyboard.press("Escape");

  await expect(messages(page)).toHaveCount(3);
  await expect(messages(page).last()).toContainText("Your settings could not be saved.");
  await expect(messages(page).first()).toContainText("The marks could not be applied.");
  const more = page.getByRole("button", { name: "1 more" });
  await more.focus();
  await page.keyboard.press("Enter");

  await expect(messages(page)).toHaveCount(4);
  await expect(messages(page).first()).toContainText(stopped);
  await page.getByRole("button", { name: "Show fewer" }).click();
  await expect(messages(page)).toHaveCount(3);
});

test("a success message has a Dismiss too, which puts it away before it would go by itself", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(message(page, nothingNew)).toBeVisible();

  await message(page, nothingNew).getByRole("button", { name: "Dismiss" }).focus();
  await page.keyboard.press("Enter");

  await expect(messages(page)).toHaveCount(0);
});

test("a run shows no message while it goes: the Stop button's line grows with the pages, and each run is told to a screen reader as it starts", async ({ page }) => {
  await fakeDetection(page, answersFirstPageLate);
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  const said = await recordAnnouncements(page);
  await runButton(page).click();
  await expect(announced(page, "Auto is running on this document.")).toHaveCount(1);
  await expect(messages(page)).toHaveCount(0);

  // The first page answered, the run searches the second: its line grows, and the area still shows nothing.
  const line = stopButton(page).locator("span[aria-hidden='true']");
  await expect(line).toHaveAttribute("style", /width: 8\.3/);
  await expect(messages(page)).toHaveCount(0);
  await stopButton(page).click();
  await expect(message(page, "Stopped. Pages 2 to 12 were not searched.")).toHaveCount(1);

  await runButton(page).click();
  await expect(messages(page)).toHaveCount(0);
  // The stopped run's end is the line "Stopped. …", read out from the message area, so the hidden region says nothing more.
  await expect.poll(said).toEqual(["Auto is running on this document.", "Auto is running on this document."]);
});

test("the cleaned file's progress can be dismissed while it is made; the cleaned pages still come", async ({ page }) => {
  await delayApplied(page, 1500);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await eyeButton(page).click();
  const making = message(page, "Making and checking the cleaned file…");

  await making.getByRole("button", { name: "Dismiss" }).click();

  await expect(making).toHaveCount(0);
  await expect(message(page, "Checked: no text is left under the mark")).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
});
