import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type BrowserContext, type Page, type Request } from "@playwright/test";
import { appUrl } from "../../playwright.config";
import { visitorSteps } from "../../server/funnel";
import { steps } from "../../app/account/steps";
import { accountButton, accountIdOf, newIdentity, signedOut, signInAs, signInWithCode, withKeyValue } from "./account";
import {
  addDocuments,
  approve,
  crossPagePdf,
  documentButtons,
  downloadVersionFile,
  dropFiles,
  explorer,
  janeRoe,
  letterA,
  lockedLetterPdf,
  lockedPassword,
  lockedRows,
  markText,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  passwordResult,
  phaseBand,
  pickDownload,
  restorePasted,
  restoreResult,
  saved,
  saveFile,
  setMode,
  show,
  showCleaned,
  standInForFolderPicker,
  standInForSaveDialog,
  twoPagePdf,
  typePassword,
} from "./app";
import { runAuto } from "./auto";
import { pastedElsewhere, pasteDialog } from "./clipboard";
import { test } from "./coverage";
import { declineOffer, filesUnder, goHome, movePage, moveTo, newAddress, offer, openAsVisitor, openWith, projectIn, signInButton, writeUnder } from "./visitors";

// The offer to sign in and the step counts (docs/designs/try-before-sign-in.md, sections 4 and 6), run with
// payment on and, by playwright.signup.config.ts, with payment off.
test.use(signedOut);

const limitText = "You can add 3 documents without signing in.";
const countsSwitch = (page: Page) => page.getByRole("menuitemcheckbox", { name: "Allow anonymous usage data" });

/** The requests to the steps' call from now on, in every tab, and the steps they name. */
function stepsSent(context: BrowserContext) {
  const requests: Request[] = [];
  context.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/steps") requests.push(request);
  });
  const names = () => requests.map((request) => Reflect.get(Object(request.postDataJSON()), "step"));
  return { requests, names };
}

/** Marks and approves the open project's one-word.pdf, whose file can then be downloaded. */
async function approveOne(page: Page): Promise<void> {
  await markText(page, 1, janeRoe, "Person");
  await approve(page, undefined);
}

/** Turns the counts' switch in the visitor's menu, and closes the menu. */
async function switchCounts(page: Page, to: "on" | "off"): Promise<void> {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(countsSwitch(page)).toBeChecked({ checked: to === "off" });
  await countsSwitch(page).click();
  await expect(countsSwitch(page)).toBeChecked({ checked: to === "on" });
  await page.keyboard.press("Escape");
}

/** Opens the visitor's app in a browser whose 3 documents are used, in projects since deleted. */
async function openWithNoneLeft(page: Page): Promise<void> {
  await withKeyValue(page);
  await page.goto("/favicon.svg");
  await page.evaluate(() => keyValue("put", "visitor-documents", { version: 1, ids: ["a", "b", "c"] }));
  await openAsVisitor(page);
  await expect(page.getByText("You have added your 3 documents.")).toBeVisible();
}

// Runs in the page (tests/e2e/account.ts:withKeyValue).
declare function keyValue(action: "put", key: string, value: unknown): Promise<unknown>;

test("the app's steps are the server's", () => {
  expect(steps).toEqual(visitorSteps);
});

test("each step is sent once as it happens, with its name alone: no cookie and no referrer, the sign-in's too", async ({ page, context }) => {
  const sent = stepsSent(context);
  await openAsVisitor(page);
  await expect.poll(sent.names).toEqual(["visitor-opened"]);
  await openPdf(page, oneWordPdf);
  await expect(documentButtons(page)).toHaveCount(1);
  await expect.poll(sent.names).toEqual(["visitor-opened", "visitor-added"]);
  await approveOne(page);
  await downloadVersionFile(page);
  await declineOffer(page);
  await expect.poll(sent.names).toEqual(["visitor-opened", "visitor-added", "visitor-downloaded"]);

  await page.reload();
  await addDocuments(page, twoPagePdf, crossPagePdf);
  await expect(documentButtons(page)).toHaveCount(3);
  await show(page, "one-word.pdf");
  await downloadVersionFile(page);
  for (let time = 0; time < 2; time++) {
    await dropFiles(page, page.getByRole("main"), [letterA]);
    await expect(notifications(page)).toContainText(limitText);
  }
  const address = newAddress();
  await signInButton(page).click();
  await signInWithCode(page, address, movePage(page));
  await moveTo(page, address);
  await page.reload();
  await expect(accountButton(page)).toBeVisible();

  await expect.poll(sent.names).toEqual([...visitorSteps]);
  for (const [index, request] of sent.requests.entries()) {
    const headers = await request.allHeaders();
    expect({ method: request.method(), address: request.url(), body: request.postData(), cookie: headers.cookie, referrer: headers.referer, origin: headers.origin }).toEqual({
      method: "POST",
      address: `${appUrl}/api/v1/steps`,
      body: JSON.stringify({ step: visitorSteps[index] }),
      cookie: undefined,
      referrer: undefined,
      origin: appUrl,
    });
    expect((await request.response())?.status()).toBe(204);
  }
});

