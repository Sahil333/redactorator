import { afterEach, beforeEach, expect, test } from "vitest";
import { funnelOf, type Window } from "./funnel";
import { reportFunnel } from "./panel";
import { publicUrl, startTestServer, type TestServer } from "./testing";

const day = 24 * 60 * 60;
// 2026-12-30 12:00:00 UTC.
const noon = Date.UTC(2026, 11, 30, 12) / 1000;
const website = { accountId: "a".repeat(32), siteTag: "b".repeat(32), token: "analytics-token" };
let server: TestServer;

beforeEach(async () => {
  server = await startTestServer({ paymentOff: true });
  server.clock.now = noon;
});
afterEach(async () => server.close());

const noVisitors = { "visitor-opened": 0, "visitor-added": 0, "visitor-downloaded": 0, "visitor-limit": 0, "visitor-signed-in": 0 };
const totals = (window: Window = 7) => Object.fromEntries(funnelOf(server.db, window, server.clock.now).map(({ step, total }) => [step, total]));

test("a sign-up is counted at each step, and as come back only from a day later", async () => {
  await server.post("/api/v1/auth/code", { email: "new@example.com" });
  await server.app.request("/api/v1/auth/google");
  const { checkIn } = await server.signedIn("new@example.com");
  await checkIn();
  await checkIn();
  expect(totals()).toEqual({ "opened-app": 0, ...noVisitors, "started-sign-in": 2, "signed-up": 1, "used-app": 1, "came-back": 0 });

  server.clock.now += day;
  await checkIn();
  expect(totals()).toMatchObject({ "signed-up": 1, "used-app": 1, "came-back": 1 });

  server.clock.now += 7 * day;
  expect(totals()).toEqual({ "opened-app": 0, ...noVisitors, "started-sign-in": 0, "signed-up": 0, "used-app": 0, "came-back": 0 });
  expect(totals(30)).toMatchObject({ "started-sign-in": 2, "signed-up": 1 });
});

test("a visitor's steps come after the app's opening, in order, and leave a window as its days pass", async () => {
  for (const step of ["visitor-opened", "visitor-opened", "visitor-added", "visitor-downloaded", "visitor-limit", "visitor-signed-in"]) await server.post("/api/v1/steps", { step });

  expect(funnelOf(server.db, 7, noon)).toEqual([
    { step: "opened-app", total: 0 },
    { step: "visitor-opened", total: 2 },
    { step: "visitor-added", total: 1 },
    { step: "visitor-downloaded", total: 1 },
    { step: "visitor-limit", total: 1 },
    { step: "visitor-signed-in", total: 1 },
    { step: "started-sign-in", total: 0 },
    { step: "signed-up", total: 0 },
    { step: "used-app", total: 0 },
    { step: "came-back", total: 0 },
  ]);

  server.clock.now += 7 * day;
  expect(totals()).toMatchObject(noVisitors);
  expect(totals(30)).toMatchObject({ "visitor-opened": 2, "visitor-signed-in": 1 });
});

test("a refused sign-in call is not a started sign-in", async () => {
  await server.post("/api/v1/auth/code", { email: "not an address" });
  await server.app.request("/api/v1/auth/code", { method: "POST", headers: { Origin: "https://other.example" }, body: "{}" });

  expect(totals()["started-sign-in"]).toBe(0);
});

test("a Google sign-in the provider cannot start is not a started sign-in", async () => {
  const unreachable = await startTestServer({ paymentOff: true, issuer: "http://127.0.0.1:9/" });
  const answer = await unreachable.app.request("/api/v1/auth/google");

  expect(answer.status).toBe(302);
  expect(unreachable.db.prepare("select * from funnel_days").all()).toEqual([]);
  await unreachable.close();
});

test("a day's row holds the day, the step and a number, and nothing about who", async () => {
  await server.post("/api/v1/auth/code", { email: "new@example.com" });

  expect(server.db.prepare("select * from funnel_days").all()).toEqual([{ day: "2026-12-30", step: "started-sign-in", count: 1 }]);
});

test("a count that fails is logged and the request is still answered", async () => {
  server.db.exec("drop table funnel_days");

  expect((await server.post("/api/v1/auth/code", { email: "new@example.com" })).status).toBe(204);
  expect(server.logged.some((line) => line.includes("funnel: not counted"))).toBe(true);
});

/** Google's and Cloudflare's addresses, as far as the report uses them; `sent` is every call that leaves. */
function outside(cloudflare: () => Response) {
  const sent: { readonly url: string; readonly body: string }[] = [];
  const ask: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    sent.push({ url, body: typeof init?.body === "string" ? init.body : "" });
    if (url.endsWith("/project-id")) return new Response("a-project");
    if (url.endsWith("/token")) return Response.json({ access_token: "google-token" });
    return url.startsWith("https://api.cloudflare.com/") ? cloudflare() : Response.json({});
  };
  /** The totals written to Monitoring, as "step window": value. */
  const written = () => {
    const { timeSeries }: { timeSeries: { metric: { labels: { step: string; window: string } }; points: { value: { int64Value: string } }[] }[] } = JSON.parse(sent.at(-1)?.body ?? "");
    return Object.fromEntries(timeSeries.map(({ metric, points }) => [`${metric.labels.step} ${metric.labels.window}`, points[0]?.value.int64Value]));
  };
  return { ask, sent, written };
}

const visits = (count: number) => Response.json({ data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: [{ sum: { visits: count } }] }] } }, errors: null });

test("the report writes the website's visits beside the server's steps, and sends nothing about a person", async () => {
  const { id } = await server.signedIn("new@example.com");
  const { ask, sent, written } = outside(() => visits(400));

  await reportFunnel(server.db, { website }, noon, () => {}, ask);

  expect(sent.at(-1)?.url).toBe("https://monitoring.googleapis.com/v3/projects/a-project/timeSeries");
  expect(written()).toMatchObject({ "visited-site 7d": "400", "visited-site 30d": "400", "signed-up 7d": "1" });
  expect(sent.filter(({ url }) => url.startsWith("https://api.cloudflare.com/")).map(({ body }) => /date_geq: \\"([^\\]+)/.exec(body)?.[1])).toEqual(["2026-12-24", "2026-12-01"]);
  for (const { body } of sent) for (const personal of ["new@example.com", id, publicUrl]) expect(body).not.toContain(personal);
});

test.each([
  ["does not answer", () => new Response("", { status: 503 })],
  ["refuses the query", () => Response.json({ data: null, errors: [{ message: "unknown field" }] })],
  ["answers something else", () => Response.json({ data: {} })],
])("when Cloudflare %s the other steps are written and the visits are left out, not zero", async (_name, cloudflare) => {
  await server.signedIn("new@example.com");
  const { ask, written } = outside(cloudflare);
  const logged: string[] = [];

  await reportFunnel(server.db, { website }, noon, (line) => logged.push(line), ask);

  expect(written()).toMatchObject({ "signed-up 7d": "1" });
  expect(written()).not.toHaveProperty("visited-site 7d");
  expect(logged.join()).toContain("no website visits");
  expect(logged.join()).not.toContain(website.token);
});
