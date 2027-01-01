import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { expect, type Page, type Request } from "@playwright/test";
import { appUrl } from "../../playwright.config";
import { test } from "./coverage";
import { addDocuments, approve, builtApp, documentButtons, documentId, downloadVersionFile, firstProject, fixturePath, inkedPixels, janeRoe, letterA, markText, messageText, messageWith, oneWordPdf, openApp, openPdf, phaseBand, restorePasted, restoreResult, setMode, showCleaned, twoPagePdf } from "./app";
import { chooseProfile, findingRows, modelDownloaded, realModelStageEnded, runAuto, runButton, storedModel } from "./auto";
import { pasteText } from "./clipboard";
import { connectionsMade, fakeModelFiles, fakeOcrEngine } from "./fakes";
import { wordsOf } from "./leakVectors";
import { textShows } from "./textFiles";
import { goldenSession } from "./goldenSession";
import { accountButton, accountIdOf, codes, day, documentsUsed, newIdentity, paymentSentences, razorpay, razorpayPagesOrigin, razorpayStandIn, secondsNow, sharedAccount, signedInBefore, signedOut, signingInNextAs, signInAs, signInWithCode, standIn, subscribedAs, subscriptionsOf } from "./account";
import { declineOffer, movePage, moveTo, newAddress, openWith, signInButton } from "./visitors";

// A document id, as the engine makes it.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The same server under another origin: reachable, so only the policy can stop a request to it.
const otherOrigin = `http://localhost:${new URL(appUrl).port}/`;

/**
 * Opens the app once the download worker has asked for the model's list of pieces, as it does at
 * every load, so a test that records requests from then on sees only those its own steps make.
 */
async function openAppListed(page: Page, account: string): Promise<void> {
  const listed = page.waitForRequest((request) => new URL(request.url()).pathname === "/model-files.json");
  await openApp(page, "/", { account });
  await listed;
}

const fetchOtherOrigin = (url: string) =>
  fetch(url, { mode: "no-cors" }).then(
    () => "sent",
    () => "blocked",
  );

test.describe("from sign-in", () => {
  test.use(signedOut);

  test("every request in a session goes to the app's own origin, but for the page's trip to the sign-in provider for Google", async ({ page, context, baseURL }) => {
    await signedInBefore(page);
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));

    await page.goto("/");
    await signingInNextAs(page, newIdentity("google"));
    await page.getByRole("link", { name: "Continue with Google" }).click();
    await openApp(page);
    await openPdf(page, twoPagePdf);
    await expect.poll(() => inkedPixels(page.getByRole("img", { name: "Page 1" }))).toBeGreaterThan(0);

    const appOrigin = new URL(baseURL ?? "").origin;
    const elsewhere = requested.filter((request) => new URL(request.url()).origin !== appOrigin);
    // The engine worker fetches the WebAssembly file, so seeing it shows worker traffic is recorded too.
    expect(requested.some((request) => request.url().endsWith(".wasm"))).toBe(true);
    expect(elsewhere.map((request) => [new URL(request.url()).origin, request.isNavigationRequest()])).toEqual([[`http://127.0.0.1:${standIn.port}`, true]]);
  });
});

