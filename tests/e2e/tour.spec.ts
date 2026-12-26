import { profileEntry, findingRows, runButton, sectionRows } from "./auto";
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import { accountButton, countedFor, newIdentity, signedOut, signInAs } from "./account";
import { marks, oneWordPdf, openPdf, valuesPanel } from "./app";

// The tour of the workbench (docs/designs/walkthrough.md). Every test signs in an account of its
// own, as a person who has not answered the tour's offer, so none sees another's answer.
test.use(signedOut);
// A tour takes some seconds a step.
test.describe.configure({ timeout: 120_000 });

/** Every step's text, in order, as section 3 of the design gives them. */
const texts = [
  "A project groups related documents. Hide a name in one, and the others ask about it.",
  "Tell Auto which countries' ID numbers to look for.",
  "Auto finds emails, phone and ID numbers. Download our AI model to find names too.",
  "Untick anything that should stay, like the firm's own email and phone.",
  "Drag the edges to adjust what Auto found.",
  "Auto missed a name? Drag across it, then choose what it is.",
  "Everything found or marked is in this list. Ticked values are hidden.",
  "Redact removes them for good. Pseudonymise swaps each for a stand-in, like PERSON_1.",
  "Approve when you're done. It saves this version for good.",
  "Download the cleaned file. To change something later, start a new version.",
] as const;
const endText = "That's it. The demo is deleted when you finish. Take the tour again from your account menu.";

