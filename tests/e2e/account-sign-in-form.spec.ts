import { expect, type Page, type Route } from "@playwright/test";
import { test } from "./coverage";
import { account, accountButton, askForCode, codes, signedInBefore, signedOut, signInHeading, signInWithCode } from "./account";

// The sign-in page's own form for an emailed code, against the sign-in stand-in
// (docs/designs/accounts-and-offline.md, Technical Plan, sections 4 and 5). Every test here starts
// signed out, in a browser where somebody has signed in.
test.use(signedOut);
test.beforeEach(({ page }) => signedInBefore(page));

const newAddress = () => `person-${crypto.randomUUID()}@example.com`;
const codeField = (page: Page) => page.getByLabel("Code");
const addressField = (page: Page) => page.getByLabel("Email address");
const signInButton = (page: Page) => page.getByRole("button", { name: "Sign in", exact: true });
/** The fault said under a field, which a screen reader announces. */
const fault = (page: Page) => page.getByRole("alert");

test("a new person signs in with a code emailed to them, typed into the app's own page, and reaches the app as a free account", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");

  await askForCode(page, address);
  await expect(page.getByText(`We sent a code to ${address}. It works for 3 minutes.`)).toBeVisible();
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveAttribute("autocomplete", "one-time-code");
  await expect(codeField(page)).toHaveAttribute("inputmode", "numeric");
  await codeField(page).fill((await codes.sent(address)).code);
  await signInButton(page).click();

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
  await expect(page.getByText("10 free documents left.")).toBeVisible();
  expect(account("show", address)).toContain("State:      free");
});

test("the server passes the browser's IP address to the provider with the request for a code, so its limit counts this person", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");

  await askForCode(page, address);

  expect((await codes.sent(address)).forwardedFor).toBe("127.0.0.1");
});

test("a wrong code is said under the field, and the right one then signs in", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");
  await askForCode(page, address);

  // Codes are six digits, so seven never match.
  await codeField(page).fill("1234567");
  await signInButton(page).click();

  await expect(fault(page)).toHaveText("That code did not work. Check it against our newest email, or send a new code.");
  await expect(codeField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(codeField(page)).toBeFocused();
  await codeField(page).fill((await codes.sent(address)).code);
  await signInButton(page).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
});

test("an expired code says so; Send a new code waits 30 seconds, sends one, and that one signs in", async ({ page }) => {
  await page.clock.install();
  const address = newAddress();
  await page.goto("/");
  await askForCode(page, address);
  const first = (await codes.sent(address)).code;
  await codes.expire(address);
  const sendNew = page.getByRole("button", { name: "Send a new code" });

  await codeField(page).fill(first);
  await signInButton(page).click();
  await expect(fault(page)).toHaveText("That code has run out. Send a new code and use the newest email.");
  await expect(sendNew).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(/^You can send a new code in \d+ seconds\.$/)).toBeVisible();
  // Forced: Playwright would otherwise wait for the button to be pressable.
  await sendNew.click({ force: true });
  await page.clock.runFor(1000);
  expect((await codes.sent(address)).code).toBe(first);

  await page.clock.runFor(30_000);
  await expect(sendNew).toHaveAttribute("aria-disabled", "false");
  await expect(page.getByText(/^You can send a new code in/)).toHaveCount(0);
  await sendNew.click();
  await expect(page.getByText("We sent a new code.")).toBeVisible();
  await expect(fault(page)).toHaveCount(0);
  await expect(sendNew).toHaveAttribute("aria-disabled", "true");
  await codeField(page).fill((await codes.sent(address)).code);
  await signInButton(page).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
});

test("a code tried three times wrongly has run out, even when the right one is typed next", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");
  await askForCode(page, address);
  const right = (await codes.sent(address)).code;

  for (const wrong of ["1111111", "2222222", "3333333"]) {
    await codeField(page).fill(wrong);
    await signInButton(page).click();
    await expect(fault(page)).toHaveText(/^That code did not work/);
  }
  await codeField(page).fill(right);
  await signInButton(page).click();

  await expect(fault(page)).toHaveText("That code has run out. Send a new code and use the newest email.");
});

