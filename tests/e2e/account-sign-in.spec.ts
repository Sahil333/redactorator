import { expect, type Page, type Route } from "@playwright/test";
import { tokens } from "../../server/session";
import { test } from "./coverage";
import { firstProject, janeRoe, markText, oneWordPdf, openApp, openPdf, projectFile, saved } from "./app";
import {
  account,
  accountButton,
  accountIdOf,
  keepRecordAs,
  keptRecordOf,
  newIdentity,
  noAnswer,
  sessionSecret,
  signedInBefore,
  signedOut,
  signInAs,
  signInHeading,
  signingInNextAs,
  signInWithCode,
  signOut,
  withKeyValue,
} from "./account";
import { holdWrites } from "./fakes";

// Sign-in, the session and the gate's pages (docs/designs/accounts-and-offline.md, CUJs 1 and 8,
// Technical Plan, sections 4 and 5). Every test here starts signed out, in a browser where somebody
// has signed in: elsewhere the visitor's app shows (visitor.spec.ts).
test.use(signedOut);
test.beforeEach(({ page }) => signedInBefore(page));

const day = 24 * 60 * 60;
const markCount = ["documents", "0", "marks", "length"];

/** Signs a new person in and opens a project made of one-word.pdf, saved; with the id that names the person's subfolder of storage. */
async function signedInWithProject(page: Page) {
  const person = newIdentity("email");
  await signInAs(page, person);
  const accountId = await accountIdOf(page);
  await openApp(page, "/", { account: accountId });
  await openPdf(page, oneWordPdf);
  await saved(page);
  return { ...person, accountId };
}

/** Runs a check-in now, as the browser coming back online does. */
const checkInNow = (page: Page) => page.evaluate(() => dispatchEvent(new Event("online")));

/** Signs a new person in and has the browser forget the record the app kept, as a browser that never checked in. */
async function signedInWithNoRecord(page: Page) {
  await withKeyValue(page);
  await signInAs(page, newIdentity("email"));
  await expect(accountButton(page)).toBeVisible();
  await expect.poll(() => keptRecordOf(page)).toBeDefined();
  await keepRecordAs(page, undefined);
}

