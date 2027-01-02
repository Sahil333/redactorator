import { choiceOf, openProfileChooser, profileChooser, profileEntry, runAuto, runButton } from "./auto";
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import { accountButton, countedFor, newIdentity, signedOut, signInAs, signOut } from "./account";
import { approvalDialog, approve, crossPagePdf, currentStep, documentButtons, downloadButton, eyeButton, fixturePath, inExplorer, modeButton, notifications, openPdf, openSettings, oneWordPdf, phaseBand, pickDownload, proposalGate, saved, saveFile, standInForSaveDialog, twoPagePdf, valuesPanel } from "./app";
import { pasteDialog } from "./clipboard";
import { checkInNow, deleteButton, filesUnder, goHome, moveButton, movePage, offer as signInOffer, openAsVisitor, openWith, visitorMenuButton, visitorProjects } from "./visitors";

// The tour of the workbench (docs/designs/walkthrough.md). Every test signs in an account of its
// own, as a person who has not answered the tour's offer, so none sees another's answer.
test.use(signedOut);
// A tour takes some seconds a step.
test.describe.configure({ timeout: 200_000, mode: "parallel" });

/** Every step's text, in order, as section 3 of the design gives them. */
const texts = [
  "A project keeps documents that belong together, like this letter and its invoice.",
  "Each document starts at Auto, which automatically finds sensitive data. Choose the Auto settings that suit you, then Run Auto.",
  "Now you review. Untick what should stay, like the firm's own email and phone.",
  "Auto missed a name? Drag across it, then choose what it is.",
  "Edit what Auto found. Join an address split across boxes with Merge with… in its ⋯ menu. Drag an edge to hide more, or less.",
  "See the result: blacked out, or swapped for stand-ins like PERSON_1.",
  "Approve when it looks right. This version is kept as it is.",
  "The invoice has the same name and address. After Auto, it asks if you want them hidden there too.",
  "Download the cleaned letter. To change it later, start a new version.",
] as const;
const endText = "That's it. The demo is deleted when you finish. Take the tour again from your account menu.";
const visitorEndText = "That's it. The demo is deleted when you finish. Take the tour again from the menu.";
const [client, address, firmEmail, firmPhone] = ["Amara Okafor", "14 Orchard Lane Bath BA1 2QF", "office@example.org", "+44 161 496 0000"];
const [phone, wholePhone] = ["+44 20 7946 0123", "+44 20 7946 0123 ext. 214"];
const addressParts = ["14 Orchard Lane", "Bath", "BA1 2QF"];

const offer = (page: Page) => page.getByRole("dialog", { name: "Take a 2-minute tour?" });
/** The tour's dialog, over the whole window: its callout, with the step's text, Pause, Leave, and Next or Finish. */
const tour = (page: Page) => page.getByRole("dialog", { name: "Tour", exact: true });
const callout = (page: Page) => page.locator("[data-callout]");
const next = (page: Page) => tour(page).getByRole("button", { name: "Next" });
const leave = (page: Page) => tour(page).getByRole("button", { name: "Leave" });
const pointer = (page: Page) => page.locator("[data-pointer]");
/** What a screen reader is told of the step in view: the tour's live region. */
const said = (page: Page) => tour(page).locator('p[aria-live="polite"]');
const projectsHeading = (page: Page) => page.getByRole("heading", { name: /^(Projects|Hide personal data)/ });
const demoProject = (page: Page) => page.getByRole("button", { name: "Demo project", exact: true });
/** The row of the list of values named `name`, and its box. */
const row = (page: Page, name: string) => valuesPanel(page).locator("li[data-row]").filter({ has: page.locator(`a[title="${name}"]`) });
const box = (page: Page, name: string) => row(page, name).getByRole("checkbox").first();

/** Signs a new account in, which has not answered the offer, and waits for the projects page. */
async function newAccount(page: Page, person = newIdentity("email")) {
  await signInAs(page, person, { offer: true });
  await expect(projectsHeading(page)).toBeVisible();
  return person;
}

/** Waits for step `n`, counted from 1, to be in view with its text; a step that makes the demo or its file takes some seconds. */
async function atStep(page: Page, n: number) {
  await expect(said(page)).toHaveText(`Step ${n} of 9: ${texts[n - 1] ?? ""}`, { timeout: 30_000 });
  await expect(callout(page)).toHaveCSS("opacity", "1", { timeout: 30_000 });
}

/** Answers the offer with Start, and waits for the first step. */
async function started(page: Page) {
  await offer(page).getByRole("button", { name: "Start" }).click();
  await atStep(page, 1);
}

/** Starts the tour again from the account menu, or the visitor's. */
async function takeTour(page: Page, menuButton = accountButton(page)) {
  await menuButton.click();
  await page.getByRole("menuitem", { name: "Take the tour" }).click();
  await atStep(page, 1);
}

/** Presses Next at each step before `n` as soon as its text shows. */
async function rushTo(page: Page, n: number, from = 1) {
  for (let step = from; step < n; step++) {
    await next(page).click();
    await atStep(page, step + 1);
  }
}

/** A step's act takes some seconds once its text shows. */
const acted = expect.configure({ timeout: 30_000 });

