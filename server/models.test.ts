import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { dataFolder, publishedFile } from "./models";

let data: string;

beforeAll(async () => {
  data = await mkdtemp(join(tmpdir(), "server-models-"));
  await mkdir(join(data, "models", "published", "abc"), { recursive: true });
  await mkdir(join(data, "models", "published-other"), { recursive: true });
  await writeFile(join(data, "models", "published", "abc", "0"), "piece");
  await writeFile(join(data, "models", "published-other", "0"), "beside the folder");
  await writeFile(join(data, "models", "outside"), "above the folder");
});

afterAll(() => rm(data, { recursive: true }));

test("a published piece is found by its address", () => {
  expect(publishedFile(data, "/abc/0")).toEqual({ path: join(data, "models", "published", "abc", "0"), size: 5 });
  expect(publishedFile(data, "/abc/0?query")).toEqual({ path: join(data, "models", "published", "abc", "0"), size: 5 });
});

test.each(["/../outside", "/abc/../../outside", "/%2e%2e/outside", "/..%2f/outside", "/../published-other/0", "//../outside"])(
  "%s cannot leave the published folder",
  (address) => {
    expect(publishedFile(data, address)).toBeUndefined();
  },
);

test.each(["/", "/abc", "/abc/1"])("%s, which is no file, finds nothing", (address) => {
  expect(publishedFile(data, address)).toBeUndefined();
});

test("the data folder is the setting, or ~/redactorator-data/phase-6 without one", () => {
  expect(dataFolder("/somewhere")).toBe("/somewhere");
  expect(dataFolder(undefined)).toBe(join(homedir(), "redactorator-data", "phase-6"));
});
