import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { realDatabasePath, realSettings } from "./settings";

// Sign-in against the real Auth0 development tenant, as the test-only password user
// (docs/designs/accounts-and-offline.md, Technical Plan, section 11). The password comes from the
// settings file at run time.

const { user } = realSettings();

const accountButton = (page: Page) => page.getByRole("button", { name: /^Account: / });

/** The owner's `account show`, on this run's database. */
const show = (email: string) => execFileSync("node", ["server/.build/cli.mjs", "show", email], { env: { ...process.env, DATABASE_PATH: realDatabasePath }, encoding: "utf8" });

/**
 * Goes through Auth0's pages from the app's "Sign in" link until the browser is sent back: the
 * sign-in form, unless Auth0 still holds a sign-in of this browser, and the confirmation the tenant
 * asks for a return to localhost.
 */
async function signInOnAuth0(page: Page, back: () => ReturnType<Page["getByRole"]>) {
  await page.getByRole("link", { name: "Sign in" }).click();
  const form = page.getByRole("textbox", { name: "Email address" });
  const confirm = page.getByRole("button", { name: "Accept" });
  await expect(form.or(confirm).or(back())).toBeVisible();
  if (await form.isVisible()) {
    await form.fill(user.email);
    await page.getByRole("textbox", { name: "Password" }).fill(user.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(confirm.or(back())).toBeVisible();
  }
  if (await confirm.isVisible()) await confirm.click();
  await expect(back()).toBeVisible();
}

test("the test user signs in on Auth0's page, reaches the app, signs out, and signs in again to the same account", async ({ page }) => {
  await page.goto("/");

  await signInOnAuth0(page, () => accountButton(page));
  // Auth0 may report the address in another case than the settings file gives it.
  expect((await accountButton(page).textContent())?.toLowerCase()).toBe(user.email.toLowerCase());
  const first = show(user.email);
  expect(first).toContain("State:      free");

  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
  await signInOnAuth0(page, () => accountButton(page));

  const again = show(user.email);
  expect(/^Account: +(\S+)$/m.exec(again)?.[1]).toBe(/^Account: +(\S+)$/m.exec(first)?.[1]);
  expect(again.match(/ signed-in /g)).toHaveLength(2);
  expect(again.match(/ identity-linked /g)).toHaveLength(1);
});

test("a sign-in whose state is not the one sent is refused on the way back", async ({ page, context }) => {
  // The server's redirect to Auth0 carries another state; Auth0 sends that back, and the server holds the first.
  await page.route("**/api/v1/auth/start", async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const to = new URL(response.headers().location ?? "");
    to.searchParams.set("state", "not-the-one-sent");
    await route.fulfill({ response, headers: { ...response.headers(), location: to.href } });
  });
  await page.goto("/");

  await signInOnAuth0(page, () => page.getByRole("heading", { name: "Sign-in did not finish" }));

  expect((await context.cookies()).map(({ name }) => name)).not.toContain("rd_session");
});
