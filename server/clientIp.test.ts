import { Hono } from "hono";
import { expect, test } from "vitest";
import { clientIp } from "./clientIp";
import { listen } from "./standins/listen";

/** A server that answers the address `clientIp` takes, with the trusted header `header`, if any. */
const answering = (header: string | undefined) => {
  const app = new Hono();
  app.get("/", (c) => c.text(clientIp(c, header) ?? "none"));
  return app;
};

test("with no header named, the address is the connection's own, whatever headers the browser sends", async () => {
  const server = await listen(answering(undefined), 0);
  try {
    const answer = await fetch(server.origin, { headers: { "X-Forwarded-For": "203.0.113.9", "auth0-forwarded-for": "203.0.113.9" } });
    expect(await answer.text()).toBe("127.0.0.1");
  } finally {
    await server.close();
  }
});

test("with a header named, the address is its last entry, and nothing for a value that is not an IP address or no header", async () => {
  const app = answering("x-forwarded-for");
  const ask = async (value?: string) => (await app.request("/", { headers: value === undefined ? {} : { "X-Forwarded-For": value } })).text();

  expect(await ask("198.51.100.7")).toBe("198.51.100.7");
  expect(await ask("203.0.113.9, 198.51.100.7")).toBe("198.51.100.7");
  expect(await ask("2001:db8::1")).toBe("2001:db8::1");
  expect(await ask("::ffff:198.51.100.7")).toBe("198.51.100.7");
  expect(await ask("not-an-address")).toBe("none");
  expect(await ask()).toBe("none");
});

test("a route test with no connection has no address", async () => {
  expect(await (await answering(undefined).request("/")).text()).toBe("none");
});
