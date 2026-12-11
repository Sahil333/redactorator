import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { readConfig } from "./config";

// Any folder that exists will do for the app's folder.
const here = fileURLToPath(new URL(".", import.meta.url));
const complete = { HOST: "127.0.0.1", PORT: "4173", APP_DIR: here };

test("the settings are read from the environment", () => {
  expect(readConfig({ ...complete, REDACTORATOR_DATA: "/data" })).toEqual({ host: "127.0.0.1", port: 4173, appDir: here, dataFolder: "/data" });
});

test("the data folder defaults to ~/redactorator-data/phase-6", () => {
  expect(readConfig(complete).dataFolder).toBe(join(homedir(), "redactorator-data", "phase-6"));
});

test.each([
  [{ PORT: "4173", APP_DIR: here }, "Missing settings: HOST"],
  [{ HOST: "127.0.0.1", PORT: "", APP_DIR: here }, "Missing settings: PORT"],
  [{}, "Missing settings: HOST, PORT, APP_DIR"],
  [{ ...complete, PORT: "http" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "70000" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "0" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "0x10" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "1e3" }, "Not a port number: PORT"],
  [{ ...complete, PORT: " 80" }, "Not a port number: PORT"],
  [{ ...complete, APP_DIR: join(here, "no-such-folder") }, "Not a folder: APP_DIR"],
  [{ ...complete, APP_DIR: join(here, "config.ts") }, "Not a folder: APP_DIR"],
])("a missing or wrong required setting is named: %o", (env, message) => {
  expect(() => readConfig(env)).toThrow(message);
});
