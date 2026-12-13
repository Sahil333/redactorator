import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { expect, type Request } from "@playwright/test";
import { appUrl } from "../../playwright.config";
import { test } from "./coverage";
import { builtApp, fixturePath, inkedPixels, markText, oneWordPdf, openApp, openPdf, restorePasted, restoreResult, setMode, showCleaned, twoPagePdf } from "./app";
import { chooseProfile, findingRows, realModelStageEnded, runButton, storedModel } from "./auto";
import { connectionsMade, fakeModelFiles } from "./fakes";
import { goldenSession } from "./goldenSession";
import { accountIdOf, codes, documentsUsed, newIdentity, sharedAccount, signedOut, signingInNextAs, signInAs, signInWithCode, standIn, stripeStandInOrigin } from "./account";

// A document id, as the engine makes it.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The same server under another origin: reachable, so only the policy can stop a request to it.
const otherOrigin = `http://localhost:${new URL(appUrl).port}/`;

const fetchOtherOrigin = (url: string) =>
  fetch(url, { mode: "no-cors" }).then(
    () => "sent",
    () => "blocked",
  );

test.describe("from sign-in", () => {
  test.use(signedOut);

  test("every request in a session goes to the app's own origin, but for the page's trip to the sign-in provider for Google", async ({ page, context, baseURL }) => {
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

test("the check-in carries the session cookie and nothing else, and answers the account's id, state and address only", async ({ page, context }) => {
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
  expect(answer).toEqual({ id: expect.stringMatching(/^acct-[a-z2-7]{20}$/), state: "paid", email: sharedAccount.email, record: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/) });
});

test.describe("as a free account", () => {
  test.use(signedOut);

  test("the claim carries the session cookie and a body of the new documents' ids and allOrNothing, nothing else", async ({ page, context }) => {
    await signInAs(page, newIdentity("email"));
    await openApp(page, "/", { account: await accountIdOf(page) });
    const claims: Request[] = [];
    context.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/v1/documents/claim") claims.push(request);
    });

    await openPdf(page, oneWordPdf, twoPagePdf);
    await expect(page.getByRole("navigation", { name: "Documents" }).getByRole("button")).toHaveCount(2);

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

  test("the trip to pay leaves only by page navigations to the Stripe stand-in, and the app's own navigations to billing carry the session cookie and nothing of a document", async ({ page, context, baseURL }) => {
    await signInAs(page, newIdentity("email"));
    await documentsUsed(page, 10);
    await openApp(page, "/", { account: await accountIdOf(page) });
    const requested: Request[] = [];
    context.on("request", (request) => requested.push(request));

    await page.getByRole("link", { name: "Upgrade" }).click();
    await expect(page.getByLabel("Choose PDFs")).toBeEnabled();
    await page.getByRole("button", { name: /^Account: / }).click();
    await page.getByRole("menuitem", { name: "Manage plan" }).click();
    await page.getByRole("link", { name: "Return" }).click();
    await expect(page.getByLabel("Choose PDFs")).toBeEnabled();

    const appOrigin = new URL(baseURL ?? "").origin;
    const elsewhere = requested.filter((request) => new URL(request.url()).origin !== appOrigin);
    expect(elsewhere.length).toBeGreaterThan(0);
    expect(elsewhere.every((request) => new URL(request.url()).origin === stripeStandInOrigin && request.isNavigationRequest())).toBe(true);
    const session = (await context.cookies()).find(({ name }) => name === "rd_session");
    const billing = requested.filter((request) => new URL(request.url()).pathname.startsWith("/api/v1/billing/"));
    expect(billing.map((request) => new URL(request.url()).pathname)).toEqual(["/api/v1/billing/checkout", "/api/v1/billing/return", "/api/v1/billing/portal", "/api/v1/billing/return"]);
    for (const trip of billing) {
      const { referrer, ...rest } = await carried(trip);
      expect(rest).toEqual({ method: "GET", body: null, query: "", cookie: `rd_session=${session?.value}` });
      // A navigation names the page it came from, by the browser's default: the app's start page or the stand-in's origin, never more.
      expect([undefined, `${appOrigin}/`, `${stripeStandInOrigin}/`]).toContain(referrer);
    }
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

test("a PDF opens and renders with the network off", async ({ page, context }) => {
  await openApp(page);
  await context.setOffline(true);

  await openPdf(page, twoPagePdf);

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
  const engine = page.workers().find((worker) => new URL(worker.url()).pathname.startsWith("/assets/worker-"));
  expect(engine).toBeDefined();
  expect(await engine?.evaluate(fetchOtherOrigin, otherOrigin)).toBe("blocked");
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
  await expect(runButton(page)).toBeEnabled();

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