test.describe("signing in with an emailed code", () => {
  test.use(signedOut);

  test("every request goes to the app's own origin, and the two calls carry the Origin, the address or the code, and the code's cookie, nothing else", async ({ page, context, baseURL }) => {
    await signedInBefore(page);
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));
    const address = `network-${crypto.randomUUID()}@example.com`;
    await page.goto("/");

    await signInWithCode(page, address);
    await openApp(page, "/", { account: await accountIdOf(page) });

    const appOrigin = new URL(baseURL ?? "").origin;
    expect(requested.filter((request) => new URL(request.url()).origin !== appOrigin).map((request) => request.url())).toEqual([]);
    const calls = requested.filter((request) => new URL(request.url()).pathname.startsWith("/api/v1/auth/"));
    expect(calls.map((request) => new URL(request.url()).pathname)).toEqual(["/api/v1/auth/code", "/api/v1/auth/code/sign-in"]);
    const [ask, signIn] = calls;
    const askHeaders = await ask?.allHeaders();
    expect({ ...(await carried(ask)), origin: askHeaders?.origin, body: ask?.postDataJSON() }).toEqual({ method: "POST", body: { email: address }, query: "", cookie: undefined, referrer: undefined, origin: appOrigin });
    const signInHeaders = await signIn?.allHeaders();
    const sentCookie = (await (await ask?.response())?.allHeaders())?.["set-cookie"]?.split(";")[0];
    expect(sentCookie).toMatch(/^rd_code=[\w-]+\.[\w-]+\.[\w-]+$/);
    expect({ ...(await carried(signIn)), origin: signInHeaders?.origin, body: signIn?.postDataJSON() }).toEqual({
      method: "POST",
      body: { code: expect.stringMatching(/^\d{6}$/) },
      query: "",
      cookie: sentCookie,
      referrer: undefined,
      origin: appOrigin,
    });
    // The code's cookie is limited to the code's calls: the check-in never carries it.
    const checkIns = requested.filter((request) => new URL(request.url()).pathname === "/api/v1/account");
    for (const checkIn of checkIns) expect((await checkIn.allHeaders()).cookie ?? "").not.toContain("rd_code");
    await expect(codes.sent(address)).rejects.toThrow();
  });
});

test.describe("as a visitor", () => {
  test.use(signedOut);

  test("a whole session, up to the account it signs in to, sends only the app's files, the check-in, the steps and the code's calls, and none holds a document's id, name or text", async ({ page, context, baseURL }) => {
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));
    await openWith(page, oneWordPdf, twoPagePdf);
    const ids = await Promise.all(["one-word.pdf", "two-pages.pdf"].map((file) => documentId(page, firstProject, file, "visitor")));
    await documentButtons(page).filter({ hasText: "one-word.pdf" }).click();
    await markText(page, 1, janeRoe, "Person");
    await approve(page, undefined);
    await downloadVersionFile(page);
    await declineOffer(page);
    await pasteText(page, "Dear Rajesh Sharma", "Verma notice");
    await addDocuments(page, letterA);
    await expect(messageWith(page, "You can add 3 documents without signing in.")).toBeVisible();
    const address = newAddress();
    await signInButton(page).click();
    await signInWithCode(page, address, movePage(page));
    await moveTo(page, address);

    const appOrigin = new URL(baseURL ?? "").origin;
    expect(requested.filter((request) => new URL(request.url()).origin !== appOrigin).map((request) => request.url())).toEqual([]);
    const calls = requested.filter((request) => new URL(request.url()).pathname.startsWith("/api/"));
    expect([...new Set(calls.map((request) => `${request.method()} ${new URL(request.url()).pathname}`))].sort()).toEqual([
      "GET /api/v1/account",
      "POST /api/v1/auth/code",
      "POST /api/v1/auth/code/sign-in",
      "POST /api/v1/steps",
    ]);
    const rest = requested.filter((request) => !calls.includes(request));
    expect(rest.filter((request) => request.method() !== "GET" || request.postData() !== null).map((request) => request.url())).toEqual([]);
    const steps = calls.filter((request) => new URL(request.url()).pathname === "/api/v1/steps");
    expect(steps.map((request) => request.postData())).toEqual(["visitor-opened", "visitor-added", "visitor-downloaded", "visitor-limit", "visitor-signed-in"].map((step) => JSON.stringify({ step })));
    for (const request of requested) {
      const sent = decodeURIComponent(`${request.url()} ${JSON.stringify(await request.allHeaders())} ${request.postData() ?? ""}`);
      for (const id of ids) expect(sent).not.toContain(id);
      expect(sent).not.toMatch(/one-word|two-pages|letter-a|Jane|Rajesh|Sharma|Verma|Unnamed/i);
    }
  });
});

