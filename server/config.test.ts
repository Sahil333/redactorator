import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readConfig } from "./config";

const complete = { HOST: "127.0.0.1", PORT: "4173", APP_DIR: "dist" };

test("the settings are read from the environment", () => {
  expect(readConfig({ ...complete, REDACTORATOR_DATA: "/data" })).toEqual({ host: "127.0.0.1", port: 4173, appDir: "dist", dataFolder: "/data" });
});

test("the data folder defaults to ~/redactorator-data/phase-6", () => {
  expect(readConfig(complete).dataFolder).toBe(join(homedir(), "redactorator-data", "phase-6"));
});

test.each([
  [{ PORT: "4173", APP_DIR: "dist" }, "Missing settings: HOST"],
  [{ HOST: "127.0.0.1", PORT: "", APP_DIR: "dist" }, "Missing settings: PORT"],
  [{}, "Missing settings: HOST, PORT, APP_DIR"],
  [{ ...complete, PORT: "http" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "70000" }, "Not a port number: PORT"],
])("a missing or wrong required setting is named: %o", (env, message) => {
  expect(() => readConfig(env)).toThrow(message);
});
