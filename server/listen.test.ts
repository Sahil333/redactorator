import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import type { Config } from "./config";
import { openDatabase } from "./db";
import { listen, type Listening } from "./listen";
import { recordKeyPair } from "./testing";

// Litestream's heartbeat (docs/designs/hosting.md, section 9), over real sockets as Litestream and
// the uptime check reach the server.

const config: Config = {
  host: "127.0.0.1",
  port: 0,
  heartbeatPort: 0,
  appDir: fileURLToPath(new URL(".", import.meta.url)),
  dataFolder: "/nowhere",
  databasePath: ":memory:",
  publicUrl: "http://app.test",
  provider: { issuer: "http://127.0.0.1:9/", clientId: "client", clientSecret: "secret", allowHttp: true },
  clientIpHeader: undefined,
  sessionSecret: "s".repeat(32),
  record: recordKeyPair(),
  razorpay: undefined,
  panel: undefined,
};

const running: Listening[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.close()));
});

async function start(settings: Config) {
  const clock = { now: 1_000_000 };
  const logged: string[] = [];
  const server = await listen(settings, { db: openDatabase(":memory:"), log: (line) => logged.push(line), now: () => clock.now });
  running.push(server);
  const backups = async () => {
    const answer = await fetch(`http://127.0.0.1:${server.port}/api/v1/backups`);
    return { status: answer.status, body: await answer.json(), cacheControl: answer.headers.get("Cache-Control") };
  };
  const beat = async (init?: RequestInit, path = "/heartbeat") => (await fetch(`http://127.0.0.1:${server.heartbeatPort}${path}`, init)).status;
  return { server, clock, logged, backups, beat };
}

const copying = { status: 200, body: { backups: "copying" }, cacheControl: "no-store" };
const stopped = { status: 503, body: { backups: "stopped" }, cacheControl: "no-store" };

test("the backups answer is 200 from the server's start, 503 after ten minutes with no heartbeat, and 200 again after one", async () => {
  const { clock, backups, beat } = await start(config);
  expect(await backups()).toEqual(copying);
  clock.now += 600;
  expect(await backups()).toEqual(copying);
  clock.now += 1;
  expect(await backups()).toEqual(stopped);
  expect(await beat()).toBe(204);
  expect(await backups()).toEqual(copying);
  clock.now += 601;
  expect(await backups()).toEqual(stopped);
});

test("only GET /heartbeat on the heartbeat's own port counts, and it is not logged", async () => {
  const { server, clock, logged, backups, beat } = await start(config);
  clock.now += 601;
  expect((await fetch(`http://127.0.0.1:${server.port}/heartbeat`)).status).toBe(404);
  expect(await beat({ method: "POST" })).toBe(404);
  expect(await beat({ method: "HEAD" })).toBe(404);
  expect(await beat(undefined, "/")).toBe(404);
  expect(await backups()).toEqual(stopped);
  expect(logged.map((line) => line.split(" ").slice(1).join(" "))).toEqual(["GET /heartbeat 404", "GET /api/v1/backups 503"]);
});

// A machine with no address but its loopback cannot show this; every developer's machine and the host have one.
const outside = Object.values(networkInterfaces())
  .flat()
  .find((address) => address !== undefined && address.family === "IPv4" && !address.internal)?.address;

test.skipIf(outside === undefined)("with the app on every address, the heartbeat is still on 127.0.0.1 alone", async () => {
  const { server } = await start({ ...config, host: "0.0.0.0" });
  expect((await fetch(`http://${outside}:${server.port}/api/v1/backups`)).status).toBe(200);
  await expect(fetch(`http://${outside}:${server.heartbeatPort}/heartbeat`)).rejects.toThrow();
});

test("a heartbeat port already taken stops the server, and the app's port is let go", async () => {
  const { server: first } = await start({ ...config, heartbeatPort: undefined });
  const holder = await start(config);
  const port = first.port;
  await first.close();
  running.splice(running.indexOf(first), 1);
  const taken = { ...config, port, heartbeatPort: holder.server.heartbeatPort };
  await expect(listen(taken, { db: openDatabase(":memory:"), log: () => {}, now: () => 0 })).rejects.toThrow("EADDRINUSE");
  const again = await start({ ...config, port, heartbeatPort: undefined });
  expect(again.server.port).toBe(port);
});

test("without HEARTBEAT_PORT there is no heartbeat listener and no backups answer", async () => {
  const { server } = await start({ ...config, heartbeatPort: undefined });
  expect(server.heartbeatPort).toBeUndefined();
  const answer = await fetch(`http://127.0.0.1:${server.port}/api/v1/backups`);
  expect({ status: answer.status, body: await answer.json() }).toEqual({ status: 404, body: { error: "not-found" } });
});
