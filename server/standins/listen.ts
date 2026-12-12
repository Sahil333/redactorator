import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import type { Hono } from "hono";

/** Serves `app` on 127.0.0.1 at `port` (0 for a free one): its address, ending in "/", and how to stop it. */
export async function listen(app: Hono, port: number): Promise<{ readonly origin: string; readonly close: () => Promise<void> }> {
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port });
  await new Promise((listening) => server.once("listening", listening));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the stand-in has no port");
  return { origin: `http://127.0.0.1:${(address satisfies AddressInfo).port}/`, close: () => new Promise((closed) => server.close(() => closed())) };
}