/** What a step has done as a pass ends, by step, counted from 1; the approval's last press comes with Next. */
const done: Readonly<Record<number, (page: Page) => Promise<void>>> = {
  2: async (page) => {
    await acted(profileEntry(page)).toHaveAccessibleDescription("United Kingdom, India, Finance, Legal · Model: 7 kinds");
    await acted(currentStep(page)).toContainText("In review");
    for (const value of [firmEmail, firmPhone, "CE 29 48 61 B", "amara.okafor@example.com", phone, ...addressParts]) await acted(box(page, value)).toBeChecked();
  },
  3: async (page) => {
    await acted(box(page, firmEmail)).not.toBeChecked();
    await acted(box(page, firmPhone)).not.toBeChecked();
    await acted(box(page, "amara.okafor@example.com")).toBeChecked();
  },
  4: async (page) => {
    await acted(row(page, client)).toHaveCount(1);
    await acted(row(page, client)).toContainText("Person");
  },
  5: async (page) => {
    await acted(row(page, address)).toContainText("Concatenate merge");
    for (const part of addressParts) await acted(row(page, part)).toHaveCount(0);
    await acted(row(page, wholePhone)).toHaveCount(1);
    await acted(row(page, phone)).toHaveCount(0);
  },
  6: async (page) => {
    await acted(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
    await acted(modeButton(page, "Pseudonymise")).toBeChecked();
  },
  7: async (page) => {
    await acted(approvalDialog(page)).toContainText("The file is ready.");
    await acted(approvalDialog(page)).toContainText("5 values hidden");
  },
  8: async (page) => {
    await acted(inExplorer(page, "demo-invoice.pdf")).toHaveAttribute("aria-current", "true");
    await acted(proposalGate(page)).toHaveCount(0);
    for (const value of [client, address]) await acted(row(page, value)).toContainText("From another document");
  },
};

/** How a step stands once it is put back, before it shows again. */
const putBack: Readonly<Record<number, (page: Page) => Promise<void>>> = {
  2: async (page) => {
    await acted(valuesPanel(page).locator("li[data-row]")).toHaveCount(0);
    await acted(currentStep(page)).toContainText("Not run yet");
    await acted(profileEntry(page)).toHaveAccessibleDescription("India, Finance, Legal · Model: 7 kinds");
    await acted(documentButtons(page)).toHaveText([/^demo-letter\.pdf/, /^demo-invoice\.pdf/]);
  },
  3: async (page) => {
    await acted(box(page, firmEmail)).toBeChecked();
    await acted(box(page, firmPhone)).toBeChecked();
  },
  4: async (page) => acted(row(page, client)).toHaveCount(0),
  5: async (page) => {
    for (const part of addressParts) await acted(row(page, part)).toHaveCount(1);
    await acted(row(page, phone)).toHaveCount(1);
  },
  6: async (page) => {
    await acted(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
    await acted(modeButton(page, "Redact")).toBeChecked();
  },
  7: async (page) => {
    await acted(approvalDialog(page)).toHaveCount(0);
    await acted(currentStep(page)).toContainText("In review");
  },
  8: async (page) => acted(proposalGate(page)).toBeVisible(),
};

/** The finished demo, as the last step and the end show it, however the steps before were hurried. */
async function expectFinished(page: Page) {
  await expect(currentStep(page)).toContainText("Approved");
  await expect(downloadButton(page)).toBeVisible();
  await expect(valuesPanel(page).locator("li[data-row]")).toHaveCount(7);
  for (const value of [client, address, "CE 29 48 61 B", "amara.okafor@example.com", wholePhone]) await expect(row(page, value)).not.toContainText("left visible");
  for (const value of [firmEmail, firmPhone]) await expect(row(page, value)).toContainText("left visible");
  await expect(inExplorer(page, "demo-letter.pdf")).toContainText("version 1");
  await expect(inExplorer(page, "demo-invoice.pdf")).toContainText("3 marks");
}

/** Every file the browser keeps for the app, by path, with a hash of what is in it. */
const everyStoredFile = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(async () => {
    const files: Record<string, string> = {};
    const walk = async (folder: FileSystemDirectoryHandle, path: string) => {
      for await (const [name, handle] of folder.entries()) {
        if (handle instanceof FileSystemDirectoryHandle) await walk(handle, `${path}${name}/`);
        if (handle instanceof FileSystemFileHandle) files[path + name] = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await (await handle.getFile()).arrayBuffer()))].join();
      }
    };
    await walk(await navigator.storage.getDirectory(), "");
    return files;
  });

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

test("Start plays every step on a demo project, with no question and no download of the model, and sends nothing but the answer and the reads of its two files; Finish deletes the demo", async ({ page }) => {
  const person = await newAccount(page);
  const sent: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    sent.push(`${request.method()} ${url.origin === new URL(page.url()).origin ? url.pathname : url.href} ${request.postData() ?? ""}`.trim());
  });
  await started(page);
  await expect(next(page)).toBeFocused();
  await expect(documentButtons(page)).toHaveText([/^demo-letter\.pdf/, /^demo-invoice\.pdf/]);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Demo project");
  // A step that only lights something has nothing to pause.
  await expect(tour(page).getByRole("button", { name: "Pause" })).toHaveCount(0);

  for (let n = 1; n <= texts.length; n++) {
    await atStep(page, n);
    await expect(callout(page)).toContainText(texts[n - 1] ?? "");
    await expect(callout(page)).toContainText(`${n} of 9`);
    await done[n]?.(page);
    await expect(page.getByRole("dialog", { name: "Download the model?" })).toHaveCount(0);
    if (n < texts.length) await next(page).click();
  }
  await expectFinished(page);
  await next(page).click();
  await expect(said(page)).toHaveText(endText);
  await expect(callout(page)).toContainText(endText);
  // The end has no step count of its own.
  await expect(callout(page)).not.toContainText(" of 9");

  // Finish is the one button left.
  await expect(tour(page).getByRole("button")).toHaveText(["Finish"]);
  await tour(page).getByRole("button", { name: "Finish" }).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toBeFocused();
  await expect(demoProject(page)).toHaveCount(0);

  // The demo's files are free: nothing was counted, and the account still has all 10.
  expect(countedFor(person.email)).toBe(0);
  const answers = sent.filter((line) => line.includes("/api/") || !line.startsWith("GET /"));
  expect(answers.every((line) => line === "GET /api/v1/account" || line === 'POST /api/v1/account/tour {"tour":"answered"}')).toBe(true);
  expect(answers).toContain('POST /api/v1/account/tour {"tour":"answered"}');
  expect(sent.some((line) => line.includes("/models/"))).toBe(false);
  expect(sent.filter((line) => line.endsWith(".pdf")).toSorted()).toEqual(["GET /demo-invoice.pdf", "GET /demo-letter.pdf"]);
});