test("the check-in carries the session cookie and nothing else, and answers the account's id, state, address and where it is with the tour only", async ({ page, context }) => {
  const requests: Request[] = [];
  context.on("request", (request) => requests.push(request));

  await openApp(page);

  const checkIns = requests.filter((request) => new URL(request.url()).pathname === "/api/v1/account");
  expect(checkIns.length).toBeGreaterThan(0);
  const session = (await context.cookies()).find(({ name }) => name === "rd_session");
  expect(session).toBeDefined();
  for (const checkIn of checkIns) {
    const headers = await checkIn.allHeaders();
    expect({ ...(await carried(checkIn)), origin: headers.origin }).toEqual({ method: "GET", body: null, query: "", cookie: `rd_session=${session?.value}`, referrer: undefined, origin: undefined });
  }
  const answer: unknown = await (await checkIns[0]?.response())?.json();
  expect(answer).toEqual({ id: expect.stringMatching(/^acct-[a-z2-7]{20}$/), state: "paid", email: sharedAccount.email, tour: "answered", record: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/) });
});

test.describe("as a free account", () => {
  test.use(signedOut);

  test("a pasted text, its name and its copy are in no request: adding it sends the claim's id alone", async ({ page, context, baseURL }) => {
    await signInAs(page, newIdentity("email"));
    await openApp(page, "/", { account: await accountIdOf(page) });
    await openPdf(page, oneWordPdf);
    await expect(documentButtons(page)).toHaveCount(1);
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));

    await pasteText(page, "Dear Rajesh Sharma,\n\nPAN: ABCPS1234F\n", "Verma notice");
    await textShows(page, "Verma notice.txt");
    await runAuto(page);
    await approve(page, undefined);
    await phaseBand(page).getByRole("button", { name: "Copy", exact: true }).click();
    await page.getByRole("menuitem", { name: "Copy pseudonymised" }).click();
    await expect(phaseBand(page).getByRole("button", { name: "Copied" })).toBeVisible();

    const appOrigin = new URL(baseURL ?? "").origin;
    expect(requested.filter((request) => new URL(request.url()).origin !== appOrigin).map((request) => request.url())).toEqual([]);
    for (const request of requested) {
      const sent = decodeURIComponent(`${request.url()} ${JSON.stringify(await request.allHeaders())} ${request.postData() ?? ""}`);
      expect(sent).not.toMatch(/Rajesh|Sharma|ABCPS1234F|Verma/i);
    }
    const posted = requested.filter((request) => request.method() !== "GET");
    expect(posted.map((request) => [new URL(request.url()).pathname, request.postDataJSON()])).toEqual([["/api/v1/documents/claim", { ids: [expect.stringMatching(uuid)], allOrNothing: false }]]);
  });

  test("the claim carries the session cookie and a body of the new documents' ids and allOrNothing, nothing else", async ({ page, context }) => {
    await signInAs(page, newIdentity("email"));
    await openApp(page, "/", { account: await accountIdOf(page) });
    const claims: Request[] = [];
    context.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/v1/documents/claim") claims.push(request);
    });

    await openPdf(page, oneWordPdf, twoPagePdf);
    await expect(documentButtons(page)).toHaveCount(2);

    expect(claims).toHaveLength(1);
    const [claim] = claims;
    const session = (await context.cookies()).find(({ name }) => name === "rd_session");
    const headers = await claim?.allHeaders();
    expect({ method: claim?.method(), cookie: headers?.cookie, referrer: headers?.referer, query: new URL(claim?.url() ?? "").search }).toEqual({
      method: "POST",
      cookie: `rd_session=${session?.value}`,
      referrer: undefined,
      query: "",
    });
    const body: unknown = claim?.postDataJSON();
    expect(body).toEqual({ ids: [expect.stringMatching(uuid), expect.stringMatching(uuid)], allOrNothing: false });
  });
});

