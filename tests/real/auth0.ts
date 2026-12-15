import { spawnSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { realDatabasePath, realSettings } from "./settings";

// What the real suite's tests share: Auth0's pages, and the owner's `account show` on the run's database.

const { user } = realSettings();

/**
 * What the owner's `account show` prints, on this run's database, whatever its exit code: an error
 * for a failed command would name the command, the test user's address included.
 */
export const show = (email: string) => spawnSync("node", ["server/.build/cli.mjs", "show", email], { env: { ...process.env, DATABASE_PATH: realDatabasePath }, encoding: "utf8" }).stdout;

/**
 * Whether `account show` says `what`. A test asserts this, never the output itself, which holds the
 * test user's address: a failed assertion would print it.
 */
export const shows = (email: string, what: RegExp) => what.test(show(email));

/**
 * Goes through Auth0's own pages until the browser is sent back: the sign-in form, unless Auth0
 * still holds a sign-in of this browser, and the confirmation the tenant asks for a return to
 * localhost. The app links to Auth0's page nowhere, so the test opens the server's route to it,
 * `/api/v1/auth/start`, itself (docs/designs/accounts-and-offline.md, section 11).
 */
export async function signInOnAuth0(page: Page, back: () => ReturnType<Page["getByRole"]>) {
  await page.goto("/api/v1/auth/start");
  const form = page.getByRole("textbox", { name: "Email address" });
  const confirm = page.getByRole("button", { name: "Accept" });
  await expect(form.or(confirm).or(back())).toBeVisible();
  if (await form.isVisible()) {
    const password = page.getByRole("textbox", { name: "Password" });
    // Auth0's page can re-render as it settles, and a value typed then lands in the other field.
    // The fields are compared, never printed, so a failure shows neither.
    const typed = async () => (await form.inputValue()) === user.email && (await password.inputValue()) === user.password;
    for (let attempt = 0; attempt < 3 && !(await typed()); attempt += 1) {
      await form.fill(user.email);
      await password.fill(user.password);
    }
    expect(await typed()).toBe(true);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(confirm.or(back())).toBeVisible();
  }
  if (await confirm.isVisible()) await confirm.click();
  await expect(back()).toBeVisible();
}