/** Watches the callout and the light until `end`, which gives every place the callout and the first lit area stood, and what the callout covered of what the step lit or opened. */
async function watchCallout(page: Page): Promise<() => Promise<{ readonly places: readonly string[]; readonly lit: readonly string[]; readonly covered: readonly string[] }>> {
  const watching = await page.evaluateHandle(() => {
    const places = new Set<string>();
    const lit = new Set<string>();
    const covered = new Set<string>();
    const opened = { card: ".choices-card:popover-open", menu: '[role="menu"]:popover-open', picker: '[role="listbox"]', merge: '[role="dialog"][aria-label="Merge"] > *', approval: 'dialog[open]:not([aria-label="Tour"])', gate: "#proposal-gate", light: "[data-lit] > rect" };
    const look = () => {
      const at = document.querySelector("[data-callout]")?.getBoundingClientRect();
      const light = document.querySelector("[data-lit] > rect");
      if (at === undefined || light === null) return;
      lit.add(["x", "y", "width", "height"].map((side) => Math.round(Number(light.getAttribute(side)))).join());
      places.add([at.left, at.top, at.width, at.height].map(Math.round).join());
      if (at.left < 0 || at.top < 0 || at.right > innerWidth || at.bottom > innerHeight) covered.add("out of the window");
      for (const [name, selector] of Object.entries(opened)) {
        for (const element of document.querySelectorAll(selector)) {
          const { left, top, right, bottom, width } = element.getBoundingClientRect();
          if (width > 0 && at.left < right && left < at.right && at.top < bottom && top < at.bottom) covered.add(name);
        }
      }
    };
    const timer = setInterval(look, 50);
    return { places, lit, covered, timer };
  });
  return () =>
    watching.evaluate(({ places, lit, covered, timer }) => {
      clearInterval(timer);
      return { places: [...places], lit: [...lit], covered: [...covered] };
    });
}

for (const [width, height] of [[1440, 900], [1280, 800]] as const) {
  for (const steps of [[2, 3], [4], [5], [6, 7], [8]]) {
    test(`at ${width} pixels step${steps.length > 1 ? "s" : ""} ${steps.join(" and ")} repeat until Next, put back each time, and the callout stands still, in the window and clear of what the step lights and opens`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await newAccount(page);
      await started(page);
      let at = 1;
      for (const n of steps) {
        await rushTo(page, n, at);
        at = n;
        const watched = await watchCallout(page);
        await done[n]?.(page);
        // Step 5 is the longest, and shows again once here.
        for (let pass = 0; pass < (n === 5 ? 1 : 2); pass++) {
          await putBack[n]?.(page);
          await done[n]?.(page);
        }
        const { places, lit, covered } = await watched();
        expect(places).toHaveLength(1);
        // The documents go and come back, and the light never leaves the top bar and the band.
        if (n === 2) for (const area of lit) expect(Number(area.split(",")[3])).toBeGreaterThan(100);
        expect(covered).toEqual([]);
        await atStep(page, n);
      }
      await rushTo(page, 9, at);
      await expectFinished(page);
    });
  }
}

// The first pass of a step takes from 4 to 15 seconds; then it rests for 3, and shows again.
for (const [moments, name] of [
  [[0, 0, 0, 0, 0, 0, 0, 0, 0], "at once"],
  [[100, 1500, 1200, 1300, 1700, 1300, 1200, 1100, 100], "as the first press comes"],
  [[0, 3500, 2000, 2900, 7500, 2600, 2200, 3200, 0], "half way through"],
  [[0, 8000, 5200, 7200, 15800, 6300, 5500, 7800, 0], "late in the first pass, or as it rests"],
  [[0, 10700, 7700, 9700, 19500, 8700, 8200, 10000, 0], "as it is put back, or shows again"],
] as const) {
  test(`Next pressed ${name} leaves each step finished`, async ({ page }) => {
    await newAccount(page);
    await started(page);
    for (const [index, moment] of moments.entries()) {
      await atStep(page, index + 1);
      await page.waitForTimeout(moment);
      if (index < 8) await next(page).click();
    }
    await expectFinished(page);
    await next(page).click();
    await tour(page).getByRole("button", { name: "Finish" }).click();
    await expect(demoProject(page)).toHaveCount(0);
    await expect(notifications(page).getByRole("listitem")).toHaveCount(0);
  });
}