test.describe("as a free account that pays", () => {
  test.use(signedOut);

  test("the trip to pay leaves only by the hand-off page's form and navigations to Razorpay's stand-in, and every request of it carries what section 8 lists and nothing of a document", async ({ page, context, baseURL }) => {
    await signInAs(page, newIdentity("email"));
    await documentsUsed(page, 10);
    await openAppListed(page, await accountIdOf(page));
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));
    const appOrigin = new URL(baseURL ?? "").origin;
    const appPage = page.url().split("#")[0];

    // Leaving Razorpay's page, then paying on a second visit, which reuses the subscription.
    await page.getByRole("link", { name: "Upgrade" }).click();
    await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
    await page.getByRole("button", { name: "Cancel Payment" }).click();
    await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
    await page.getByRole("link", { name: "Upgrade" }).click();
    await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
    await page.getByRole("button", { name: "Pay", exact: true }).click();
    await expect(page.getByLabel("Choose files")).toBeEnabled();
    await expect(page.getByText(/free documents/)).toHaveCount(0);

    const session = `rd_session=${(await context.cookies()).find(({ name }) => name === "rd_session")?.value}`;
    const path = (request: Request) => new URL(request.url()).pathname;
    const payment = requested.filter((request) => path(request).startsWith("/api/v1/billing/") || new URL(request.url()).origin === razorpayPagesOrigin);
    const subscription = /\/cancelled\/(sub_\w+)$/.exec(payment.map(path).find((each) => each.includes("/cancelled/")) ?? "")?.[1] ?? "";
    const described = payment.map((request) => `${request.method()} ${new URL(request.url()).origin === appOrigin ? "app" : "razorpay"} ${path(request).replace(/^\/checkout\/visit_\w+\//, "/checkout/<visit>/")}`);
    expect(described).toEqual([
      "GET app /api/v1/billing/checkout",
      "GET app /api/v1/billing/pay.js",
      "POST razorpay /v1/checkout/embedded",
      "POST razorpay /checkout/<visit>/cancel",
      `GET app /api/v1/billing/cancelled/${subscription}`,
      "GET app /api/v1/billing/checkout",
      "GET app /api/v1/billing/pay.js",
      "POST razorpay /v1/checkout/embedded",
      "POST razorpay /checkout/<visit>/pay",
      `POST app /api/v1/billing/return/${subscription}`,
    ]);
    // Every request to another origin is a page navigation to Razorpay's stand-in: the form's post and its own pages.
    const elsewhere = requested.filter((request) => new URL(request.url()).origin !== appOrigin);
    expect(elsewhere.every((request) => new URL(request.url()).origin === razorpayPagesOrigin && request.isNavigationRequest())).toBe(true);

    const [checkout, script, form, , cancelled] = payment;
    if (checkout === undefined || form === undefined) throw new Error("The trip to pay made no checkout or no form post");
    // The app's navigation to checkout: the session cookie and the app's page address, nothing else.
    expect(await carried(checkout)).toEqual({ method: "GET", body: null, query: "", cookie: session, referrer: appPage });
    // The hand-off page loads its script from our origin, and nothing else, before its form posts.
    expect(await carried(script)).toEqual({ method: "GET", body: null, query: "", cookie: session, referrer: `${appOrigin}/api/v1/billing/checkout` });
    expect(requested.slice(requested.indexOf(checkout) + 1, requested.indexOf(form))).toEqual([script]);
    // The form carries only what the server set, and only the app's origin as its referrer.
    const { body: formBody, ...formRest } = await carried(form);
    expect(formRest).toEqual({ method: "POST", query: "", cookie: undefined, referrer: `${appOrigin}/` });
    expect(Object.fromEntries(new URLSearchParams(formBody?.toString()))).toEqual({
      key_id: razorpayStandIn.keyId,
      subscription_id: subscription,
      amount: "129900",
      currency: "INR",
      recurring: "1",
      name: "LocalGuard AI",
      description: "Monthly plan",
      callback_url: `${appOrigin}/api/v1/billing/return/${subscription}`,
      cancel_url: `${appOrigin}/api/v1/billing/cancelled/${subscription}`,
    });
    // Razorpay's way back after leaving its page adds nothing.
    expect((await carried(cancelled)).query).toBe("");
    expect((await carried(cancelled)).body).toBeNull();
    // Razorpay's post back is cross-site: no cookie, the three signed fields, and Razorpay's origin as referrer.
    const back = payment.at(-1);
    const { body: backBody, ...backRest } = await carried(back);
    expect(backRest).toEqual({ method: "POST", query: "", cookie: undefined, referrer: `${razorpayPagesOrigin}/` });
    expect(Object.keys(Object.fromEntries(new URLSearchParams(backBody?.toString())))).toEqual(["razorpay_payment_id", "razorpay_subscription_id", "razorpay_signature"]);
  });
});

