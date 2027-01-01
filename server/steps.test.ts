import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { visitorSteps } from "./funnel";
import { publicUrl, startTestServer, type TestServer } from "./testing";

// 2026-12-30 12:00:00 UTC.
const noon = Date.UTC(2026, 11, 30, 12) / 1000;
const path = "/api/v1/steps";

describe.each([
  ["on", false],
  ["off", true],
])("with payment %s", (_name, paymentOff) => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer({ paymentOff });
    server.clock.now = noon;
  });
  afterEach(async () => server.close());

  const counted = () => server.db.prepare("select * from funnel_days").all();
  const send = async (body: string | undefined, origin?: string) =>
    server.app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...(origin !== undefined && { Origin: origin }) }, ...(body !== undefined && { body }) });

  test.each(visitorSteps)("%s adds one to its day's total for each call", async (step) => {
    const first = await server.post(path, { step });
    await server.post(path, { step });

    expect(first.status).toBe(204);
    expect(await first.text()).toBe("");
    expect(counted()).toEqual([{ day: "2026-12-30", step, count: 2 }]);
  });

  test.each([
    ["an unknown name", '{"step":"visitor-left"}'],
    ["a step the server counts itself", '{"step":"opened-app"}'],
    ["a second field", '{"step":"visitor-added","document":"a"}'],
    ["another field", '{"name":"visitor-added"}'],
    ["a name that is not text", '{"step":["visitor-added"]}'],
    ["a list", '["visitor-added"]'],
    ["text that is not JSON", "visitor-added"],
    ["no body", undefined],
  ])("%s is a 400 and adds nothing", async (_body, body) => {
    expect((await send(body, publicUrl)).status).toBe(400);
    expect(counted()).toEqual([]);
  });

  test.each([
    ["another origin", "https://other.example"],
    ["no origin", undefined],
  ])("%s is a 403 and adds nothing", async (_origin, origin) => {
    expect((await send('{"step":"visitor-added"}', origin)).status).toBe(403);
    expect(counted()).toEqual([]);
  });

  test("a body of 1,024 bytes is read, and one byte more is a 413 that adds nothing", async () => {
    const body = '{"step":"visitor-added"}';

    expect((await send(body.padEnd(1025), publicUrl)).status).toBe(413);
    expect(counted()).toEqual([]);
    expect((await send(body.padEnd(1024), publicUrl)).status).toBe(204);
  });

  test("a session cookie sent along changes nothing", async () => {
    const { cookie } = await server.signedIn("new@example.com");
    const kept = () => ["accounts", "account_events", "counted"].map((table) => server.db.prepare(`select * from ${table}`).all());
    const before = kept();

    const answer = await server.post(path, { step: "visitor-signed-in" }, cookie);

    expect(answer.status).toBe(204);
    expect(answer.headers.getSetCookie()).toEqual([]);
    expect(counted()).toEqual([{ day: "2026-12-30", step: "visitor-signed-in", count: 1 }]);
    expect(kept()).toEqual(before);
  });

  test("the log's line does not name the step", async () => {
    await server.post(path, { step: "visitor-added" });

    expect(server.logged).toEqual([expect.stringMatching(/^\S+ POST \/api\/v1\/steps 204$/)]);
  });

  test("a count that cannot be written is logged and still answered", async () => {
    server.db.exec("drop table funnel_days");

    expect((await server.post(path, { step: "visitor-added" })).status).toBe(204);
    expect(server.logged.some((line) => line.includes("funnel: not counted"))).toBe(true);
  });
});
