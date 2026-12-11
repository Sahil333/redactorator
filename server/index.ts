import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { readConfig } from "./config";

const config = readConfig(process.env);
const app = createApp(config, console.log);
serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ address, port }) => console.log(`Serving ${config.appDir} on ${address}:${port}`));
