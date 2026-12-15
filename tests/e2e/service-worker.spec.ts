import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { expect, type Page, type Request } from "@playwright/test";
import { securityHeaders } from "../../server/headers";
import { test } from "./coverage";
import {
  addDocuments,
  applyAndDownload,
  builtApp,
  expectNotAdded,
  explorer,
  firstProject,
  janeRoe,
  markText,
  oneWordPdf,
  openApp,
  openPdf,
  projectsPageShown,
  restorePasted,
  restoreResult,
  saved,
  setMode,
  showCleaned,
  twoPagePdf,
  watchForProjectsPage,
} from "./app";
import { accountButton, accountIdOf, accountSettings, newIdentity, signedOut, signInAs, signInHeading, signingInNextAs } from "./account";
import { judge } from "./oracle";

// The service worker (docs/designs/accounts-and-offline.md, Technical Plan, section 9). Every other
// test file runs with service workers blocked (playwright.config.ts): Playwright cannot see a
// request a worker answers, and the fakes work by intercepting requests. Each test here has a
// browser context of its own, so a worker one test installs is gone in the next, and none uses a
// fake. Tests of a new release, or of the server going down, run against a second server of their
// own on a copy of the build, so they change no file the other tests are served.
test.use({ serviceWorkers: "allow" });

/** Every file the build wrote, by its path in the build, but the worker's own script and its runtime, which the worker does not keep. */
async function builtFiles(): Promise<string[]> {
  const files = await readdir(builtApp, { recursive: true, withFileTypes: true });
  return files
    .filter((file) => file.isFile())
    .map((file) => relative(builtApp, join(file.parentPath, file.name)))
    .filter((path) => path !== "sw.js" && !/^workbox-[\w-]+\.js$/.test(path))
    .sort();
}

/** The paths of the files the worker keeps, without the revision it adds to a file not named by its content. */
const savedFiles = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) {
        const url = new URL(request.url);
        url.searchParams.delete("__WB_REVISION__");
        paths.push(`${url.pathname.slice(1)}${url.search}`);
      }
    }
    return paths.sort();
  });

/** Waits until the worker has saved the app and is active, so the next load comes from it. */
const savedCopyInstalled = (page: Page): Promise<void> => page.evaluate(async () => void (await navigator.serviceWorker.ready));

/** Loads the app afresh, as when the browser is opened again: nothing of the page before is left. */
async function coldStart(page: Page): Promise<void> {
  await page.goto("about:blank");
  await page.goto("/");
}

/** The headers of the start page the worker saved. */
const savedStartPage = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname !== "/index.html") continue;
        return Object.fromEntries((await cache.match(request))?.headers.entries() ?? []);
      }
    }
    return {};
  });

/** The directive the page's policy refuses an image from another site under: the policy is in force. */
const refusedImage = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      new Promise((refused) => {
        document.addEventListener("securitypolicyviolation", (event) => refused(event.effectiveDirective), { once: true });
        document.body.append(Object.assign(document.createElement("img"), { src: "https://example.com/control.png" }));
      }),
  );

/** Marks the page, so a test can tell it was not loaded again. */
const markPage = (page: Page) => page.evaluate(() => Reflect.set(window, "notReloaded", true));
const notReloaded = (page: Page) => page.evaluate(() => Reflect.get(window, "notReloaded") === true);

const noAnswerReason = "Not added: we couldn't reach our server to check how many free documents you have left. Your files stay on this computer. Try again.";

test.describe("signed out at first", () => {
  test.use(signedOut);

  test("journey 11: with the network off, a free account opens the app and its project from a cold start, cleans a document, and an add is refused", async ({ page, context }) => {
    await signInAs(page, newIdentity("email"));
    await openApp(page, "/", { account: await accountIdOf(page) });
    await openPdf(page, oneWordPdf);
    await saved(page);
    await savedCopyInstalled(page);
    await context.setOffline(true);

    await coldStart(page);

    await page.getByRole("button", { name: firstProject, exact: true }).click();
    await markText(page, 1, janeRoe, "Person");
    const output = await applyAndDownload(page);
    await judge(oneWordPdf, output, [{ check: "absent", values: ["Jane Roe"] }]);
    await addDocuments(page, twoPagePdf);
    await expectNotAdded(page, noAnswerReason, ["two-pages.pdf"]);
  });

  test("a visitor who is not signed in gets the start page and its script, and no worker; signing in registers one", async ({ page }) => {
    const requests: Request[] = [];
    page.on("request", (request) => requests.push(request));

    await page.goto("/");
    await expect(signInHeading(page)).toBeVisible();
    // The gate has shown its page; a worker registered after it would have started by now.
    await page.waitForTimeout(1000);

    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    const fetched = requests.filter((request) => !["document", "stylesheet", "font"].includes(request.resourceType())).map((request) => new URL(request.url()).pathname);
    expect(fetched.map((path) => path.replace(/-[\w-]{8}\.js$/, ".js")).sort()).toEqual(["/api/v1/account", "/assets/index.js", "/favicon.svg"]);

    await signingInNextAs(page, newIdentity("google"));
    await page.getByRole("link", { name: "Continue with Google" }).click();
    await expect(accountButton(page)).toBeVisible();
    await savedCopyInstalled(page);
  });
});

