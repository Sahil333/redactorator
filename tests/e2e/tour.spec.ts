import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import { accountButton, countedFor, newIdentity, signedOut, signInAs } from "./account";
import { marks } from "./app";

// The tour of the workbench (docs/designs/walkthrough.md). Every test signs in an account of its
// own, as a person who has not answered the tour's offer, so none sees another's answer.
test.use(signedOut);
// A tour takes some seconds a step.
test.describe.configure({ timeout: 120_000 });

/** Every step's caption, in order, as section 3 of the design gives them. */
const captions = [
  "A project groups related documents.",
  "Hide a name once: hidden in all.",
  "This is your demo project.",
  "Select a name to hide it.",
  "Say what it is.",
  "Your marks are listed here.",
  "Pick the countries to look for.",
  "Save them for this project.",
  "Auto finds the rest.",
  "Download our ML model to detect more.",
  "Untick what should stay.",
  "Drag an edge to fix one.",
  "Accept to mark them.",
  "Redact removes them for good.",
  "Or swap them for stand-ins.",
  "Approve when it's right.",
  "Download saves the cleaned file.",
] as const;

const offer = (page: Page) => page.getByRole("dialog", { name: "Take a 2-minute tour?" });
const pill = (page: Page) => page.getByRole("group", { name: "Tour" });
/** What a screen reader is told of the step in view: the tour's live region. */
const said = (page: Page) => page.locator('p[aria-live="polite"]').filter({ hasText: /^(Step \d+ of 17: |That's it)/ });
const projectsHeading = (page: Page) => page.getByRole("heading", { name: /^(Projects|Hide personal data)/ });
const demoProject = (page: Page) => page.getByRole("button", { name: "Demo project", exact: true });
const findings = (page: Page) => page.getByRole("complementary", { name: "Findings" }).getByRole("listitem");
const findingRow = (page: Page, text: string) => page.getByRole("complementary", { name: "Findings" }).locator(`li[data-text="${text}"]`);

/** Signs a new account in, which has not answered the offer, and waits for the projects page. */
async function newAccount(page: Page, person = newIdentity("email")) {
  await signInAs(page, person, { offer: true });
  await expect(projectsHeading(page)).toBeVisible();
  return person;
}

/** Answers the offer with Start, and waits for the first step. */
async function started(page: Page) {
  await offer(page).getByRole("button", { name: "Start" }).click();
  await atStep(page, 1);
}

/** Waits for step `n`, counted from 1, to be in view; a step takes some seconds to play. */
const atStep = (page: Page, n: number) => expect(said(page)).toHaveText(`Step ${n} of 17: ${captions[n - 1] ?? ""}`, { timeout: 30_000 });

/** A step's act takes a moment once its caption shows. */
const acted = expect.configure({ timeout: 15_000 });

/** The check that a step did what it says, before the test moves on with Next; by step, counted from 1. */
const done: Readonly<Record<number, (page: Page) => Promise<void>>> = {
  2: async (page) => {
    await acted(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Demo project");
    await acted(page.getByRole("tab", { selected: true })).toHaveText(/demo-letter\.pdf/);
  },
  3: async (page) => acted(page.getByRole("img", { name: "Page 1" })).toBeVisible(),
  4: async (page) => acted(page.getByRole("combobox", { name: "Type for this mark" })).toBeVisible(),
  5: async (page) => {
    await acted(marks(page)).toHaveCount(1);
    await acted(marks(page).first()).toContainText("Amara Okafor");
    await acted(marks(page).first()).toContainText("Person");
  },
  7: async (page) => acted(page.getByRole("checkbox", { name: "United Kingdom" })).toBeChecked(),
  8: async (page) => acted(page.getByRole("button", { name: "Patterns: UK" })).toBeVisible(),
  9: async (page) => {
    await acted(findings(page)).toHaveCount(5);
    await acted(page.getByRole("complementary", { name: "Findings" }).getByRole("button", { name: "Accept", exact: true })).toBeEnabled();
  },
  11: async (page) => {
    await acted(findingRow(page, "office@example.org").getByRole("checkbox")).not.toBeChecked();
    await acted(findingRow(page, "+44 161 496 0000").getByRole("checkbox")).not.toBeChecked();
    await acted(findingRow(page, "amara.okafor@example.com").getByRole("checkbox")).toBeChecked();
  },
  12: async (page) => acted(page.getByRole("slider", { name: /^End / })).toHaveAttribute("aria-valuetext", /ext\. 214$/),
  13: async (page) => {
    await acted(marks(page)).toHaveCount(4);
    await acted(marks(page)).toContainText(["Amara Okafor", "amara.okafor@example.com", "+44 20 7946 0123 ext. 214", "CE 29 48 61 B"]);
  },
  14: async (page) => acted(page.getByRole("button", { name: "Show original pages" })).toHaveAttribute("aria-pressed", "true"),
  15: async (page) => acted(page.getByRole("radio", { name: "Pseudonymise" })).toBeChecked(),
  16: async (page) => acted(page.getByRole("banner").getByText("Approved", { exact: true })).toBeVisible(),
};

/** Plays every step from the one in view, checking each did its work before pressing Next. */
async function playThrough(page: Page) {
  for (let n = 1; n <= captions.length; n++) {
    await atStep(page, n);
    await done[n]?.(page);
    await pill(page).getByRole("button", { name: "Next" }).click();
  }
  await expect(said(page)).toHaveText("That's it. The demo is deleted.", { timeout: 30_000 });
}

test("a new account is offered the tour once: No thanks starts nothing, and the offer does not come back after a reload or in another browser", async ({ page, browser }) => {
  const person = await newAccount(page);
  await expect(offer(page)).toContainText("We'll use a demo project, deleted at the end.");
  await expect(offer(page).getByRole("button", { name: "No thanks" })).toBeFocused();

  await offer(page).getByRole("button", { name: "No thanks" }).click();
  await expect(offer(page)).toHaveCount(0);
  await expect(pill(page)).toHaveCount(0);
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
  await expect(pill(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await expect(offer(page)).toHaveCount(0);
});

test("Start plays every step on a demo project, with patterns alone and no claim, sending nothing but the answer; Finish deletes the demo", async ({ page }) => {
  const person = await newAccount(page);
  const sent: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    sent.push(`${request.method()} ${url.origin === new URL(page.url()).origin ? url.pathname : url.href} ${request.postData() ?? ""}`.trim());
  });
  await started(page);
  await expect(pill(page).getByRole("button", { name: "Pause" })).toBeFocused();

  await playThrough(page);
  await expect(page.getByRole("dialog", { name: "Download the model?" })).toHaveCount(0);

  await pill(page).getByRole("button", { name: "Finish" }).click();
  await expect(pill(page)).toHaveCount(0);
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

test("Leave, and Escape, end the tour part way and delete the demo with no notice; Pause holds a step and Play goes on", async ({ page }) => {
  await newAccount(page);
  await started(page);
  await atStep(page, 3);
  await pill(page).getByRole("button", { name: "Pause" }).click();
  await expect(pill(page).getByRole("button", { name: "Play" })).toBeVisible();
  // Well past a step's time, the step paused stays.
  await page.waitForTimeout(6000);
  await atStep(page, 3);
  await pill(page).getByRole("button", { name: "Play" }).click();
  await atStep(page, 4);

  await pill(page).getByRole("button", { name: "Leave the tour" }).click();
  await expect(pill(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toBeFocused();
  await expect(demoProject(page)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Notifications" }).getByRole("listitem")).toHaveCount(0);

  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Take the tour" }).click();
  await atStep(page, 3);
  await page.keyboard.press("Escape");
  await expect(pill(page)).toHaveCount(0);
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
  await atStep(tab, 3);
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
  await atStep(page, 3);
  await pill(page).getByRole("button", { name: "Leave the tour" }).click();
  await expect(pill(page)).toHaveCount(0);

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

test("by keyboard the pill's buttons are reached with Tab and keep focus from step to step, Escape leaves, and with less motion the pointer jumps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await newAccount(page);
  await page.keyboard.press("Tab");
  await expect(offer(page).getByRole("button", { name: "Start" })).toBeFocused();
  await page.keyboard.press("Enter");
  const tour = pill(page);
  await expect(tour.getByRole("button", { name: "Pause" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(tour.getByRole("button", { name: "Next" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(tour.getByRole("button", { name: "Leave the tour" })).toBeFocused();
  // A new step keeps focus where it was in the pill.
  await atStep(page, 3);
  await expect(tour.getByRole("button", { name: "Leave the tour" })).toBeFocused();
  const pointer: Locator = page.locator("[data-pointer]");
  await expect(pointer).toBeVisible();
  expect(await pointer.evaluate((element) => getComputedStyle(element).transitionDuration)).toBe("0s");

  await page.keyboard.press("Escape");
  await expect(tour).toHaveCount(0);
  await expect(projectsHeading(page)).toBeFocused();
});
