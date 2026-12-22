import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { approveButton, firstProject, fixturePath, janeRoe, marks, markText, notifications, oneWordPdf, openApp, openPdf, projectFile, saved, show } from "./app";
import { accept, announced, chooseProfile, endEmptyReview, everythingMarked, findingOf, findingRows, findingsPanel, openProfileChooser, profileChooser, profileEntry, recordAnnouncements, recordNotifications, runButton, stopButton } from "./auto";
import { fakeDetection, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const card = "4111 1111 1111 1111";
const nearMiss = "4111 1111 1111 1112";

async function storedProfile(page: Page): Promise<unknown> {
  await saved(page);
  const project = await projectFile(page, firstProject);
  return typeof project === "object" && project !== null ? Reflect.get(project, "profile") : undefined;
}

/** A detection worker that loads any packs and never answers a page. */
function neverAnswers(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
    else acted();
  });
}

test("the first run on a new project opens the patterns popover; Save stores the answer and runs", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);

  await runButton(page).click();
  const chooser = profileChooser(page);
  await expect(chooser).toBeVisible();
  for (const box of await chooser.getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  await chooser.getByRole("checkbox", { name: "India" }).check();
  await chooser.getByRole("button", { name: "Save" }).click();

  await expect(findingRows(page)).toHaveCount(1);
  expect(await storedProfile(page)).toEqual({ countries: ["in"], industries: [] });
  await expect(profileEntry(page)).toHaveText("India");
});

test("on the first run, Run once with these runs with the choice and stores nothing, so the next run asks again", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);

  await runButton(page).click();
  const chooser = profileChooser(page);
  await chooser.getByRole("checkbox", { name: "Finance" }).check();
  await chooser.getByRole("button", { name: "Run once with these" }).click();

  await expect(findingRows(page)).toHaveCount(1);
  expect(await storedProfile(page)).toBeUndefined();
  await expect(profileEntry(page)).toHaveText("Universal only");
  await findingsPanel(page).getByRole("button", { name: "Close" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await runButton(page).click();
  await expect(profileChooser(page)).toBeVisible();
  for (const box of await profileChooser(page).getByRole("checkbox").all()) await expect(box).not.toBeChecked();
});

test("a run is told to a screen reader as it starts and ends, with nothing in the message area, then lists the card number in the findings panel, ticked, and not the near-miss", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  const said = await recordAnnouncements(page);
  const shown = await recordNotifications(page);

  await runButton(page).click();

  const panel = findingsPanel(page);
  await expect(findingRows(page)).toHaveCount(1);
  expect(await said()).toEqual(["Auto is running on this document.", "Auto has finished: 1 finding to review."]);
  expect((await shown()).filter((text) => text !== "")).toEqual([]);
  // The marks panel is under its own tab, behind this one.
  await expect(page.getByRole("complementary", { name: "Marks" })).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: "Findings" })).toBeVisible();
  await expect(panel).toContainText("1 finding");
  await expect(panel).not.toContainText("removed only once");
  const row = findingRows(page).first();
  expect(await findingOf(row)).toEqual({ text: card, identifier: "payment-card", places: 1 });
  await expect(row).toContainText("Payment card");
  await expect(row).toContainText(card);
  await expect(row).toContainText("1 place");
  await expect(row).toContainText("passed its check");
  await expect(row.getByRole("checkbox", { name: `Payment card ${card}` })).toBeChecked();
  await expect(panel).not.toContainText(nearMiss);
  await expect(panel.getByRole("button", { name: "Accept" })).toBeEnabled();
  await expect(panel.getByRole("button", { name: "Close" })).toBeEnabled();
  await expect(runButton(page)).toBeDisabled();
});

test("a second run on a finished document opens an empty review, says that everything found is marked, and holds Approve until it is ended", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await accept(page, 1);
  await expect(findingsPanel(page)).toHaveCount(0);
  const said = await recordAnnouncements(page);
  const shown = await recordNotifications(page);

  await runButton(page).click();

  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await expect(findingRows(page)).toHaveCount(0);
  // The region still says how the first run ended until the second starts.
  expect((await said()).slice(-2)).toEqual(["Auto is running on this document.", "Auto has finished. Everything Auto found is marked."]);
  expect((await shown()).filter((text) => text !== "")).toEqual([]);
  await expect(approveButton(page)).toBeDisabled();
  await endEmptyReview(page, "Close");
  await expect(marks(page)).toHaveCount(1);
  await expect(approveButton(page)).toBeEnabled();
});

test("a run started from the keyboard that opens the findings panel gives the panel's heading focus", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(findingRows(page)).toHaveCount(1);
  await expect(findingsPanel(page).getByRole("heading").first()).toBeFocused();
  await expect(runButton(page)).toBeDisabled();
});

test("the finding is drawn on its page, hand marking is off while it is reviewed, and other documents stay markable", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf, oneWordPdf);
  await show(page, "auto-card.pdf");
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  await expect(page.locator("#page-1 [data-finding]")).toBeVisible();
  await expect(page.getByRole("application", { name: /^Page 1/ })).toHaveCount(0);
  for (const tool of await page.getByRole("group", { name: "Tool" }).getByRole("button").all()) await expect(tool).toBeDisabled();

  await show(page, "one-word.pdf");
  await expect(findingsPanel(page)).toHaveCount(0);
  await markText(page, 1, janeRoe, "Person");
  await expect(marks(page)).toHaveCount(1);

  await show(page, "auto-card.pdf");
  await expect(findingRows(page)).toHaveCount(1);
});

test("Stop ends a run whose page never answers, says which pages were not searched, and lets the document be approved", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);

  await runButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(announced(page, "Auto is running on this document.")).toHaveCount(1);
  await expect(stopButton(page)).toBeFocused();
  await expect(approveButton(page)).toBeDisabled();
  await page.keyboard.press("Enter");

  await expect(notifications(page)).toContainText("Stopped. Pages 1 to 1 were not searched.");
  // That line is read out, so the end is not said again, and the region no longer says the run is going.
  await expect(announced(page, "Auto")).toHaveCount(0);
  await expect(runButton(page)).toBeFocused();
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Marks" })).toBeVisible();
  await expect(approveButton(page)).toBeEnabled();
});

test("a run for this run only uses its own choices and leaves the project's profile as it was", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, ["United States"]);

  const chooser = await openProfileChooser(page);
  await expect(chooser.getByRole("checkbox", { name: "United States" })).toBeChecked();
  await chooser.getByRole("checkbox", { name: "United States" }).uncheck();
  await chooser.getByRole("checkbox", { name: "India" }).check();
  await chooser.getByRole("checkbox", { name: "Finance" }).check();
  await chooser.getByRole("button", { name: "Run once with these" }).click();

  await expect(findingRows(page)).toHaveCount(1);
  expect(await storedProfile(page)).toEqual({ countries: ["us"], industries: [] });
  await expect(profileEntry(page)).toHaveText("US");
});

test("closing the project during a run stops it, and the project opens again with no run and no findings", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(announced(page, "Auto is running on this document.")).toHaveCount(1);

  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: firstProject, exact: true }).click();

  await expect(page.getByRole("complementary", { name: "Marks" })).toBeVisible();
  await expect(runButton(page)).toBeEnabled();
  await expect(announced(page, "Auto is running")).toHaveCount(0);
  await expect(findingsPanel(page)).toHaveCount(0);
});
