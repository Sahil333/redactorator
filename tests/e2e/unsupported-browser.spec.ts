import { expect, type Page } from "@playwright/test";
import { signedInBefore, signedOut, signInHeading } from "./account";
import { test } from "./coverage";

// Browsers that cannot save, and phones (docs/designs/try-before-sign-in.md, CUJ 9 and section 8).

const heading = (page: Page) => page.getByRole("heading", { name: "Open LocalGuard AI in Chrome on a computer" });
const copyButton = (page: Page) => page.getByRole("button", { name: "Copy the link" });

/** Takes Chrome's save dialog away before the page loads, as in Safari and Firefox. */
const withoutSaveDialog = (page: Page) => page.addInitScript(() => void Reflect.deleteProperty(window, "showSaveFilePicker"));

/** Takes the browser's private storage away before the page loads. */
const withoutPrivateStorage = (page: Page) => page.addInitScript(() => void Reflect.deleteProperty(StorageManager.prototype, "getDirectory"));

/** Has Chrome say, before the page loads, whether it runs on a phone. */
const onPhone = (page: Page, mobile: boolean) =>
  page.addInitScript((value) => void Object.defineProperty(navigator, "userAgentData", { value: { mobile: value } }), mobile);

/** Opens the app, and expects the page in its place: no way to add a file or sign in, and no call to the server. */
async function expectTurnedAway(page: Page) {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) calls.push(request.url());
  });
  await page.goto("/");
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText("This browser can't save the cleaned files.")).toBeVisible();
  await expect(copyButton(page)).toBeVisible();
  // A check-in also runs as the browser comes back online, so one is asked for here.
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.waitForLoadState("networkidle");
  await expect(page.locator("input")).toHaveCount(0);
  await expect(signInHeading(page)).toHaveCount(0);
  expect(calls).toEqual([]);
}

test("without Chrome's save dialog, a signed-in person is told to open the app in Chrome on a computer, and nothing is asked of the server", async ({ page }) => {
  await withoutSaveDialog(page);
  await expectTurnedAway(page);
});

test.describe("signed out", () => {
  test.use(signedOut);

  test("without Chrome's save dialog the page shows in place of the sign-in page", async ({ page }) => {
    await withoutSaveDialog(page);
    await expectTurnedAway(page);
  });

  test("without private storage the page shows", async ({ page }) => {
    await withoutPrivateStorage(page);
    await expectTurnedAway(page);
  });

  test("on a phone the page shows, though Chrome has the save dialog there", async ({ page }) => {
    await onPhone(page, true);
    await expectTurnedAway(page);
  });

  test("with the save dialog, on a computer, the sign-in page shows", async ({ page }) => {
    await signedInBefore(page);
    await onPhone(page, false);
    await page.goto("/");
    await expect(signInHeading(page)).toBeVisible();
    await expect(heading(page)).toHaveCount(0);
  });

  test("Copy the link copies the app's address and says so; a copy that fails shows the address", async ({ page, context, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await withoutSaveDialog(page);
    await page.goto("/?refused=sign-in-failed");

    await copyButton(page).click();
    await expect(page.getByRole("status")).toHaveText("Link copied.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(baseURL);

    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
    });
    await copyButton(page).click();
    await expect(page.getByRole("status")).toHaveText(`The link could not be copied. It is ${baseURL}`);
  });
});