test("Leave, and Escape, at any moment end the tour, delete the demo with no notice, and leave settings, projects and the allowance as they were", async ({ page }) => {
  const person = await newAccount(page);
  await offer(page).getByRole("button", { name: "No thanks" }).click();
  // The user's own copy of the letter, in a project whose choices are not the demo's.
  await openPdf(page, fixturePath("app/public/demo-letter.pdf"));
  const card = await openProfileChooser(page);
  await card.getByRole("checkbox", { name: choiceOf("us")[0] ?? "" }).check();
  await card.getByRole("button", { name: "Save for this project" }).click();
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(projectsHeading(page)).toBeVisible();
  const before = await everyStoredFile(page);
  const counted = countedFor(person.email);

  for (const [n, moment, how] of [[1, 0, "Leave"], [2, 1700, "Escape"], [2, 10100, "Leave"], [4, 1600, "Leave"], [5, 12500, "Escape"], [7, 2500, "Escape"], [8, 2600, "Leave"]] as const) {
    await takeTour(page);
    await rushTo(page, n);
    await page.waitForTimeout(moment);
    if (how === "Leave") await leave(page).click();
    else await page.keyboard.press("Escape");
    await expect(tour(page)).toHaveCount(0);
    await expect(projectsHeading(page)).toBeFocused();
    await expect(demoProject(page)).toHaveCount(0);
    await expect(notifications(page).getByRole("listitem")).toHaveCount(0);
  }
  expect(await everyStoredFile(page)).toEqual(before);
  expect(countedFor(person.email)).toBe(counted);

  // The demo's own model goes with it: here Auto asks for the real one, as it would have before.
  await page.getByRole("button", { name: "Unnamed (1)", exact: true }).click();
  await runButton(page).click();
  await expect(page.getByRole("dialog", { name: "Download the model?" })).toBeVisible();
});

test("Back during the tour leaves it and deletes the demo, and no step acts on the project it goes back to", async ({ page }) => {
  await newAccount(page);
  await offer(page).getByRole("button", { name: "No thanks" }).click();
  await openPdf(page, fixturePath("app/public/demo-letter.pdf"));
  await expect(inExplorer(page, "demo-letter.pdf")).toBeVisible();
  const own = await profileEntry(page).getAttribute("title");
  await takeTour(page);
  await page.evaluate(() => history.go(-2));
  await expect(tour(page)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Unnamed (1)");
  // Longer than step 2 takes.
  await page.waitForTimeout(6000);
  await expect(currentStep(page)).toContainText("Not run yet");
  await expect(profileEntry(page)).toHaveAttribute("title", own ?? "");
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(projectsHeading(page)).toBeVisible();
  await expect(demoProject(page)).toHaveCount(0);
});

test("a reload during the tour shows the projects page, with the demo deleted, not opened as a project", async ({ page }) => {
  await newAccount(page);
  await started(page);
  await rushTo(page, 3);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hide personal data across a whole project" })).toBeVisible();
  await expect(demoProject(page)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
});

test("left while the demo is being made and started again at once, the tour plays, and neither demo is counted or kept", async ({ page }) => {
  // The first demo is held up while its second file is read.
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  await page.route("**/demo-invoice.pdf", async (route) => {
    if (reads++ === 0) await held;
    await route.continue();
  });
  const person = await newAccount(page);
  await offer(page).getByRole("button", { name: "Start" }).click();
  await expect.poll(() => reads).toBe(1);
  await page.keyboard.press("Escape");
  await expect(tour(page)).toHaveCount(0);
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Take the tour" }).click();
  release();
  await atStep(page, 1);
  await rushTo(page, 3);
  expect(countedFor(person.email)).toBe(0);
  await leave(page).click();
  await expect(page.getByRole("heading", { name: "Hide personal data across a whole project" })).toBeVisible();
});

test("a repeat of the approval gives the focus back to the button that had it", async ({ page }) => {
  await newAccount(page);
  await started(page);
  await rushTo(page, 7);
  await page.keyboard.press("Shift+Tab");
  await expect(leave(page)).toBeFocused();
  await done[7]?.(page);
  await expect(leave(page)).toBeFocused();
  await putBack[7]?.(page);
  await done[7]?.(page);
  await expect(leave(page)).toBeFocused();
});

test("the demo starts no download of the model for a user who agreed to it once and has it switched off", async ({ page, context }) => {
  await newAccount(page);
  await offer(page).getByRole("button", { name: "No thanks" }).click();
  await openPdf(page, oneWordPdf);
  await (await openSettings(page, "Auto")).getByRole("switch", { name: "Model" }).click();
  // The agreement of an earlier download, whose pieces are gone.
  await page.evaluate(async () => {
    const models = await (await navigator.storage.getDirectory()).getDirectoryHandle("models", { create: true });
    await models.getFileHandle("agreed", { create: true });
  });
  await page.goto("/");
  await expect(projectsHeading(page)).toBeVisible();
  const asked: string[] = [];
  context.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await takeTour(page);
  await rushTo(page, 3);
  await done[3]?.(page);
  expect(asked.filter((path) => path.startsWith("/models/"))).toEqual([]);
});

test("a demo file that can't be read stops the tour with a notice, and leaves no demo", async ({ page }) => {
  await page.route("**/demo-invoice.pdf", (route) => route.fulfill({ status: 404 }));
  await newAccount(page);
  await offer(page).getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("The tour stopped. You can take it again from your account menu.").first()).toBeVisible({ timeout: 30_000 });
  await expect(tour(page)).toHaveCount(0);
  await expect(demoProject(page)).toHaveCount(0);
});

test("a demo project left by a closed tab, or by a sign-out elsewhere, is deleted the next time the app starts", async ({ page, context }) => {
  const person = await newAccount(page);
  await offer(page).getByRole("button", { name: "No thanks" }).click();
  // The tour plays in a second tab, which is closed part way; the test's own tab stays for the coverage count.
  const tab = await context.newPage();
  await tab.goto("/");
  await takeTour(tab);
  await rushTo(tab, 3);
  await tab.close();
  // The address names no project, so the projects page shows; once the demo is gone it is the empty one.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hide personal data across a whole project" })).toBeVisible();
  await expect(demoProject(page)).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);

  await takeTour(page);
  await rushTo(page, 2);
  const elsewhere = await context.newPage();
  await elsewhere.goto("/");
  await signOut(elsewhere);
  await signInAs(elsewhere, person);
  await expect(projectsHeading(elsewhere)).toBeVisible();
  await elsewhere.close();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hide personal data across a whole project" })).toBeVisible();
  await expect(demoProject(page)).toHaveCount(0);
});