test("Use another address goes back to the address, with focus on it, and a code goes to the new one", async ({ page }) => {
  const first = newAddress();
  const second = newAddress();
  await page.goto("/");
  await askForCode(page, first);

  await page.getByRole("button", { name: "Use another address" }).click();

  await expect(signInHeading(page)).toBeVisible();
  await expect(addressField(page)).toBeFocused();
  await expect(addressField(page)).toHaveValue(first);
  await signInWithCode(page, second);
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${second}`);
});

test("an address that is not an address is refused by the server and said under the field, and no code is sent", async ({ page }) => {
  await page.goto("/");

  for (const typed of ["", "jane", "jane@example"]) {
    await addressField(page).fill(typed);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await expect(fault(page)).toHaveText("Enter your email address, such as name@example.com.");
    await expect(addressField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(addressField(page)).toBeFocused();
  }
  await expect(addressField(page)).toHaveAttribute("autocomplete", "email");

  await expect(codes.sent("jane@example")).rejects.toThrow();
});

test("a code field left empty or holding letters is refused by the server and said under it", async ({ page }) => {
  await page.goto("/");
  await askForCode(page, newAddress());

  for (const typed of ["", "12ab"]) {
    await codeField(page).fill(typed);
    await signInButton(page).click();
    await expect(fault(page)).toHaveText("Enter the code from the email. It is digits only.");
  }
});

test("the same fault said again is announced again: its alert is a new one each time", async ({ page }) => {
  await page.goto("/");
  await askForCode(page, newAddress());
  await codeField(page).fill("1234567");
  await signInButton(page).click();
  await expect(fault(page)).toHaveText(/^That code did not work/);
  const first = await fault(page).elementHandle();

  await signInButton(page).click();

  await expect.poll(() => first?.evaluate((alert) => alert.isConnected)).toBe(false);
  await expect(fault(page)).toHaveText(/^That code did not work/);
});

test("a code the server takes, followed by a check-in that does not let the app in, says sign-in did not finish rather than waiting for ever", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");
  await askForCode(page, address);
  await page.route("**/api/v1/account", (route) => route.fulfill({ status: 401, json: { error: "signed-out" } }));

  await codeField(page).fill((await codes.sent(address)).code);
  await signInButton(page).click();

  await expect(fault(page)).toHaveText("Sign-in did not finish. Send a new code and try again.");
  await expect(signInButton(page)).toHaveAttribute("aria-disabled", "false");
});

test("a click that opens Google in another tab leaves this page's button as it was", async ({ page, context }) => {
  await page.goto("/");
  const google = page.getByRole("link", { name: "Continue with Google" });

  const opened = context.waitForEvent("page");
  await google.click({ modifiers: ["ControlOrMeta"] });
  await (await opened).close();

  await expect(google).toHaveAttribute("aria-disabled", "false");
  await expect(google).toHaveText("Continue with Google");
});

test("too many codes asked for, the provider not answering, and our server not answering are each said under the field", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");

  await codes.nextAnswer(address, 429);
  await addressField(page).fill(address);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(fault(page)).toHaveText("Too many codes were asked for. Wait a few minutes, then try again.");

  await codes.nextAnswer(address, 503);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(fault(page)).toHaveText("We can't reach our sign-in provider. Try again shortly.");

  await page.route("**/api/v1/auth/code", (route) => route.abort("connectionrefused"));
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(fault(page)).toHaveText("We can't reach our server. Try again shortly.");
  await page.unroute("**/api/v1/auth/code");

  await askForCode(page, address);
  await codes.nextAnswer(address, 503);
  await codeField(page).fill((await codes.sent(address)).code);
  await signInButton(page).click();
  await expect(fault(page)).toHaveText("We can't reach our sign-in provider. Try again shortly.");
  await codes.nextAnswer(address, 429);
  await signInButton(page).click();
  await expect(fault(page)).toHaveText("Too many codes were asked for. Wait a few minutes, then try again.");
  // None of these is a message about an action elsewhere, so the notification area says nothing.
  await expect(page.getByRole("list", { name: "Notifications" })).toHaveCount(0);
});

test("each button says what it is doing while it waits, and a second press sends nothing more", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");
  const held: Route[] = [];
  await page.route("**/api/v1/auth/code**", (route) => void held.push(route));

  await addressField(page).fill(address);
  await page.getByRole("button", { name: "Email me a code" }).click();
  const sending = page.getByRole("button", { name: "Sending…" });
  await expect(sending).toHaveAttribute("aria-disabled", "true");
  // Forced: Playwright would otherwise wait for the button to be pressable again.
  await sending.click({ force: true });
  await addressField(page).press("Enter");
  await expect.poll(() => held.length).toBe(1);
  await held[0]?.continue();
  await expect(codeField(page)).toBeFocused();

  await codeField(page).fill((await codes.sent(address)).code);
  await signInButton(page).click();
  const signingIn = page.getByRole("button", { name: "Signing in…" });
  await expect(signingIn).toHaveAttribute("aria-disabled", "true");
  await signingIn.click({ force: true });
  await codeField(page).press("Enter");
  await expect.poll(() => held.length).toBe(2);
  await held[1]?.continue();
  await expect(accountButton(page)).toBeVisible();
  expect(held).toHaveLength(2);
});

test("the whole form works from the keyboard alone: Tab to the address, Enter sends, the code is typed where focus lands, Enter signs in", async ({ page }) => {
  const address = newAddress();
  await page.goto("/");
  await expect(signInHeading(page)).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Continue with Google" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(addressField(page)).toBeFocused();
  await page.keyboard.type("not an address");
  await page.keyboard.press("Enter");
  await expect(fault(page)).toBeVisible();
  await expect(addressField(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(address);
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(codeField(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Use another address" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(addressField(page)).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(codeField(page)).toBeFocused();
  await page.keyboard.type((await codes.sent(address)).code);
  await page.keyboard.press("Enter");
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${address}`);
});

test("the sign-in page offers Google first, then or, then the email form, in one card", async ({ page }) => {
  await page.goto("/");

  const card = page.getByRole("region", { name: "Sign in" });
  await expect(card.getByRole("heading")).toHaveText("Sign in");
  await expect(card).toContainText("Sign inNew here? Signing in makes your account.Continue with GoogleorEmail addressEmail me a code");
  // Google's mark is drawn in the page, so nothing is fetched from Google.
  await expect(card.getByRole("link", { name: "Continue with Google" }).locator("svg path")).toHaveCount(4);
  await expect(card.getByRole("link", { name: "Continue with Google" })).toHaveAttribute("href", "/api/v1/auth/google");
});