test("every file the build wrote is saved by the worker, the start page's revision counts the server's headers, and the worker's own files are checked with the server on every load", async ({ page }) => {
  await openApp(page);
  await savedCopyInstalled(page);

  expect(await savedFiles(page)).toEqual(await builtFiles());
  // A release that changes only the server's headers must still replace the saved start page, which carries them.
  const startPage = await readFile(join(builtApp, "index.html"), "utf8");
  const revision = /\{url:"index\.html",revision:"(\w+)"\}/.exec(await readFile(join(builtApp, "sw.js"), "utf8"))?.[1];
  const contentHash = createHash("md5").update(startPage).digest("hex");
  expect(revision).toBe(createHash("md5").update(`${contentHash}${JSON.stringify(securityHeaders())}`).digest("hex"));
  const runtime = (await readdir(builtApp)).filter((name) => /^workbox-[\w-]+\.js$/.test(name));
  expect(runtime).toHaveLength(1);
  for (const path of ["/sw.js", `/${runtime[0]}`]) {
    const response = await page.request.get(path);
    expect(response.headers()["cache-control"]).toBe("no-cache");
  }
});

test("journey 5: with the network off, a paid account opens the app from a cold start, cross-origin isolated and under the policy; a project opens, a document is cleaned and saved, and one is added", async ({ page, context }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  await savedCopyInstalled(page);
  await context.setOffline(true);

  await coldStart(page);

  await expect(accountButton(page)).toBeVisible();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await refusedImage(page)).toBe("img-src");
  expect(await savedStartPage(page)).toMatchObject(Object.fromEntries(Object.entries(securityHeaders()).map(([name, value]) => [name.toLowerCase(), value])));
  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await markText(page, 1, janeRoe, "Person");
  const output = await applyAndDownload(page);
  await judge(oneWordPdf, output, [{ check: "absent", values: ["Jane Roe"] }]);
  await addDocuments(page, twoPagePdf);
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/, /^two-pages\.pdf/]);
});

test("/api/ and /models/ are never answered from the saved copy: online they reach the server, and offline a navigation to them fails rather than open the app", async ({ page, context }) => {
  await openApp(page);
  await savedCopyInstalled(page);
  await page.reload();
  await expect(accountButton(page)).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

  for (const path of ["/api/v1/account", "/models/no-such-piece"]) {
    const answer = page.waitForResponse(`**${path}`);
    await page.evaluate((path) => fetch(path), path);
    expect((await answer).fromServiceWorker()).toBe(false);
  }
  for (const path of ["/api", "/api/v1/auth/no-such-call", "/api/v1/billing/no-such-call"]) {
    const response = await page.goto(path);
    expect(response?.fromServiceWorker()).toBe(false);
    expect(response?.status()).toBe(404);
    await page.goBack();
  }

  await context.setOffline(true);
  // In a tab of its own, run by the same worker, so the browser's error page is not left in the test's page.
  const offline = await context.newPage();
  for (const path of ["/api/v1/auth/start", "/api/v1/auth/google", "/api/v1/billing/checkout", "/api/v1/billing/payment-method", "/api/v1/billing/invoice/inv_None0000000000", "/models/no-such-piece"]) {
    await expect(offline.goto(path)).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
  }
  await offline.close();
});

test.describe("with no service worker", () => {
  test.use({ serviceWorkers: "block" });

  test("the update page asks for a reload, which loads the app again from the server", async ({ page }) => {
    await page.route("**/api/v1/account", (route) => route.fulfill({ json: { update: true } }));
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Updating to the latest version" })).toBeVisible();
    await expect(page.getByText("Reload the page to get the new version.")).toBeVisible();
    await expect(page.getByText("Code: update")).toBeVisible();
    await page.unroute("**/api/v1/account");
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByLabel("Choose PDFs")).toBeEnabled();
  });
});

/** A server of the test's own on a copy of the build, which the test can make a new release of, or stop. */
interface Release {
  readonly url: string;
  /** Changes the start page and the worker's list to match, as a new release does. */
  readonly publish: () => Promise<void>;
  /** Stops the server, as when it is down. */
  readonly stop: () => Promise<void>;
}

const freePort = (): Promise<number> =>
  new Promise((found, failed) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address !== null ? found(address.port) : failed(new Error("no port"))));
    });
  });