test("the offer comes once, after a cleaned file is saved: not for a cancelled or failed save, nor for a restored result", async ({ page, context }) => {
  const sent = stepsSent(context);
  await openWith(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await approve(page, undefined);
  for (const outcome of ["cancel", "fail"] as const) {
    await standInForSaveDialog(page, outcome);
    await pickDownload(page, "redacted");
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "dialogs"))).toBe(1);
    await expect(page.getByRole("region", { name: "Phase" }).getByRole("button", { name: "Download", exact: true })).toBeEnabled();
  }
  await restorePasted(page, "PERSON_1");
  await expect(restoreResult(page)).toBeVisible();
  await saveFile(page, () => page.getByRole("button", { name: "Download restored text" }).click());
  await expect(offer(page)).toHaveCount(0);
  expect(sent.names()).not.toContain("visitor-downloaded");

  await page.getByRole("tab", { name: /one-word\.pdf/ }).click();
  await downloadVersionFile(page, "both (.zip)");

  await expect(offer(page)).toContainText(`${limitText} Sign in to use the app freely during the beta.`);
  await expect.poll(sent.names).toContain("visitor-downloaded");
  await page.keyboard.press("Escape");
  await expect(offer(page)).toHaveCount(0);
  await downloadVersionFile(page, "redacted");
  await page.reload();
  await expect(documentButtons(page)).toHaveCount(1);
  await downloadVersionFile(page, "redacted");
  await goHome(page);
  await expect(offer(page)).toHaveCount(0);
});

test("a first cleaned text copied brings the offer and the count as a saved file does, and a later download brings neither: not a copy that fails, nor a restored reply's", async ({ page, context }) => {
  const sent = stepsSent(context);
  await openAsVisitor(page);
  await page.getByRole("button", { name: "Paste text" }).click();
  await pasteDialog(page).getByRole("textbox", { name: "Text" }).fill("PAN: ABCPS1234F");
  await pasteDialog(page).getByRole("button", { name: "Add" }).click();
  await runAuto(page);
  await approve(page, undefined);
  const copyButton = phaseBand(page).getByRole("button", { name: /^Cop/ });
  const copy = async () => {
    await copyButton.click();
    await page.getByRole("menuitem", { name: "Copy pseudonymised" }).click();
  };
  // Chrome refuses the clipboard, once.
  await page.evaluate(() => {
    const { write } = Clipboard.prototype;
    Clipboard.prototype.write = () => {
      Clipboard.prototype.write = write;
      return Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
    };
  });
  await copy();
  await expect(notifications(page)).toContainText("Not copied.");
  await restorePasted(page, "PAN_1");
  await expect(restoreResult(page)).toContainText("ABCPS1234F");
  const copyRestored = page.getByRole("button", { name: "Copy restored text" });
  await copyRestored.click();
  await expect(copyRestored).toHaveText("Copied");
  await expect(offer(page)).toHaveCount(0);
  expect(sent.names()).toEqual(["visitor-opened", "visitor-added"]);

  await page.getByRole("tab", { name: /^Pasted text/ }).click();
  await copy();

  await expect(offer(page)).toBeVisible();
  await expect.poll(sent.names).toEqual(["visitor-opened", "visitor-added", "visitor-downloaded"]);
  await declineOffer(page);
  expect(await pastedElsewhere(page)).toBe("PAN: PAN_1");
  await downloadVersionFile(page, "redacted");
  await copy();
  await expect(copyButton).toHaveText("Copied");
  await expect(offer(page)).toHaveCount(0);
  expect(sent.names()).toEqual(["visitor-opened", "visitor-added", "visitor-downloaded"]);
});

/** Each way a document comes in, in a browser with none left. */
const waysIn: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  "choosing a file": (page) => openPdf(page, oneWordPdf),
  "dropping a file": (page) => dropFiles(page, page.getByRole("main"), [oneWordPdf]),
  "pasting a text": async (page) => {
    await page.getByRole("button", { name: "Paste text" }).click();
    await pasteDialog(page).getByRole("textbox", { name: "Text" }).fill("Dear Jane Roe");
    await pasteDialog(page).getByRole("button", { name: "Add" }).click();
  },
  "importing a project": async (page) => {
    const other = await page.context().browser()?.newContext({ ...signedOut, baseURL: appUrl });
    if (other === undefined) throw new Error("There is no browser");
    const from = await other.newPage();
    await openWith(from, oneWordPdf);
    await writeUnder(page, "Brought/One", projectIn(await filesUnder(from, "visitor")));
    await other.close();
    await standInForFolderPicker(page, "Brought/One");
    await page.getByRole("button", { name: "Import a project" }).click();
  },
};

for (const [way, comeIn] of Object.entries(waysIn))
  test(`${way} past the limit counts that the limit was met`, async ({ page, context }) => {
    await openWithNoneLeft(page);
    const sent = stepsSent(context);

    await comeIn(page);

    await expect(page.getByText(/without signing in\./)).toBeVisible();
    await expect.poll(sent.names).toEqual(["visitor-limit"]);
  });

