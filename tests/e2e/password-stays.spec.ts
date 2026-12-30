// A password stays in the field and in the messages to the PDF worker (docs/designs/password-protected-pdfs.md,
// section 12): it is looked for everywhere else the app could have put it, after a wrong try and a right one.
import { expect, type Page, type Request } from "@playwright/test";
import { test } from "./coverage";
import { encryptedPdf, explorer, lockedLetterPdf, lockedPassword, lockedRows, openApp, openPdf, passwordField, passwordResult, saved, storedFiles, typePassword } from "./app";

const wrong = "marker-of-a-wrong-password";

/**
 * How many texts the app's React tree holds that contain `text`: in the props and state of every
 * component, and in what those refer to, the engine's published state among them.
 */
async function textsInState(page: Page, text: string): Promise<number> {
  return page.evaluate((text) => {
    const root: unknown = document.querySelector("#root");
    const key = Object.keys(Object(root)).find((each) => each.startsWith("__reactContainer$"));
    if (key === undefined) throw new Error("The React tree was not found");
    const waiting: unknown[] = [Reflect.get(Object(root), key)];
    const seen = new Set<unknown>();
    let found = 0;
    // The page itself holds the field, and a typed array holds no text.
    const isPassedOver = (each: object) => each instanceof Node || each instanceof Window || ArrayBuffer.isView(each);
    const inside = (each: object) => (each instanceof Map || each instanceof Set ? [...each].flat() : Object.values(each));
    while (waiting.length > 0) {
      const each = waiting.pop();
      if (typeof each === "string" && each.includes(text)) found++;
      if (typeof each !== "object" || each === null || seen.has(each) || isPassedOver(each)) continue;
      seen.add(each);
      for (const value of inside(each)) waiting.push(value);
    }
    return found;
  }, text);
}

test("the field is masked text outside any form, with nothing for Chrome to save, complete or check", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lockedLetterPdf);
  const field = passwordField(page);
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveAttribute("autocomplete", "off");
  await expect(field).toHaveAttribute("spellcheck", "false");
  await expect(field).toHaveAttribute("autocapitalize", "off");
  const masking = () => field.evaluate((element) => getComputedStyle(element).getPropertyValue("-webkit-text-security"));
  expect(await masking()).toBe("disc");
  expect(await field.evaluate((element) => element.closest("form"))).toBeNull();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);

  await explorer(page).getByRole("button", { name: "Show", exact: true }).click();
  expect(await masking()).toBe("none");
  await explorer(page).getByRole("button", { name: "Hide", exact: true }).click();
  expect(await masking()).toBe("disc");
});

test("a password is in no stored file, request, console line, address or attribute, and in no part of the app's state", async ({ page, context }) => {
  const requests: Request[] = [];
  const lines: string[] = [];
  context.on("request", (request) => requests.push(request));
  page.on("console", (message) => lines.push(message.text()));
  page.on("pageerror", (error) => lines.push(String(error)));
  await openApp(page);
  await openPdf(page, lockedLetterPdf, encryptedPdf);

  await typePassword(page, wrong);
  await expect(passwordResult(page)).toHaveText("That password opened no files.");
  // The look finds what is there.
  expect(await textsInState(page, "locked-letter.pdf")).toBeGreaterThan(0);
  expect(await textsInState(page, wrong)).toBe(0);
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("1 file added. 1 file still needs a password.");
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  await saved(page);
  await page.waitForLoadState("networkidle");

  for (const password of [wrong, lockedPassword]) {
    expect(await textsInState(page, password)).toBe(0);
    expect(await page.content()).not.toContain(password);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, history.state, document.title]))).not.toContain(password);
    expect(lines.join("\n")).not.toContain(password);
    for (const request of requests) {
      expect(decodeURIComponent(request.url())).not.toContain(password);
      expect(request.postDataBuffer()?.includes(password) ?? false).toBe(false);
    }
    for (const [path, bytes] of await storedFiles(page)) expect(Buffer.from(bytes).includes(password), path).toBe(false);
  }
});
