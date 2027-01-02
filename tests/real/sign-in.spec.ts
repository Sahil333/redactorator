import { expect, test } from "@playwright/test";
import { accountButton, signedInBefore, signInHeading } from "../e2e/account";
import { show, signInOnAuth0 } from "./auth0";
import { realSettings } from "./settings";

// Sign-in against the real Auth0 tenant, through the suite's own application, as the test-only password user
// (docs/designs/accounts-and-offline.md, Technical Plan, section 11). The password comes from the
// settings file at run time.

const { user } = realSettings();

test("the test user signs in on Auth0's page, reaches the app, signs out, and signs in again to the same account", async ({ page }) => {
  await page.goto("/");

  await signInOnAuth0(page, () => accountButton(page));
  // Auth0 may report the address in another case than the settings file gives it.
  expect((await accountButton(page).getAttribute("aria-label"))?.toLowerCase()).toBe(`account: ${user.email.toLowerCase()}`);
  const first = show(user.email);
  expect(first.includes("State:      free")).toBe(true);

  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(signInHeading(page)).toBeVisible();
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
  await signedInBefore(page);
  await page.goto("/");

  await signInOnAuth0(page, () => page.getByRole("heading", { name: "Sign-in did not finish" }));

  expect((await context.cookies()).map(({ name }) => name)).not.toContain("rd_session");
});