test("the account menu's tour button starts the tour from an open project, and its cross hides the button for good", async ({ page }) => {
  await newAccount(page);
  await offer(page).getByRole("button", { name: "No thanks" }).click();
  const menu = page.getByRole("menu", { name: /^Account: / });
  const takeTour = menu.getByRole("menuitem", { name: "Take the tour" });

  await openPdf(page, oneWordPdf);
  await expect(inExplorer(page, "one-word.pdf")).toBeVisible();
  await accountButton(page).click();
  await expect(menu.getByRole("menuitem")).toHaveText(["Take the tour", "", "Upgrade", "Sign out"]);
  await expect(menu.getByRole("menuitem", { name: "Hide the tour button" })).toBeVisible();
  await expect(menu).toContainText("Free plan");
  await takeTour.click();
  await atStep(page, 1);
  await leave(page).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Unnamed (1)", exact: true })).toBeVisible();

  await accountButton(page).click();
  await menu.getByRole("menuitem", { name: "Hide the tour button" }).click();
  await expect(menu).toBeHidden();
  await accountButton(page).click();
  await expect(takeTour).toHaveCount(0);
  await expect(menu.getByRole("menuitem")).toHaveText(["Upgrade", "Sign out"]);

  await page.reload();
  await expect(projectsHeading(page)).toBeVisible();
  await accountButton(page).click();
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await expect(takeTour).toHaveCount(0);
});

test("Next, and Leave, pressed as step 2 starts over: the step is left finished, and no demo is left", async ({ page }) => {
  const person = await newAccount(page);
  await started(page);
  // The still copy of the workbench stands while the documents go and come back.
  const swapping = () => page.waitForFunction(() => document.querySelector('body > div[aria-hidden="true"]') !== null, undefined, { polling: "raf", timeout: 15_000 });
  await rushTo(page, 2);
  await swapping();
  await next(page).click();
  await atStep(page, 3);
  await done[2]?.(page);
  await leave(page).click();
  await expect(tour(page)).toHaveCount(0);

  await takeTour(page);
  await rushTo(page, 2);
  await swapping();
  await leave(page).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Hide personal data across a whole project" })).toBeVisible();
  await expect(page.locator('body > div[aria-hidden="true"]')).toHaveCount(0);
  await expect(notifications(page).getByRole("listitem")).toHaveCount(0);
  expect(countedFor(person.email)).toBe(0);
});

test("each press shows a ring where the pointer stands, on what it presses, which is lit", async ({ page }) => {
  await newAccount(page);
  await started(page);
  await rushTo(page, 8);
  /** Whether the ring shows, its middle and every lit area. */
  const press = () =>
    page.evaluate(() => {
      const ring = document.querySelector("[data-press]");
      const { left, top, width, height } = ring?.getBoundingClientRect() ?? new DOMRect();
      const at = { x: left + width / 2, y: top + height / 2 };
      const holds = (of: Element | null | undefined) => {
        const box = of?.getBoundingClientRect();
        return box !== undefined && at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
      };
      const invoice = [...document.querySelectorAll("nav button")].find((button) => button.textContent?.startsWith("demo-invoice.pdf"));
      return { shows: ring !== null && Number(getComputedStyle(ring).opacity) > 0.9, onInvoice: holds(invoice), lit: [...document.querySelectorAll("[data-lit] > rect")].some(holds) };
    });
  await expect.poll(press, { intervals: [30], timeout: 10_000 }).toEqual({ shows: true, onInvoice: true, lit: true });
});

test("the light covers the type picker only while it is open", async ({ page }) => {
  await newAccount(page);
  await started(page);
  await rushTo(page, 4);
  const height = () => page.locator("[data-lit] > rect").first().evaluate((rect) => Number(rect.getAttribute("height")));
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect.poll(height).toBeGreaterThan(100);
  await done[4]?.(page);
  await expect.poll(height).toBeLessThan(40);
});

/** Where the pointer is on the screen, as a string to compare. */
const pointerAt = (page: Page) => pointer(page).evaluate((element) => { const { x, y } = element.getBoundingClientRect(); return `${x},${y}`; });