test("in an open project, pasting a text past the limit counts that the limit was met", async ({ page, context }) => {
  await openWith(page, oneWordPdf, twoPagePdf, crossPagePdf);
  const sent = stepsSent(context);
  await page.getByRole("button", { name: "Paste text" }).click();
  await pasteDialog(page).getByRole("textbox", { name: "Text" }).fill("Dear Jane Roe");

  await pasteDialog(page).getByRole("button", { name: "Add" }).click();

  await expect(pasteDialog(page).getByRole("alert")).toContainText(limitText);
  await expect.poll(sent.names).toEqual(["visitor-limit"]);
});

test("a password that opens more files than are left counts that the limit was met", async ({ page, context }) => {
  const sent = stepsSent(context);
  await openAsVisitor(page);
  const folder = await mkdtemp(join(tmpdir(), "locked-"));
  const paths = ["a.pdf", "b.pdf", "c.pdf", "d.pdf"].map((name) => join(folder, name));
  for (const path of paths) await copyFile(lockedLetterPdf, path);
  await openPdf(page, ...paths);
  await expect(lockedRows(page)).toHaveCount(4);

  await typePassword(page, lockedPassword);

  await expect(passwordResult(page)).toHaveText("3 files added.");
  await expect.poll(sent.names).toEqual(["visitor-opened", "visitor-added", "visitor-limit"]);
});

test("journey 8: with the counts turned off nothing is sent, also as the person signs in and moves their projects", async ({ page, context }) => {
  await openAsVisitor(page);
  await switchCounts(page, "off");
  const sent = stepsSent(context);
  await openPdf(page, oneWordPdf, twoPagePdf, crossPagePdf, letterA);
  await expect(notifications(page)).toContainText(limitText);
  await saved(page);
  await page.reload();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(countsSwitch(page)).toBeChecked({ checked: false });
  await page.keyboard.press("Escape");
  await explorer(page).getByRole("button", { name: /^one-word\.pdf/ }).click();
  await approveOne(page);
  await downloadVersionFile(page);
  // The offer is not a count.
  await expect(offer(page)).toBeVisible();

  const address = newAddress();
  await signInWithCode(page, address, movePage(page));
  await moveTo(page, address);
  await page.reload();
  await accountButton(page).click();
  await expect(countsSwitch(page)).toBeChecked({ checked: false });

  expect(sent.names()).toEqual([]);
});

test("the counts turned on again are sent", async ({ page, context }) => {
  await openAsVisitor(page);
  await switchCounts(page, "off");
  await switchCounts(page, "on");
  const sent = stepsSent(context);

  await openPdf(page, oneWordPdf);

  await expect.poll(sent.names).toEqual(["visitor-added"]);
});

test("signed in, the account's menu has the switch too, and a choice made there holds after a reload", async ({ page }) => {
  await signInAs(page, newIdentity("email"));
  await openApp(page, "/", { account: await accountIdOf(page) });
  await accountButton(page).click();
  await expect(countsSwitch(page)).toBeChecked();

  await countsSwitch(page).click();

  await expect(countsSwitch(page)).toBeChecked({ checked: false });
  await page.reload();
  await accountButton(page).click();
  await expect(countsSwitch(page)).toBeChecked({ checked: false });
});

test("a count that fails shows nothing, holds nothing up and is not sent again", async ({ page, context }) => {
  await page.route("**/api/v1/steps", (route) => route.abort("connectionrefused"));
  const sent = stepsSent(context);
  await openWith(page, oneWordPdf);
  await expect.poll(sent.names).toEqual(["visitor-opened", "visitor-added"]);
  await expect(notifications(page).getByRole("listitem")).toHaveCount(0);
  await page.unroute("**/api/v1/steps");

  await page.reload();
  await addDocuments(page, twoPagePdf);

  await expect(documentButtons(page)).toHaveCount(2);
  expect(sent.names()).toEqual(["visitor-opened", "visitor-added"]);
});

test("a browser that cannot note a step sends none, and the visitor's work goes on", async ({ page, context }) => {
  await page.addInitScript(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (key, value) {
      // The test itself answers the tour's offer first.
      if (key !== "visitor-tour") throw new DOMException("The storage is full", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  const sent = stepsSent(context);
  await openWith(page, oneWordPdf);
  await approveOne(page);
  await downloadVersionFile(page);

  await expect(documentButtons(page)).toHaveCount(1);
  await expect(offer(page)).toHaveCount(0);
  expect(sent.names()).toEqual([]);
});

test("a visitor who added nothing is not counted as they sign in, and nothing an account does is counted", async ({ page, context }) => {
  const sent = stepsSent(context);
  await openAsVisitor(page);
  await expect.poll(sent.names).toEqual(["visitor-opened"]);

  await signInAs(page, newIdentity("email"));
  await openApp(page, "/", { account: await accountIdOf(page) });
  await openPdf(page, oneWordPdf);
  await approveOne(page);
  await downloadVersionFile(page);

  await expect(offer(page)).toHaveCount(0);
  expect(sent.names()).toEqual(["visitor-opened"]);
});