test("a new person sees the sign-in page, signs in with Google, and reaches an empty project list showing the round account button, whose menu starts with their address, and 10 free documents left", async ({ page }) => {
  await page.goto("/");

  await expect(signInHeading(page)).toBeVisible();
  await expect(page.getByText("New here? Signing in makes your account.")).toBeVisible();
  // The page shows no code and does not repeat the promise about documents (the owner, 2026-12-13).
  await expect(page.getByText(/^Code:/)).toHaveCount(0);
  await expect(page.getByText(/never leave/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(page.getByLabel("Choose files")).toHaveCount(0);

  const visitor = newIdentity("google");
  await signingInNextAs(page, visitor);
  await page.getByRole("link", { name: "Continue with Google" }).click();

  await expect(page.getByLabel("Choose files")).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Projects" })).toHaveCount(0);
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${visitor.email}`);
  await expect(accountButton(page)).toHaveText(visitor.email.charAt(0).toUpperCase());
  await accountButton(page).click();
  await expect(page.getByRole("menu", { name: `Account: ${visitor.email}` })).toHaveText(`${visitor.email.charAt(0).toUpperCase()}${visitor.email}Free planTake the tourThemeLightDarkSystemAllow anonymous usage dataUpgradeSign out`);
  await page.keyboard.press("Escape");
  await expect(page.getByText("10 free documents left.")).toBeVisible();
  expect(account("show", visitor.email)).toContain("State:      free");
});

test("journey 8: Google and then an emailed code at another spelling of the same Gmail address, both on the app's own page, reach the same account", async ({ page }) => {
  const id = crypto.randomUUID().slice(0, 8);
  const google = { subject: `google-oauth2|${id}`, email: `jane.roe.${id}@gmail.com`, verified: true };
  const codeAddress = `JaneRoe${id}+work@gmail.com`;
  await page.goto("/");

  await signingInNextAs(page, google);
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${google.email}`);
  await signOut(page);
  await signInWithCode(page, codeAddress);

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${google.email}`);
  const shown = account("show", codeAddress);
  expect(shown).toContain(`Address:    ${google.email}`);
  expect(shown.match(/identity-linked/g)).toHaveLength(2);
});

test("signing out shows the sign-in page and clears the session, so a reload stays signed out", async ({ page, context }) => {
  await signInAs(page, newIdentity("email"));
  await expect(accountButton(page)).toBeVisible();

  await signOut(page);
  await page.reload();

  await expect(signInHeading(page)).toBeVisible();
  expect((await context.cookies()).map(({ name }) => name)).not.toContain("rd_session");
});

test("signing out in an open project, from the account button at the foot of the panel strip, first saves its unsaved changes", async ({ page }) => {
  const { accountId, ...person } = await signedInWithProject(page);
  const release = await holdWrites(page, "project-4.json");
  await markText(page, 1, janeRoe, "Person");

  // In an open project the account's round button is at the foot of the panel strip.
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
  await expect(accountButton(page)).toHaveText(person.email.charAt(0).toUpperCase());
  await accountButton(page).click();
  await expect(page.getByRole("menu", { name: `Account: ${person.email}` })).toHaveText(`${person.email.charAt(0).toUpperCase()}${person.email}Free planTake the tourThemeLightDarkSystemAllow anonymous usage dataUpgradeSign out`);
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(signInHeading(page)).toHaveCount(0);
  await release();

  await expect(signInHeading(page)).toBeVisible();
  expect(await projectFile(page, firstProject, accountId)).toHaveProperty(markCount, 1);
});

test("signing out shows the sign-in page before the server answers; a sign-out it does not answer is sent again before the next check-in", async ({ page, context }) => {
  const person = newIdentity("google");
  await signInAs(page, person);
  const held: Route[] = [];
  await page.route("**/api/v1/auth/signout", (route) => void held.push(route));

  await signOut(page);
  await expect.poll(() => held.length).toBe(1);
  await held[0]?.abort("connectionrefused");
  await page.unroute("**/api/v1/auth/signout");
  await page.route("**/api/v1/auth/signout", (route) => route.abort("connectionrefused"));
  expect((await context.cookies()).map(({ name }) => name)).toContain("rd_session");
  await page.reload();
  await expect(signInHeading(page)).toBeVisible();

  await page.unroute("**/api/v1/auth/signout");
  await page.reload();
  await expect(signInHeading(page)).toBeVisible();
  expect((await context.cookies()).map(({ name }) => name)).not.toContain("rd_session");
  await signingInNextAs(page, person);
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
});

test("the app checks in once an hour, and a session ended meanwhile shows the sign-in page", async ({ page, context }) => {
  await page.clock.install();
  await signInAs(page, newIdentity("email"));
  await expect(accountButton(page)).toBeVisible();

  await context.clearCookies({ name: "rd_session" });
  await page.clock.fastForward("59:00");
  await expect(accountButton(page)).toBeVisible();
  await page.clock.fastForward("01:00");

  await expect(signInHeading(page)).toBeVisible();
});

for (const [kind, answer] of [
  ["a login page of a public network", { contentType: "text/html", body: "<!doctype html><title>Log in to the network</title>" }],
  ["an account whose id is not the server's shape", { contentType: "application/json", body: JSON.stringify({ id: "../elsewhere", state: "paid", email: "person@example.com" }) }],
] as const) {
  test(`an answer the app does not recognise, such as ${kind}, counts as no answer`, async ({ page }) => {
    await signedInWithNoRecord(page);
    await page.route("**/api/v1/account", (route) => route.fulfill({ status: 200, ...answer }));

    await page.reload();

    await expect(page.getByText("Code: server-unreachable")).toBeVisible();
    await expect(accountButton(page)).toHaveCount(0);
  });
}

test("a check-in that takes over 10 seconds counts as no answer", async ({ page }) => {
  test.slow();
  await signedInWithNoRecord(page);
  await page.route("**/api/v1/account", () => undefined);

  await page.reload();

  await expect(page.getByText("Code: server-unreachable")).toBeVisible({ timeout: 15_000 });
});

test("a session past its 30 days shows the sign-in page, and the record is kept", async ({ page, context }) => {
  const person = newIdentity("email");
  await withKeyValue(page);
  await signInAs(page, person);
  await expect(accountButton(page)).toBeVisible();
  const accountId = /^Account: +(\S+)$/m.exec(account("show", person.email))?.[1] ?? "";
  const session = async (signedInAt: number) => {
    const value = await tokens(sessionSecret, () => signedInAt).sign("session", { sub: accountId }, 30 * day);
    await context.addCookies([{ name: "rd_session", value, domain: "127.0.0.1", path: "/api", httpOnly: true, secure: true, sameSite: "Lax" }]);
  };
  const now = Math.floor(Date.now() / 1000);

  await session(now - 29 * day);
  await page.reload();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);

  await session(now - 31 * day);
  await page.reload();
  await expect(signInHeading(page)).toBeVisible();
  expect(await keptRecordOf(page)).toMatchObject({ version: 1, email: person.email });
});

test("a session that ends while the app runs saves the open project, then shows the sign-in page", async ({ page, context }) => {
  const { accountId } = await signedInWithProject(page);
  const release = await holdWrites(page, "project-4.json");
  await markText(page, 1, janeRoe, "Person");

  await context.clearCookies({ name: "rd_session" });
  await checkInNow(page);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await release();

  await expect(signInHeading(page)).toBeVisible();
  expect(await projectFile(page, firstProject, accountId)).toHaveProperty(markCount, 1);
});

test("when another tab signs in as someone else, this tab saves and closes its open project before it runs as the new account", async ({ page, context }) => {
  const { accountId } = await signedInWithProject(page);
  const release = await holdWrites(page, "project-4.json");
  await markText(page, 1, janeRoe, "Person");
  const other = newIdentity("email");
  const second = await context.newPage();
  await signInAs(second, other);
  await expect(accountButton(second)).toHaveAccessibleName(`Account: ${other.email}`);

  await checkInNow(page);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await release();

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${other.email}`);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  expect(await projectFile(page, firstProject, accountId)).toHaveProperty(markCount, 1);
});