test("Pause stops the motion at once and says so, by mouse and keyboard; Play goes on; and Next works while paused", async ({ page }) => {
  await newAccount(page);
  await started(page);
  await rushTo(page, 2);
  // On its way to Auto settings.
  await expect(pointer(page)).toBeVisible();
  const status = tour(page).getByRole("status");
  await tour(page).getByRole("button", { name: "Pause" }).click();
  const play = tour(page).getByRole("button", { name: "Play" });
  await expect(play).toBeFocused();
  await expect(status).toHaveText("Paused.");
  // The browser takes a frame or two to hold the pointer.
  await page.waitForTimeout(250);
  const stopped = await pointerAt(page);
  const card = await profileChooser(page).isVisible();
  await page.waitForTimeout(2500);
  expect(await pointerAt(page)).toBe(stopped);
  expect(await profileChooser(page).isVisible()).toBe(card);

  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Playing.");
  // With the card open, Pause leaves it open, as a press never reaches the app under the tour.
  await expect(profileChooser(page)).toBeVisible();
  await tour(page).getByRole("button", { name: "Pause" }).click();
  await page.waitForTimeout(1000);
  await expect(profileChooser(page)).toBeVisible();
  await page.mouse.click(700, 700);
  await expect(profileChooser(page)).toBeVisible();

  // Next ends the pause, leaves the step finished, and the next step plays.
  await next(page).click();
  await atStep(page, 3);
  await expect(status).toHaveText("");
  await expect(profileEntry(page)).toHaveAccessibleDescription("United Kingdom, India, Finance, Legal · Model: 7 kinds");
  await done[3]?.(page);
  await putBack[3]?.(page);
});

