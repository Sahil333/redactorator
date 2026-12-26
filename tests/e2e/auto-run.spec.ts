import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { approveButton, firstProject, fixturePath, janeRoe, marks, markText, notifications, oneWordPdf, openApp, openPdf, projectFile, saved, show } from "./app";
import { announced, chooseProfile, everythingMarked, findingOf, findingRows, findingsPanel, openProfileChooser, profileChooser, profileEntry, recordAnnouncements, recordNotifications, runButton, settle, stopButton } from "./auto";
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
  await runButton(page).click();
  await expect(profileChooser(page)).toBeVisible();
  // No run has started, so what the first found is still open.
  await expect(findingRows(page)).toHaveCount(1);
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
  await expect(runButton(page)).toBeEnabled();
  await expect(approveButton(page)).toBeEnabled();
});

test("a run that finds only values already in Marks shows no findings panel, says so in the message area, and holds nothing back", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  await settle(page);
  await expect(marks(page)).toHaveCount(1);
  await expect(notifications(page)).toContainText(everythingMarked);
  const said = await recordAnnouncements(page);

  await runButton(page).click();
  await expect.poll(said).toContain("Auto is running on this document.");
  await expect(runButton(page)).toBeVisible();

  await expect(notifications(page).getByText(everythingMarked, { exact: true })).toHaveCount(1);
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(1);
  // The message area is read out, so the end is not said again.
  expect((await said()).at(-1)).toBe("Auto is running on this document.");
  await expect(approveButton(page)).toBeEnabled();
});

test("a run started from the keyboard that opens the findings panel leaves focus on the button, which reads Auto again and can run again", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(findingRows(page)).toHaveCount(1);
  await expect(runButton(page)).toBeFocused();
  await expect(runButton(page)).toBeEnabled();
});

test("the finding is drawn on its page, and the document under review can be marked by hand, as others can", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf, oneWordPdf);
  await show(page, "auto-card.pdf");
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  await expect(page.locator("#page-1 [data-finding]")).toBeVisible();
  await expect(page.getByRole("application", { name: /^Page 1/ })).toHaveCount(1);
  for (const tool of await page.getByRole("group", { name: "Tool" }).getByRole("button").all()) await expect(tool).toBeEnabled();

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