test("a check-in with no answer while the app runs changes nothing", async ({ page }) => {
  await signedInWithProject(page);
  await noAnswer(page);
  const failed = page.waitForEvent("requestfailed", (request) => new URL(request.url()).pathname === "/api/v1/account");

  await checkInNow(page);
  await failed;

  await expect(page.getByRole("button", { name: "Run Auto", exact: true })).toBeVisible();
  await expect(accountButton(page)).toBeVisible();
});

test("a lapsed account sees only the pay page, with its reason and code, and can sign out from it", async ({ page }) => {
  const person = newIdentity("email");
  await signInAs(page, person);
  await expect(accountButton(page)).toBeVisible();
  account("grant", person.email, "--until", "2020-01-01", "--note", "ended", "--yes");

  await page.reload();

  await expect(page.getByRole("heading", { name: "Your plan has lapsed" })).toBeVisible();
  await expect(page.getByText("Your paid time and the 7 days after it have ended, so your projects are locked until the plan is paid.")).toBeVisible();
  await expect(page.getByText(`Signed in as ${person.email}`)).toBeVisible();
  await expect(page.getByText("Code: lapsed")).toBeVisible();
  await expect(page.getByLabel("Choose files")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(signInHeading(page)).toBeVisible();
  await page.reload();
  await expect(signInHeading(page)).toBeVisible();
});

test("the sign-in page and the pay page show the projects page's background", async ({ page }) => {
  /** The colour at the left edge of the page, below its header, where only the page's background shows. */
  const background = () => page.screenshot({ clip: { x: 4, y: 400, width: 1, height: 1 } });
  await page.goto("/");
  await expect(signInHeading(page)).toBeVisible();
  const signInPage = await background();
  const person = newIdentity("email");
  await signInAs(page, person);
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  const projectsPage = await background();
  account("grant", person.email, "--until", "2020-01-01", "--note", "ended", "--yes");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your plan has lapsed" })).toBeVisible();

  expect(signInPage).toEqual(projectsPage);
  expect(await background()).toEqual(projectsPage);
});

test("with no answer at start, no record and a connection, the server-unreachable page shows, and Try again opens the app once the server answers", async ({ page }) => {
  await signedInWithNoRecord(page);
  await noAnswer(page);

  await page.reload();

  await expect(page.getByRole("heading", { name: "We can't reach our server" })).toBeVisible();
  await expect(page.getByText("The fault is on our side; try again shortly.")).toBeVisible();
  await expect(page.getByText("Code: server-unreachable")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.unroute("**/api/v1/account");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(accountButton(page)).toBeVisible();
});

test("with no answer at start, no record and no connection, the offline page shows, and the app opens when the browser is back online", async ({ page, context }) => {
  await signedInWithNoRecord(page);
  await page.route("**/api/v1/account", async (route) => {
    await context.setOffline(true);
    await route.abort("internetdisconnected");
  });

  await page.reload();

  await expect(page.getByRole("heading", { name: "Connect to the internet to continue" })).toBeVisible();
  await expect(page.getByText("Code: offline")).toBeVisible();
  await page.unroute("**/api/v1/account");
  await context.setOffline(false);
  await expect(accountButton(page)).toBeVisible();
});

test("a new person whose Google address Google does not report verified is refused with the reason, and no account is made", async ({ page }) => {
  const person = newIdentity("google", false);

  await signInAs(page, person);

  await expect(page.getByRole("heading", { name: "We could not confirm your address" })).toBeVisible();
  await expect(page.getByText("Confirm your email address with the service you signed in with, or sign in with a code sent to your email.")).toBeVisible();
  await expect(page.getByText("Code: address-unproven")).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  expect(() => account("show", person.email)).toThrow();
  await page.reload();
  await expect(signInHeading(page)).toBeVisible();
});

test("a sign-in that does not finish says so above both ways in, and either signs in", async ({ page }) => {
  await page.goto("/api/v1/auth/callback?code=made-up&state=made-up");

  await expect(page.getByRole("heading", { name: "Sign-in did not finish" })).toBeVisible();
  await expect(page.getByText("Something went wrong on the way back from the sign-in page. Sign in again.")).toBeVisible();
  await expect(page.getByText("Code: sign-in-failed")).toBeVisible();
  const person = newIdentity("google");
  await signingInNextAs(page, person);
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);

  await signOut(page);
  await page.goto("/api/v1/auth/callback?code=made-up&state=made-up");
  await expect(page.getByText("Code: sign-in-failed")).toBeVisible();
  const address = `failed-then-code-${crypto.randomUUID()}@example.com`;
  await signInWithCode(page, address);
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
});