test("by keyboard the callout's buttons are reached with Tab, Next keeps focus from step to step, and with less motion each step plays once, its pointer jumping, then stays still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await newAccount(page);
  await page.keyboard.press("Tab");
  await expect(offer(page).getByRole("button", { name: "Start" })).toBeFocused();
  await page.keyboard.press("Enter");
  await atStep(page, 1);
  await expect(next(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(leave(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(next(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await atStep(page, 2);
  await expect(next(page)).toBeFocused();
  // Pause stands after Next.
  await page.keyboard.press("Tab");
  await expect(tour(page).getByRole("button", { name: "Pause" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(next(page)).toBeFocused();
  await expect(pointer(page)).toBeVisible({ timeout: 15_000 });
  expect(await pointer(page).evaluate((element) => getComputedStyle(element).transitionDuration)).toBe("0s");
  await done[2]?.(page);
  // Once it is still there is nothing to pause, and nothing shows again.
  await expect(tour(page).getByRole("button", { name: "Pause" })).toHaveCount(0);
  await page.waitForTimeout(5000);
  await expect(pointer(page)).toBeHidden();
  await done[2]?.(page);

  // The dialog a step opens takes no focus from the tour for long.
  for (let n = 3; n <= 7; n++) {
    await page.keyboard.press("Enter");
    await atStep(page, n);
  }
  await done[7]?.(page);
  await expect(next(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tour(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toBeFocused();
});

test.describe("offline", () => {
  test.use({ serviceWorkers: "allow" });

  test("the tour plays to its end with the network off, its two files kept by the service worker", async ({ page, context }) => {
    await newAccount(page);
    await offer(page).getByRole("button", { name: "No thanks" }).click();
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    await page.reload();
    await expect(projectsHeading(page)).toBeVisible();
    await context.setOffline(true);
    await takeTour(page);
    await rushTo(page, 9);
    await expectFinished(page);
  });
});

// The tour for a visitor (docs/designs/try-before-sign-in.md, section 7): its offer, its answer, kept
// in the browser until the first account, and its demo, which is never taken for a project of theirs.
test.describe("as a visitor", () => {
  const tourItem = (page: Page) => page.getByRole("menuitem", { name: "Take the tour" });
  const takeVisitorTour = (page: Page) => takeTour(page, visitorMenuButton(page));
  const kept = (page: Page, key: string) => page.evaluate((key) => localStorage.getItem(key), key);
  const listed = (page: Page) => movePage(page).getByRole("listitem");
  const ownProject = (page: Page) => page.getByRole("button", { name: "Unnamed (1)", exact: true });

  /** The calls to the server from now on, in every tab, but the check-ins. */
  function callsTo(page: Page): readonly string[] {
    const calls: string[] = [];
    page.context().on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/api/") && pathname !== "/api/v1/account") calls.push(`${request.method()} ${pathname} ${request.postData() ?? ""}`.trim());
    });
    return calls;
  }

  /** Plays the tour in a tab of its own, up to step 2, and closes the tab: its demo is left behind. */
  async function leaveDemo(page: Page) {
    const tab = await page.context().newPage();
    await tab.goto("/");
    await takeVisitorTour(tab);
    await rushTo(tab, 2);
    await tab.close();
  }

  test("the first visit offers the tour once: the answer stays in the browser, and the menu's button goes for good with its cross", async ({ page }) => {
    const calls = callsTo(page);
    await openAsVisitor(page, { offer: true });
    await expect(offer(page)).toContainText("We'll use a demo project, deleted at the end.");
    await offer(page).getByRole("button", { name: "No thanks" }).click();
    await expect(offer(page)).toHaveCount(0);
    await checkInNow(page);
    await page.reload();
    await expect(page.getByLabel("Choose files")).toBeEnabled();
    await expect(offer(page)).toHaveCount(0);

    await visitorMenuButton(page).click();
    await expect(tourItem(page)).toBeFocused();
    await page.getByRole("menuitem", { name: "Hide the tour button" }).click();
    await expect(page.getByRole("menu")).toBeHidden();
    await page.reload();
    await expect(page.getByLabel("Choose files")).toBeEnabled();
    await visitorMenuButton(page).click();
    await expect(page.getByRole("menuitemradio")).toHaveCount(3);
    await expect(tourItem(page)).toHaveCount(0);
    await expect(offer(page)).toHaveCount(0);
    expect(calls).toEqual(['POST /api/v1/steps {"step":"visitor-opened"}']);
  });

  test("Start plays the tour to its end, its demo's file saved too, with none of the 3 used, no step sent, no offer to sign in, and a visitor's closing words", async ({ page }) => {
    const calls = callsTo(page);
    await openAsVisitor(page, { offer: true });
    await started(page);
    await rushTo(page, 9);
    await expectFinished(page);
    // No press of a person's reaches the app under the tour, so the page presses Download itself.
    await saveFile(page, () => page.locator('[role="menuitem"]', { hasText: "redacted" }).evaluateAll((items) => items.forEach((item) => item instanceof HTMLElement && item.click())));
    await expect(signInOffer(page)).toHaveCount(0);
    await next(page).click();
    await expect(said(page)).toHaveText(visitorEndText);
    await expect(callout(page)).toContainText(visitorEndText);
    await tour(page).getByRole("button", { name: "Finish" }).click();

    await expect(projectsHeading(page)).toBeFocused();
    await expect(page.getByText("You can add 3 documents without signing in")).toBeVisible();
    expect(await visitorProjects(page)).toEqual([]);
    expect(await kept(page, "tour-demo/visitor")).toBeNull();
    expect(calls).toEqual(['POST /api/v1/steps {"step":"visitor-opened"}']);
  });

  test("with the 3 documents used the tour still plays, and their project is as it was", async ({ page }) => {
    await openWith(page, oneWordPdf, twoPagePdf, crossPagePdf);
    await goHome(page);
    const before = await filesUnder(page, "visitor");
    const calls = callsTo(page);
    await takeVisitorTour(page);
    await rushTo(page, 4);
    await leave(page).click();
    await expect(tour(page)).toHaveCount(0);
    await expect(demoProject(page)).toHaveCount(0);
    await expect(page.getByText("You have added your 3 documents.")).toBeVisible();
    expect(await filesUnder(page, "visitor")).toEqual(before);
    expect(calls).toEqual([]);
  });

  test("a text copied or a file saved from the demo brings no offer to sign in and no step", async ({ page }) => {
    await openAsVisitor(page);
    const calls = callsTo(page);
    await page.getByRole("button", { name: "Paste text" }).click();
    await pasteDialog(page).getByRole("textbox", { name: "Text" }).fill("PAN: ABCPS1234F");
    await pasteDialog(page).getByRole("button", { name: "Add" }).click();
    await runAuto(page);
    await approve(page, undefined);
    const copy = phaseBand(page).getByRole("button", { name: /^Cop/ });
    await expect(copy).toBeVisible();
    // The tour's own demo holds no text, so this project is made to pass for it.
    await page.evaluate(() => localStorage.setItem("tour-demo/visitor", decodeURIComponent(location.hash.slice("#project=".length))));

    await copy.click();
    await page.getByRole("menuitem", { name: "Copy redacted" }).click();
    await expect(copy).toHaveText("Copied");
    await saveFile(page, () => pickDownload(page, "redacted"));
    await expect(signInOffer(page)).toHaveCount(0);

    // The same project, no longer the demo, brings both.
    await page.evaluate(() => localStorage.removeItem("tour-demo/visitor"));
    await standInForSaveDialog(page, "save");
    await pickDownload(page, "redacted");
    await expect(signInOffer(page)).toBeVisible();
    expect(calls).toEqual(['POST /api/v1/steps {"step":"visitor-added"}', 'POST /api/v1/steps {"step":"visitor-downloaded"}']);
  });

  for (const [answer, sent] of [["No thanks", "answered"], ["Hide the tour button", "hidden"]] as const) {
    test(`after "${answer}" the first account is not asked and is told "${sent}", once; a second account is asked for itself`, async ({ page, browser }) => {
      await openAsVisitor(page, { offer: true });
      await offer(page).getByRole("button", { name: "No thanks" }).click();
      if (sent === "hidden") {
        await visitorMenuButton(page).click();
        await page.getByRole("menuitem", { name: answer }).click();
      }
      const calls = callsTo(page);
      const told = () => calls.filter((call) => call.includes("/account/tour"));
      const person = await newAccount(page);
      await expect(page.getByLabel("Choose files")).toBeEnabled();
      await expect.poll(told).toEqual([`POST /api/v1/account/tour {"tour":"${sent}"}`]);
      await expect(offer(page)).toHaveCount(0);
      expect(await kept(page, "visitor-tour")).toBeNull();

      const elsewhere = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      const other = await elsewhere.newPage();
      await signInAs(other, person, { offer: true });
      await expect(other.getByLabel("Choose files")).toBeEnabled();
      await accountButton(other).click();
      await expect(other.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
      await expect(tourItem(other)).toHaveCount(sent === "hidden" ? 0 : 1);
      await expect(offer(other)).toHaveCount(0);
      await elsewhere.close();

      await signOut(page);
      await newAccount(page);
      await expect(offer(page)).toBeVisible();
      expect(told()).toHaveLength(1);
    });
  }

  test("an account that has answered keeps its own answer, and the visitor's is forgotten", async ({ page }) => {
    await openAsVisitor(page);
    await visitorMenuButton(page).click();
    await page.getByRole("menuitem", { name: "Hide the tour button" }).click();
    const calls = callsTo(page);
    await signInAs(page, newIdentity("email"));
    await expect(page.getByLabel("Choose files")).toBeEnabled();
    await accountButton(page).click();
    await expect(tourItem(page)).toBeVisible();
    expect(await kept(page, "visitor-tour")).toBeNull();
    expect(calls.filter((call) => call.includes("/account/tour"))).toEqual([]);
  });

  test("the move page passes on no answer until an account opens: signed out there, the next account gets it", async ({ page }) => {
    await openWith(page, oneWordPdf);
    await signInAs(page, newIdentity("email"), { offer: true });
    await movePage(page).getByRole("button", { name: "Sign out" }).click();
    await expect(movePage(page)).toHaveCount(0);
    expect(await kept(page, "visitor-tour")).toBe("answered");
    await signInAs(page, newIdentity("email"), { offer: true });
    await moveButton(page).click();
    await expect(accountButton(page)).toBeVisible();
    await expect.poll(() => kept(page, "visitor-tour")).toBeNull();
    await expect(ownProject(page)).toBeVisible();
    await expect(offer(page)).toHaveCount(0);
  });

  test("the offer and the sign-in dialog never show at once: the offer waits until the dialog is closed", async ({ page }) => {
    await openAsVisitor(page, { offer: true });
    await expect(offer(page)).toBeVisible();
    await page.goto("/?refused=sign-in-failed");
    const failed = page.getByRole("dialog", { name: "Sign-in did not finish" });
    await expect(failed).toBeVisible();
    await expect(page.getByLabel("Choose files")).toBeEnabled();
    await expect(offer(page)).toHaveCount(0);
    await failed.getByRole("button", { name: "Not now" }).click();
    await expect(offer(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
  });

  test("a demo that cannot be made stops the tour, in a visitor's words", async ({ page }) => {
    await page.route("**/demo-invoice.pdf", (route) => route.fulfill({ status: 404 }));
    await openAsVisitor(page, { offer: true });
    await offer(page).getByRole("button", { name: "Start" }).click();
    await expect(notifications(page)).toContainText("The tour stopped. You can take it again from the menu.", { timeout: 30_000 });
    expect(await visitorProjects(page)).toEqual([]);
  });

  for (const [answer, press] of [["Move", moveButton], ["Delete", deleteButton]] as const) {
    test(`a demo left by a closed tab is not listed on the move page, and ${answer} leaves none of it`, async ({ page }) => {
      await openWith(page, oneWordPdf);
      await goHome(page);
      await leaveDemo(page);
      expect(await visitorProjects(page)).toHaveLength(2);
      await signInAs(page, newIdentity("email"));
      await expect(listed(page)).toHaveText([/^Unnamed \(1\)/]);

      await press(page).click();

      await expect(accountButton(page)).toBeVisible();
      await expect(demoProject(page)).toHaveCount(0);
      if (answer === "Move") {
        await expect(ownProject(page)).toBeVisible();
        await expect.poll(() => visitorProjects(page)).toHaveLength(1);
      } else await expect(page.getByLabel("Choose files")).toBeEnabled();
      await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("tour-demo/")))).toEqual([]);
      if (answer === "Delete") expect(Object.keys(await everyStoredFile(page)).filter((path) => path.startsWith("visitor"))).toEqual([]);
    });
  }

  test("with no project but a demo left by a closed tab no page asks, and the demo is deleted", async ({ page }) => {
    await openAsVisitor(page);
    await leaveDemo(page);
    expect(await visitorProjects(page)).toHaveLength(1);

    await signInAs(page, newIdentity("email"));

    await expect(page.getByLabel("Choose files")).toBeEnabled();
    await expect(movePage(page)).toHaveCount(0);
    await expect(demoProject(page)).toHaveCount(0);
    expect(Object.keys(await everyStoredFile(page)).filter((path) => path.startsWith("visitor/"))).toEqual([]);
    expect(await kept(page, "tour-demo/visitor")).toBeNull();
  });

  for (const [when, play] of [
    ["plays", async (page: Page) => rushTo(page, 2)],
    ["is still making its demo", async () => undefined],
  ] as const) {
    test(`signing in on another tab while the tour ${when}: the tab gives way, and the visitor's own project moves with nothing lost and no demo`, async ({ page, context }) => {
      await openWith(page, oneWordPdf);
      await saved(page);
      await goHome(page);
      let release = () => undefined as void;
      const held = new Promise<void>((resolve) => (release = resolve));
      let reads = 0;
      await page.route("**/demo-invoice.pdf", async (route) => {
        reads++;
        if (when !== "plays") await held;
        await route.continue();
      });
      await visitorMenuButton(page).click();
      await tourItem(page).click();
      if (when === "plays") await atStep(page, 1);
      await expect.poll(() => reads).toBe(1);
      await play(page);

      const other = await context.newPage();
      await signInAs(other, newIdentity("email"), { offer: true });
      await expect(movePage(other)).toBeVisible();
      await moveButton(other).click();
      await expect(movePage(other).getByRole("alert")).toContainText("open in another tab");

      const answered = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/account");
      await checkInNow(page);
      await answered;
      release();
      await expect(tour(page)).toHaveCount(0);
      await expect(listed(page)).toHaveText([/^Unnamed \(1\)/]);
      // The list the other tab shows is still true, whatever became of the demo.
      await movePage(other).getByRole("button", { name: "Try again" }).click();
      await expect(ownProject(other)).toBeVisible();
      await expect(offer(other)).toHaveCount(0);
      await expect(demoProject(other)).toHaveCount(0);
      await ownProject(other).click();
      await expect(documentButtons(other)).toHaveText([/^one-word\.pdf/]);

      await moveButton(page).click();
      await expect(accountButton(page)).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
      await expect(ownProject(page)).toBeVisible();
      await expect(demoProject(page)).toHaveCount(0);
      await expect.poll(() => visitorProjects(page)).toHaveLength(1);
    });
  }
});