async function startRelease(): Promise<Release> {
  const folder = await mkdtemp(join(tmpdir(), "release-"));
  await cp(builtApp, folder, { recursive: true });
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const server = spawn("node", ["server/.build/index.mjs"], {
    env: { ...process.env, ...accountSettings, HOST: "127.0.0.1", PORT: String(port), APP_DIR: folder, PUBLIC_URL: url },
    stdio: "ignore",
  });
  const exited = new Promise((ended) => server.once("exit", ended));
  const stop = async () => {
    if (server.exitCode === null && server.signalCode === null) server.kill();
    await exited;
    await rm(folder, { recursive: true, force: true });
  };
  // A loaded machine can take a while to start node and open the database.
  await expect
    .poll(() => fetch(`${url}/favicon.svg`).then((response) => response.status, () => 0), { timeout: 30_000 })
    .toBe(200)
    .catch(async (failed: unknown) => {
      await stop();
      throw failed;
    });
  return {
    url,
    async publish() {
      const page = (await readFile(join(folder, "index.html"), "utf8")).replace("</head>", '<meta name="release" content="next" /></head>');
      const worker = await readFile(join(folder, "sw.js"), "utf8");
      const revision = createHash("md5").update(page).digest("hex");
      await writeFile(join(folder, "index.html"), page);
      await writeFile(join(folder, "sw.js"), worker.replace(/(\{url:"index\.html",revision:")\w+"/, `$1${revision}"`));
    },
    stop,
  };
}

const releaseTest = test.extend<{ release: Release }>({
  release: async ({}, use) => {
    const release = await startRelease();
    await use(release);
    await release.stop();
  },
  baseURL: async ({ release }, use) => use(release.url),
});

/** Whether the page is the next release's: `publish` adds a tag to its start page. */
const isNextRelease = (page: Page) => page.evaluate(() => document.querySelector('meta[name="release"]') !== null).catch(() => false);
const newVersion = (page: Page) => page.getByRole("region", { name: "New version" });

releaseTest("a new release shows “A new version is ready” and reloads no tab by itself; its button asks before a restore's results are lost, loads it in its own tab only, and the project open there opens again", async ({ page, context, release }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  await savedCopyInstalled(page);
  await markPage(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByRole("button", { name: firstProject, exact: true })).toBeVisible();

  await release.publish();
  // The browser looks for a new release when a tab loads the app.
  await other.reload();

  await expect(newVersion(other)).toContainText("A new version is ready");
  await expect(newVersion(page)).toContainText("A new version is ready");
  await markPage(other);
  await newVersion(other).getByRole("button", { name: "Update" }).click();
  await expect.poll(() => isNextRelease(other)).toBe(true);
  await expect(other.getByRole("button", { name: firstProject, exact: true })).toBeVisible();
  // The next release is in control of the first tab too, which keeps running until it is asked.
  await page.waitForTimeout(1000);
  expect(await notReloaded(page)).toBe(true);
  expect(await isNextRelease(page)).toBe(false);
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);

  // A restore's results are held in memory only, so the button asks first, as a trip to payment does.
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await restorePasted(page, "PERSON_1");
  const question = page.getByRole("dialog", { name: "Leave without your restored results?" });
  await newVersion(page).getByRole("button", { name: "Update" }).click();
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(restoreResult(page)).toBeVisible();
  expect(await notReloaded(page)).toBe(true);
  await watchForProjectsPage(page);
  await newVersion(page).getByRole("button", { name: "Update" }).click();
  await question.getByRole("button", { name: "Leave" }).click();
  await expect.poll(() => isNextRelease(page)).toBe(true);
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  // The project stayed on screen until the page reloaded: no projects page between.
  expect(await projectsPageShown(page)).toBe(false);
  await expect(restoreResult(page)).toHaveCount(0);
  await other.close();
});

releaseTest("{ update: true } shows the update page and loads the next release once it is in control: one reload, and none after", async ({ page, release }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  await savedCopyInstalled(page);
  await release.publish();
  await page.route("**/api/v1/account", (route) => route.fulfill({ json: { update: true } }));
  let loads = 0;
  page.on("load", () => {
    loads += 1;
  });

  // The gate checks in again when the browser comes back online.
  await page.evaluate(() => dispatchEvent(new Event("online")));

  await expect.poll(() => isNextRelease(page)).toBe(true);
  await expect(page.getByRole("heading", { name: "Updating to the latest version" })).toBeVisible();
  await expect(page.getByText("The page reloads by itself once the new version is ready.")).toBeVisible();
  await page.waitForTimeout(2000);
  expect(loads).toBe(1);
});

releaseTest("journey 10: with our server down, a paid account and a free one that checked in each open the app and its project from a cold start; the free one's add is refused, with no word of payment", async ({ page, browser, release }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  await savedCopyInstalled(page);
  const freeContext = await browser.newContext({ baseURL: release.url, serviceWorkers: "allow", ...signedOut });
  const free = await freeContext.newPage();
  await signInAs(free, newIdentity("email"));
  await openApp(free, "/", { account: await accountIdOf(free) });
  await openPdf(free, oneWordPdf);
  await saved(free);
  await savedCopyInstalled(free);

  await release.stop();
  await coldStart(page);
  await coldStart(free);

  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await addDocuments(page, twoPagePdf);
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/, /^two-pages\.pdf/]);
  await free.getByRole("button", { name: firstProject, exact: true }).click();
  await expect(explorer(free).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  await addDocuments(free, twoPagePdf);
  const refused = await expectNotAdded(free, noAnswerReason, ["two-pages.pdf"]);
  await expect(refused.getByRole("link", { name: "Upgrade" })).toHaveCount(0);
  await freeContext.close();
});
