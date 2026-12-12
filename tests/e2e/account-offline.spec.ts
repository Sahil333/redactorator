import { expect, type Page, type Request } from "@playwright/test";
import type { JWTPayload } from "jose";
import { test } from "./coverage";
import { addDocuments, explorer, oneWordPdf, openApp, openPdf, saved, standInForFolderPicker, twoPagePdf } from "./app";
import {
  account,
  accountButton,
  accountIdOf,
  day,
  keepRecordAs,
  keepsFolderFor,
  keptRecordOf,
  newIdentity,
  noAnswer,
  secondsNow,
  signedOut,
  signedRecord,
  signInAs,
  withKeyValue,
} from "./account";

// Running from the signed record when the server does not answer (docs/designs/accounts-and-offline.md,
// CUJs 10 and 11, Technical Plan, sections 5 and 6). "No answer" is the page's check-ins failing
// while the page itself still loads; opening with no connection at all needs the service worker,
// whose own tests do that. Every test here signs in its own account.
test.use(signedOut);

const recordEnded = (page: Page) => page.getByRole("heading", { name: "Connect and sign in to continue" });
const unreachable = (page: Page) => page.getByText("Code: server-unreachable");
const notAdded = (page: Page) => page.getByRole("region", { name: "1 file not added" });

/** Signs a new person in and lets the app check in once, which keeps their record; with their id and address. */
async function signedIn(page: Page) {
  const person = newIdentity("email");
  await withKeyValue(page);
  await signInAs(page, person);
  const id = await accountIdOf(page);
  await openApp(page, "/", { account: id });
  await expect.poll(() => keptRecordOf(page)).toMatchObject({ version: 1, email: person.email });
  return { ...person, id };
}

/** Requests to the server's account calls from now on. */
function accountCalls(page: Page): Request[] {
  const calls: Request[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) calls.push(request);
  });
  return calls;
}

test("journey 11 and 10: a free record opens the app and its projects with no answer, and an add is refused with no call and no word of payment", async ({ page }) => {
  await signedIn(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  await noAnswer(page);
  await page.reload();

  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  const calls = accountCalls(page);
  await addDocuments(page, twoPagePdf);

  await expect(notAdded(page)).toContainText("Not added: our server did not answer. Try again.");
  await expect(notAdded(page).getByRole("link", { name: "Upgrade" })).toHaveCount(0);
  expect(calls.filter((call) => new URL(call.url()).pathname === "/api/v1/documents/claim")).toEqual([]);
});

test("journey 5: a paid record opens the app with no answer, and an add works with no call", async ({ page }) => {
  const person = await signedIn(page);
  account("grant", person.email, "--until", "2099-01-01", "--note", "test", "--yes");
  await page.reload();
  await expect.poll(async () => JSON.stringify(await keptRecordOf(page))).toContain(person.email);
  await expect(page.getByText(/free documents/)).toHaveCount(0);
  await noAnswer(page);
  await page.reload();

  await openPdf(page, oneWordPdf, twoPagePdf);

  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/, /^two-pages\.pdf/]);
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
});

test("a record past its good-until shows the record-ended page, at start and while the app runs, for a free record and for a paid one past its lock date", async ({ page }) => {
  const person = await signedIn(page);
  await page.clock.install();
  await noAnswer(page);
  await page.reload();
  await expect(accountButton(page)).toBeVisible();

  // The record is looked at once a minute; a free one is good for 7 days.
  await page.clock.fastForward(7 * day * 1000 + 2 * 60 * 1000);
  await expect(recordEnded(page)).toBeVisible();
  await expect(page.getByText("Code: record-ended")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

  const now = secondsNow();
  const paid = { sub: person.id, state: "paid", iat: now - 40 * day, good_until: now - day, paid_until: now - 8 * day, charge_failed: false, will_not_renew: false };
  await keepRecordAs(page, { version: 1, record: await signedRecord(paid), email: person.email });
  await page.reload();
  await expect(recordEnded(page)).toBeVisible();
  await expect(page.getByText(/lapsed/)).toHaveCount(0);
});

for (const [kind, record] of [
  ["a key id the app does not know", (claims: JWTPayload) => signedRecord(claims, "unknown-key")],
  ["a bad signature", async (claims: JWTPayload) => (await signedRecord(claims)).replace(/\.[^.]+$/, ".AAAA")],
  ["claims changed after signing", async (claims: JWTPayload) => {
    const [header, , signature] = (await signedRecord(claims)).split(".");
    return `${header}.${Buffer.from(JSON.stringify({ ...claims, state: "paid", paid_until: secondsNow() + 300 * day, charge_failed: false, will_not_renew: false })).toString("base64url")}.${signature}`;
  }],
] as const) {
  test(`a record with ${kind} is treated as no record`, async ({ page }) => {
    const person = await signedIn(page);
    const claims = { sub: person.id, state: "free", iat: secondsNow(), good_until: secondsNow() + 7 * day };
    await keepRecordAs(page, { version: 1, record: await record(claims), email: person.email, remaining: 10 });
    await noAnswer(page);

    await page.reload();

    await expect(unreachable(page)).toBeVisible();
  });
}

test("an answer the app does not recognise is no answer, so the kept record opens the app; a check-in whose record is another account's is no answer too", async ({ page }) => {
  const person = await signedIn(page);
  await page.route("**/api/v1/account", (route) => route.fulfill({ status: 404, contentType: "text/html", body: "<!doctype html><title>Not found</title>" }));
  await page.reload();
  await expect(accountButton(page)).toHaveText(person.email);
  await expect(page.getByText("10 free documents left. Each file you add uses one, and removing it won't give it back.")).toBeVisible();

  await page.unroute("**/api/v1/account");
  const other = await signedRecord({ sub: "acct-aaaaaaaaaaaaaaaaaaaa", state: "free", iat: secondsNow(), good_until: secondsNow() + 7 * day });
  await page.route("**/api/v1/account", async (route) => {
    const answer: unknown = await (await route.fetch()).json();
    await route.fulfill({ json: { ...(typeof answer === "object" ? answer : {}), record: other } });
  });
  await keepRecordAs(page, undefined);
  await page.reload();
  await expect(unreachable(page)).toBeVisible();
  expect(await keptRecordOf(page)).toBeUndefined();
});

test("a 401 keeps the record, so the browser still opens from it with no answer; a lapsed answer deletes it", async ({ page, context }) => {
  const person = await signedIn(page);
  await context.clearCookies({ name: "rd_session" });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
  expect(await keptRecordOf(page)).toMatchObject({ email: person.email });

  await signInAs(page, person);
  account("grant", person.email, "--until", "2020-01-01", "--note", "ended", "--yes");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your plan has lapsed" })).toBeVisible();
  await expect.poll(() => keptRecordOf(page)).toBeUndefined();
});

test("signing out with no connection deletes the record and this account's remembered folder", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  const person = await signedIn(page);
  await page.getByRole("button", { name: "Open your projects folder" }).click();
  await expect.poll(() => keepsFolderFor(page, person.id)).toBe(true);
  await noAnswer(page);
  await page.route("**/api/v1/auth/signout", (route) => route.abort("internetdisconnected"));
  await page.reload();
  await expect(accountButton(page)).toBeVisible();

  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();

  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
  await expect.poll(() => keptRecordOf(page)).toBeUndefined();
  await expect.poll(() => keepsFolderFor(page, person.id)).toBe(false);
});
