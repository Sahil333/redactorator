import type { AddressInfo } from "node:net";
import { serve, type ServerType } from "@hono/node-server";
import type { Hono } from "hono";
import { createApp, type Services } from "./app";
import type { Config } from "./config";
import { heartbeat, heartbeatListener } from "./heartbeat";

/** The server listening: the ports it got, and a way to stop both listeners. */
export interface Listening {
  readonly port: number;
  readonly heartbeatPort: number | undefined;
  readonly close: () => Promise<void>;
}

/**
 * Serves the app on the settings' host and port and, when `heartbeatPort` is set, Litestream's
 * heartbeat on 127.0.0.1 alone, whatever the host: the tunnel is pointed at the app's port only,
 * so nothing from outside the machine reaches the heartbeat's.
 */
export async function listen(config: Config, services: Omit<Services, "heartbeat">): Promise<Listening> {
  const beating = config.heartbeatPort === undefined ? undefined : { port: config.heartbeatPort, beats: heartbeat(services.now) };
  const app = await started(createApp(config, { ...services, heartbeat: beating?.beats }), config.host, config.port);
  const beat = beating === undefined ? undefined : await started(heartbeatListener(beating.beats), "127.0.0.1", beating.port).catch((error: unknown) => {
    app.close();
    throw error;
  });
  const listeners = [app, beat].filter((server) => server !== undefined);
  return {
    port: portOf(app),
    heartbeatPort: beat === undefined ? undefined : portOf(beat),
    close: async () => {
      await Promise.all(listeners.map((server) => new Promise((closed) => server.close(closed))));
    },
  };
}

async function started(app: Hono, hostname: string, port: number): Promise<ServerType> {
  const server = serve({ fetch: app.fetch, hostname, port });
  await new Promise<void>((listening, failed) => {
    server.once("error", failed);
    server.once("listening", () => {
      // A later error is the process's to crash on, as it was before this listener existed.
      server.off("error", failed);
      listening();
    });
  });
  return server;
}

function portOf(server: ServerType): number {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the server has no port");
  return (address satisfies AddressInfo).port;
}