test.describe("coming back from Razorpay", () => {
  test.use(signedOut);

  test("while the payment is being confirmed, the check-ins every 30 seconds carry the session cookie and nothing else, nothing of the way back included", async ({ page, context }) => {
    await page.clock.install();
    const person = newIdentity("email");
    await signInAs(page, person);
    await documentsUsed(page, 10);
    await openApp(page, "/", { account: await accountIdOf(page) });
    await accountButton(page).click();
    await page.getByRole("menuitem", { name: "Upgrade" }).click();
    await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
    const [paying] = subscriptionsOf(person.email);
    await razorpay.confirmed(paying?.id ?? "", false);
    await page.getByRole("button", { name: "Pay", exact: true }).click();
    await expect(messageText(page, paymentSentences.notYetConfirmed)).toBeVisible();
    const checkIns: Request[] = [];
    context.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/v1/account") checkIns.push(request);
    });

    await page.clock.fastForward(30_000);
    await page.clock.fastForward(30_000);

    await expect.poll(() => checkIns.length).toBe(2);
    const session = `rd_session=${(await context.cookies()).find(({ name }) => name === "rd_session")?.value}`;
    for (const checkIn of checkIns) expect({ ...(await carried(checkIn)), origin: (await checkIn.allHeaders()).origin }).toEqual({ method: "GET", body: null, query: "", cookie: session, referrer: undefined, origin: undefined });
  });

  test("Change payment method is a new tab's navigation to the payment method with the session cookie and no referrer, which the server sends on to Razorpay's page for the live subscription; nothing else leaves", async ({ page, context, baseURL }) => {
    await signInAs(page, newIdentity("email"));
    const subscription = await subscribedAs(page, { start: secondsNow() - 31 * day, end: secondsNow() - day }, [{ start: secondsNow() - day, end: secondsNow() + 29 * day, paid: false }]);
    await openAppListed(page, await accountIdOf(page));
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));
    const appOrigin = new URL(baseURL ?? "").origin;

    const [razorpayTab] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "Change payment method" }).click()]);
    await expect(razorpayTab.getByText("Your subscription is active")).toBeVisible();

    const session = `rd_session=${(await context.cookies()).find(({ name }) => name === "rd_session")?.value}`;
    const described = requested.map((request) => `${request.method()} ${new URL(request.url()).origin === appOrigin ? "app" : "razorpay"} ${new URL(request.url()).pathname}`);
    expect(described).toEqual(["GET app /api/v1/billing/payment-method", `GET razorpay /subscriptions/${subscription}`]);
    const [method, onRazorpay] = requested;
    expect(method?.isNavigationRequest()).toBe(true);
    expect(await carried(method)).toEqual({ method: "GET", body: null, query: "", cookie: session, referrer: undefined });
    expect(onRazorpay?.isNavigationRequest()).toBe(true);
    expect(await carried(onRazorpay)).toEqual({ method: "GET", body: null, query: "", cookie: undefined, referrer: undefined });
  });
});