const offer = (page: Page) => page.getByRole("dialog", { name: "Take a 2-minute tour?" });
/** The step's callout, with its text, Next or Finish, and Leave. */
const callout = (page: Page) => page.getByRole("group", { name: "Tour" });
const next = (page: Page) => callout(page).getByRole("button", { name: "Next" });
/** What a screen reader is told of the step in view: the tour's live region. */
const said = (page: Page) => page.locator('p[aria-live="polite"]').filter({ hasText: /^(Step \d+ of 10: |That's it)/ });
const projectsHeading = (page: Page) => page.getByRole("heading", { name: /^(Projects|Hide personal data)/ });
const demoProject = (page: Page) => page.getByRole("button", { name: "Demo project", exact: true });
const findingRow = (page: Page, text: string) => valuesPanel(page).locator(`li[data-text="${text}"]`);

/** Signs a new account in, which has not answered the offer, and waits for the projects page. */
async function newAccount(page: Page, person = newIdentity("email")) {
  await signInAs(page, person, { offer: true });
  await expect(projectsHeading(page)).toBeVisible();
  return person;
}

/** Waits for step `n`, counted from 1, to be in view; a step that makes the demo or runs Auto takes some seconds. */
const atStep = (page: Page, n: number) => expect(said(page)).toHaveText(`Step ${n} of 10: ${texts[n - 1] ?? ""}`, { timeout: 30_000 });

/** Answers the offer with Start, and waits for the first step. */
async function started(page: Page) {
  await offer(page).getByRole("button", { name: "Start" }).click();
  await atStep(page, 1);
}

/** A step's act takes a moment once its text shows. */
const acted = expect.configure({ timeout: 15_000 });

/** The check that a step did what it says, before the test moves on with Next; by step, counted from 1. */
const done: Readonly<Record<number, (page: Page) => Promise<void>>> = {
  2: async (page) => {
    await acted(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Demo project");
    await acted(profileEntry(page)).toHaveAccessibleDescription("United Kingdom, India, Finance, Legal · Model: 7 kinds");
  },
  3: async (page) => {
    await acted(findingRows(page)).toHaveCount(5);
    await acted(runButton(page)).toBeVisible();
  },
  4: async (page) => {
    await acted(findingRow(page, "office@example.org").getByRole("checkbox")).not.toBeChecked();
    await acted(findingRow(page, "+44 161 496 0000").getByRole("checkbox")).not.toBeChecked();
    await acted(findingRow(page, "amara.okafor@example.com").getByRole("checkbox")).toBeChecked();
  },
  5: async (page) => acted(page.getByRole("slider", { name: /^End / })).toHaveAttribute("aria-valuetext", /ext\. 214$/),
  6: async (page) => {
    await acted(sectionRows(page, "Manual")).toHaveText([/Amara Okafor.*Person/]);
  },
  8: async (page) => {
    await acted(page.getByRole("button", { name: "Show original pages" })).toHaveAttribute("aria-pressed", "true");
    await acted(page.getByRole("radio", { name: "Pseudonymise" })).toBeChecked();
  },
  9: async (page) => {
    await acted(page.getByRole("region", { name: "Phase" }).locator('li[aria-current="step"]').filter({ hasText: "Approved" })).toBeVisible();
    // Approving took what Auto found with it, the firm's own email and phone left visible.
    await acted(marks(page)).toHaveCount(6);
    for (const value of ["Amara Okafor", "amara.okafor@example.com", "+44 20 7946 0123 ext. 214", "CE 29 48 61 B"]) await acted(marks(page).filter({ hasText: value })).not.toContainText("left visible");
    await acted(marks(page).filter({ hasText: "left visible" })).toHaveCount(2);
  },
};

/** Plays every step, checking each did its work and stays on it until Next, then presses Next. */
async function playThrough(page: Page) {
  for (let n = 1; n <= texts.length; n++) {
    await atStep(page, n);
    await done[n]?.(page);
    await next(page).click();
  }
  await expect(said(page)).toHaveText(endText);
}

test("a new account is offered the tour once: No thanks starts nothing, and the offer does not come back after a reload or in another browser", async ({ page, browser }) => {
  const person = await newAccount(page);
  await expect(offer(page)).toContainText("We'll use a demo project, deleted at the end.");
  await expect(offer(page).getByRole("button", { name: "No thanks" })).toBeFocused();

  await offer(page).getByRole("button", { name: "No thanks" }).click();
  await expect(offer(page)).toHaveCount(0);
  await expect(callout(page)).toHaveCount(0);
  await expect(page.getByLabel("Choose files")).toBeEnabled();

  await page.reload();
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await expect(offer(page)).toHaveCount(0);

  const elsewhere = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const other = await elsewhere.newPage();
  await signInAs(other, person, { offer: true });
  await expect(other.getByLabel("Choose files")).toBeEnabled();
  await expect(offer(other)).toHaveCount(0);
  await elsewhere.close();
});

test("Escape on the offer is No thanks", async ({ page }) => {
  await newAccount(page);
  await expect(offer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(offer(page)).toHaveCount(0);
  await expect(callout(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await expect(offer(page)).toHaveCount(0);
});


test("the first step lights the home page's steps for a new account, and its projects for one that has some", async ({ page }) => {
  await newAccount(page);
  await started(page);
  const lit = page.locator('[data-tour="projects"]');
  await expect(lit).toHaveCount(1);
  await expect(lit).toBeVisible();
  await expect(lit).toContainText("Add documents");
  await expect(lit).toContainText("Review what to hide");
  await expect(lit).toContainText("Approve and download");
  await callout(page).getByRole("button", { name: "Leave" }).click();

  // With a project, the steps fold away under "How it works", and the projects are lit.
  await openPdf(page, oneWordPdf);
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByText("How it works")).toBeVisible();
  await expect(page.getByText("Review what to hide")).toBeHidden();
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Take the tour" }).click();
  await atStep(page, 1);
  await expect(lit).toHaveCount(1);
  await expect(lit).toBeVisible();
  await expect(lit).toContainText("Unnamed (1)");
});

test("Start plays every step on a demo project with real drags, waits for Next at each, uses patterns alone and no claim, and sends nothing but the answer; Finish deletes the demo", async ({ page }) => {
  const person = await newAccount(page);
  const sent: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    sent.push(`${request.method()} ${url.origin === new URL(page.url()).origin ? url.pathname : url.href} ${request.postData() ?? ""}`.trim());
  });
  await started(page);
  await expect(next(page)).toBeFocused();
  await expect(callout(page)).toContainText(texts[0]);
  await expect(callout(page)).toContainText("1 of 10");
  await expect(callout(page).getByRole("button", { name: /^(Pause|Play)$/ })).toHaveCount(0);
  // Nothing moves on by itself.
  await page.waitForTimeout(6000);
  await atStep(page, 1);

  await playThrough(page);
  await expect(page.getByRole("dialog", { name: "Download the model?" })).toHaveCount(0);
  await expect(callout(page)).toContainText(endText);
  // The end has no step count of its own.
  await expect(callout(page)).not.toContainText(" of 10");

  await callout(page).getByRole("button", { name: "Finish" }).click();
  await expect(callout(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toBeFocused();
  await expect(demoProject(page)).toHaveCount(0);

  // The demo letter is free: nothing was counted, and the account still has all 10.
  expect(countedFor(person.email)).toBe(0);
  const answers = sent.filter((line) => line.includes("/api/") || !line.startsWith("GET /"));
  expect(answers.every((line) => line === "GET /api/v1/account" || line === 'POST /api/v1/account/tour {"tour":"answered"}')).toBe(true);
  expect(answers).toContain('POST /api/v1/account/tour {"tour":"answered"}');
  expect(sent.some((line) => line.includes("/models/"))).toBe(false);
  expect(sent).toContain("GET /demo-letter.pdf");
});

test("Leave, and Escape, end the tour part way and delete the demo with no notice", async ({ page }) => {
  await newAccount(page);
  await started(page);
  await next(page).click();
  await atStep(page, 2);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Demo project");

  await callout(page).getByRole("button", { name: "Leave" }).click();
  await expect(callout(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toBeFocused();
  await expect(demoProject(page)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Notifications" }).getByRole("listitem")).toHaveCount(0);

  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Take the tour" }).click();
  await atStep(page, 1);
  await next(page).click();
  await atStep(page, 2);
  await page.keyboard.press("Escape");
  await expect(callout(page)).toHaveCount(0);
  await expect(demoProject(page)).toHaveCount(0);
});

test("a demo project left by a closed tab is deleted the next time the app starts", async ({ page, context }) => {
  await newAccount(page);
  await offer(page).getByRole("button", { name: "No thanks" }).click();
  // The tour plays in a second tab, which is closed part way; the test's own tab stays for the coverage count.
  const tab = await context.newPage();
  await tab.goto("/");
  await accountButton(tab).click();
  await tab.getByRole("menuitem", { name: "Take the tour" }).click();
  await atStep(tab, 1);
  await next(tab).click();
  await atStep(tab, 2);
  await expect(tab.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Demo project");
  await tab.close();

  // The address names no project, so the projects page shows; once the demo is gone it is the empty one.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hide personal data across a whole project" })).toBeVisible();
  await expect(demoProject(page)).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);
});

test("the account menu's tour button starts the tour from an open project, and its cross hides the button for good", async ({ page }) => {
  await newAccount(page);
  await offer(page).getByRole("button", { name: "No thanks" }).click();
  const menu = page.getByRole("menu", { name: /^Account: / });
  const takeTour = menu.getByRole("menuitem", { name: "Take the tour" });

  await accountButton(page).click();
  await expect(menu.getByRole("menuitem")).toHaveText(["Take the tour", "", "Upgrade", "Sign out"]);
  await expect(menu.getByRole("menuitem", { name: "Hide the tour button" })).toBeVisible();
  await expect(menu).toContainText("Free plan");
  await takeTour.click();
  await atStep(page, 1);
  await next(page).click();
  await atStep(page, 2);
  await callout(page).getByRole("button", { name: "Leave" }).click();
  await expect(callout(page)).toHaveCount(0);

  await accountButton(page).click();
  await menu.getByRole("menuitem", { name: "Hide the tour button" }).click();
  await expect(menu).toBeHidden();
  await accountButton(page).click();
  await expect(takeTour).toHaveCount(0);
  await expect(menu.getByRole("menuitem")).toHaveText(["Upgrade", "Sign out"]);

  await page.reload();
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await accountButton(page).click();
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await expect(takeTour).toHaveCount(0);
});

test("by keyboard the callout's buttons are reached with Tab, Next keeps focus from step to step, Escape leaves, and with less motion the pointer jumps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await newAccount(page);
  await page.keyboard.press("Tab");
  await expect(offer(page).getByRole("button", { name: "Start" })).toBeFocused();
  await page.keyboard.press("Enter");
  await atStep(page, 1);
  await expect(next(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(callout(page).getByRole("button", { name: "Leave" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(next(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await atStep(page, 2);
  await expect(next(page)).toBeFocused();
  // The pointer shows while the step drags across the name, and jumps there.
  const pointer: Locator = page.locator("[data-pointer]");
  await expect(pointer).toBeVisible({ timeout: 15_000 });
  expect(await pointer.evaluate((element) => getComputedStyle(element).transitionDuration)).toBe("0s");

  await page.keyboard.press("Escape");
  await expect(callout(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toBeFocused();
});