test.describe("managing the plan", () => {
  test.use(signedOut);

  test("Your plan's call carries the session cookie and nothing else, Invoice is a new tab's navigation with the cookie and no referrer, and Cancel plan carries the cookie and the Origin with no body; nothing else leaves", async ({ page, context, baseURL }) => {
    await signInAs(page, newIdentity("email"));
    const subscription = await subscribedAs(page, { start: secondsNow() - day, end: secondsNow() + 29 * day });
    const [invoice] = await razorpay.invoices(subscription);
    await openAppListed(page, await accountIdOf(page));
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));
    const appOrigin = new URL(baseURL ?? "").origin;

    await accountButton(page).click();
    await page.getByRole("menuitem", { name: "Manage plan" }).click();
    const panel = page.getByRole("dialog", { name: "Your plan" });
    const [invoiceTab] = await Promise.all([context.waitForEvent("page"), panel.getByRole("link", { name: "Invoice" }).click()]);
    await expect(invoiceTab.getByText(`Invoice ID: ${invoice}`)).toBeVisible();
    await panel.getByRole("button", { name: "Cancel plan" }).click();
    await page.getByRole("dialog", { name: "Cancel your plan?" }).getByRole("button", { name: "Cancel plan" }).click();
    await expect(messageWith(page, "Your plan is cancelled.")).toBeVisible();

    const session = `rd_session=${(await context.cookies()).find(({ name }) => name === "rd_session")?.value}`;
    // The rupee sign needs a part of the app's typeface not loaded before, which "the app's typeface is bundled with it" checks.
    const managing = requested.filter((request) => !new URL(request.url()).pathname.startsWith("/assets/"));
    const described = managing.map((request) => `${request.method()} ${new URL(request.url()).origin === appOrigin ? "app" : "razorpay"} ${new URL(request.url()).pathname}`);
    // After the cancel, the app checks in at once for the record that says the plan will not renew.
    expect(described).toEqual(["GET app /api/v1/billing/plan", `GET app /api/v1/billing/invoice/${invoice}`, `GET razorpay /invoices/${invoice}`, "POST app /api/v1/billing/cancel", "GET app /api/v1/account"]);
    const [plan, toInvoice, onRazorpay, cancel] = managing;
    expect({ ...(await carried(plan)), origin: (await plan?.allHeaders())?.origin }).toEqual({ method: "GET", body: null, query: "", cookie: session, referrer: undefined, origin: undefined });
    expect(toInvoice?.isNavigationRequest()).toBe(true);
    expect(await carried(toInvoice)).toEqual({ method: "GET", body: null, query: "", cookie: session, referrer: undefined });
    expect(onRazorpay?.isNavigationRequest()).toBe(true);
    expect(await carried(onRazorpay)).toEqual({ method: "GET", body: null, query: "", cookie: undefined, referrer: undefined });
    expect({ ...(await carried(cancel)), origin: (await cancel?.allHeaders())?.origin }).toEqual({ method: "POST", body: null, query: "", cookie: session, referrer: undefined, origin: appOrigin });
  });
});

test.describe("with the service worker", () => {
  // Service workers are blocked in every other test of this file (playwright.config.ts).
  test.use({ serviceWorkers: "allow" });

  test("the worker asks the app's own origin for the app's built files and nothing else, each a plain GET with no cookie or body", async ({ page, context, baseURL }) => {
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));

    await openApp(page);
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    await openPdf(page, twoPagePdf);
    await expect.poll(() => inkedPixels(page.getByRole("img", { name: "Page 1" }))).toBeGreaterThan(0);

    const appOrigin = new URL(baseURL ?? "").origin;
    expect(requested.filter((request) => new URL(request.url()).origin !== appOrigin).map((request) => request.url())).toEqual([]);
    const byWorker = requested.filter((request) => request.serviceWorker() !== null);
    const built = (await readdir(builtApp, { recursive: true, withFileTypes: true })).filter((file) => file.isFile()).map((file) => `/${relative(builtApp, join(file.parentPath, file.name))}`);
    expect(byWorker.map((request) => new URL(request.url()).pathname).sort()).toEqual(built.sort());
    for (const request of byWorker) {
      const { query, ...rest } = await carried(request);
      expect(rest).toMatchObject({ method: "GET", body: null, cookie: undefined });
      // A file not named by its content is asked for with its revision, so no copy the browser kept stands in for it.
      expect(query).toMatch(/^(\?__WB_REVISION__=[0-9a-f]+)?$/);
    }
  });
});

test("a whole session opens no WebSocket or EventSource, in the page or the PDF worker", async ({ page }) => {
  const connections = await connectionsMade(page);

  await goldenSession(page);

  expect(connections()).toEqual([]);
});

test("once the PDF engine has loaded, a PDF is added, opens and renders with the network off", async ({ page, context }) => {
  // The engine loads with the workbench; offline from a cold start, the service worker serves it (service-worker.spec.ts).
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await context.setOffline(true);

  await addDocuments(page, twoPagePdf);
  await documentButtons(page).filter({ hasText: "two-pages.pdf" }).click();

  await expect(page.getByRole("status")).toHaveText("Page 1 of 2");
  await expect.poll(() => inkedPixels(page.getByRole("img", { name: "Page 1" }))).toBeGreaterThan(500);
});

test("the content security policy blocks requests to other origins from the page and the worker", async ({
  page,
  context,
}) => {
  const control = await context.newPage();
  expect(await control.evaluate(fetchOtherOrigin, otherOrigin)).toBe("sent");

  await openApp(page);
  expect(await page.evaluate(fetchOtherOrigin, otherOrigin)).toBe("blocked");
  // The PDF worker starts with the workbench.
  await openPdf(page, oneWordPdf);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  const engine = page.workers().find((worker) => new URL(worker.url()).pathname.startsWith("/assets/worker-"));
  expect(engine).toBeDefined();
  expect(await engine?.evaluate(fetchOtherOrigin, otherOrigin)).toBe("blocked");
});

test("the OCR worker loads from the app's origin and may reach no other origin", async ({ page, baseURL }) => {
  const engine = await fakeOcrEngine(page, { pictures: wordsOf("fixtures/ocr-scan.pdf").map((picture) => (picture.page === 1 ? { ...picture, does: "hold" } : picture)) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, fixturePath("fixtures/ocr-scan.pdf"));
  // The engine holds page 1, so the worker that loaded it is alive.
  await expect.poll(() => engine.reads()).toEqual(["1 0"]);

  const reader = page.workers().find((worker) => new URL(worker.url()).pathname.startsWith("/assets/ocrWorker-"));
  expect(new URL(reader?.url() ?? "").origin).toBe(new URL(baseURL ?? "").origin);
  expect(await reader?.evaluate(fetchOtherOrigin, otherOrigin)).toBe("blocked");
  await engine.release();
});

test("the detection worker loads from the app's origin, makes no request, and may reach no other origin", async ({ page, context, baseURL }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-card.pdf"));
  await chooseProfile(page, []);
  const requested: string[] = [];
  context.on("request", (request) => requested.push(request.url()));

  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);

  const paths = requested.map((url) => new URL(url));
  expect(paths.filter((url) => url.origin !== new URL(baseURL ?? "").origin)).toEqual([]);
  expect(paths.some(({ pathname }) => /^\/assets\/detectWorker-[^/]+\.js$/.test(pathname))).toBe(true);
  // A run fetches the worker's own scripts and nothing else: no pack, list or value goes over the wire.
  expect(paths.filter(({ pathname }) => !/^\/assets\/[^/]+\.js$/.test(pathname))).toEqual([]);
  const detector = page.workers().find((worker) => new URL(worker.url()).pathname.startsWith("/assets/detectWorker-"));
  expect(detector).toBeDefined();
  expect(await detector?.evaluate(fetchOtherOrigin, otherOrigin)).toBe("blocked");
});

test("the app's typeface is bundled with it and loads from its own origin", async ({ page }) => {
  const fonts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "font") fonts.push(request.url());
  });
  await openApp(page);

  await expect
    .poll(() =>
      page.evaluate(() => [...document.fonts].some((font) => font.family.includes("Atkinson Hyperlegible Next") && font.status === "loaded")),
    )
    .toBe(true);
  expect(fonts.length).toBeGreaterThan(0);
  expect(fonts.every((url) => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
});

test("a restore of a reply that holds a remote image and a link sends no request, also when the link's text is clicked", async ({ page, context }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/pseudonym-two-values.pdf"));
  await markText(page, 1, [133.4, 79.1, 184.7, 95.6], "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  const requested: string[] = [];
  context.on("request", (request) => requested.push(request.url()));
  const loaded = () => page.evaluate(() => performance.getEntriesByType("resource").length);
  const before = await loaded();
  // The test server's policy stops a load from another site before it is a request, so a load
  // the page tries shows as a violation of that policy. The app does not count on the policy.
  const tried = () => page.evaluate(() => Reflect.get(window, "tried"));
  await page.evaluate(() => {
    const tried: string[] = [];
    Reflect.set(window, "tried", tried);
    document.addEventListener("securitypolicyviolation", (event) => tried.push(event.blockedURI));
  });

  await restorePasted(
    page,
    "![PERSON_1](https://example.com/photo.png?of=PERSON_1) [ask PERSON_1](<https://example.com/?q=PERSON_1>) https://example.com/PERSON_1 <img src=\"https://example.com/raw.png\">",
  );
  await expect(restoreResult(page)).toContainText("ask Jane Roe");
  await restoreResult(page).getByText("ask Jane Roe").click();
  await restoreResult(page).getByText("https://example.com/Jane").first().click();
  // The page has had every chance to load what it was going to load.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 500))));

  expect(requested).toEqual([]);
  expect(await loaded()).toBe(before);
  expect(await tried()).toEqual([]);
  // An image of another site, put on the page here, does show as tried.
  await page.evaluate(() => document.body.append(Object.assign(document.createElement("img"), { src: "https://example.com/control.png" })));
  await expect.poll(tried).toEqual(["https://example.com/control.png"]);
});

/** What a request carries beyond its address. */
async function carried(request: Request | undefined) {
  if (request === undefined) throw new Error("No such request was made");
  const headers = await request.allHeaders();
  return { method: request.method(), body: request.postDataBuffer(), query: new URL(request.url()).search, cookie: headers.cookie, referrer: headers.referer };
}

test("a download's requests are each a plain GET for a piece model-files.json lists, with no body, cookie, query or referrer, and none goes to another origin", async ({ page, context, baseURL }) => {
  const appOrigin = new URL(baseURL ?? "").origin;
  // The session cookie is there too, and a piece carries neither.
  expect((await context.cookies()).map(({ name }) => name)).toContain("rd_session");
  // The page's own requests carry this cookie; a request for a piece must not.
  await context.addCookies([{ name: "kept", value: "by-the-browser", url: appOrigin }]);
  const model = await fakeModelFiles(page, [[1000, 1000], [1000]]);
  const requests: Request[] = [];
  context.on("request", (request) => requests.push(request));
  await openApp(page, "/", { auto: "untouched" });
  await openPdf(page, fixturePath("fixtures/auto-card.pdf"));
  await chooseProfile(page, []);

  await runButton(page).click();
  await page.getByRole("dialog", { name: "Download the model?" }).getByRole("button", { name: "Download", exact: true }).click();
  await modelDownloaded(page);

  expect(requests.filter((request) => new URL(request.url()).origin !== appOrigin).map((request) => request.url())).toEqual([]);
  const pieces = requests.filter((request) => new URL(request.url()).pathname.startsWith("/models/"));
  expect(pieces.map((request) => new URL(request.url()).pathname)).toEqual(model.files.files.flatMap((file) => file.pieces.map(({ address }) => address)));
  for (const piece of pieces) expect(await carried(piece)).toEqual({ method: "GET", body: null, query: "", cookie: undefined, referrer: undefined });
  // The cookie is there to be sent: the page's own document carries it.
  const opened = requests.find((request) => request.resourceType() === "document");
  expect((await opened?.allHeaders())?.cookie).toBe("kept=by-the-browser");
});

test("a run with the model stored asks for no piece, and every request stays on the app's origin", async ({ page, context, baseURL }) => {
  const model = await fakeModelFiles(page, [[1000]]);
  await storedModel(page, model);
  await openApp(page, "/", { auto: "untouched" });
  await openPdf(page, fixturePath("fixtures/auto-card.pdf"));
  await chooseProfile(page, []);
  const requested: string[] = [];
  context.on("request", (request) => requested.push(request.url()));

  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  // The run has the model stage too, in the real model worker; every request it makes counts.
  await realModelStageEnded(page);

  expect(model.requested()).toEqual([]);
  expect(requested.filter((url) => new URL(url).origin !== new URL(baseURL ?? "").origin)).toEqual([]);
});
