// Page helpers for Auto mode's tests.
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { packNames, type PackId } from "../../engine/model/detection";
import { isRecord, isText, parseAll } from "../../engine/model/guards";
import { keyOf } from "../../engine/model/match";
import { fixturePath } from "./app";
import type { FakeModel } from "./fakes";

/** The choice in the chooser that adds `pack`; none for the pack every run uses. */
export const choiceOf = (pack: PackId): string[] => (pack === "universal" ? [] : [packNames[pack]]);

/** The keys of the values a generated file plants, from its truth file `fixtures/packs/{name}.truth.json`. */
export function plantedKeys(name: string): Set<string> {
  const path = `fixtures/packs/${name}.truth.json`;
  const truth: unknown = JSON.parse(readFileSync(fixturePath(path), "utf8"));
  const values = isRecord(truth) ? parseAll(truth.values, (value) => (isRecord(value) && isText(value.text) ? value.text : undefined)) : undefined;
  if (values === undefined) throw new Error(`${path} is not a truth file`);
  return new Set(values.map(keyOf));
}

/** The chip beside the Auto button that names the project's patterns and opens their popover. */
export const profileEntry = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: /^Patterns: / });

/** The patterns popover the chip opens. */
export const profileChooser = (page: Page): Locator => page.getByRole("dialog", { name: "Patterns" });

/** Opens the patterns popover from the chip. */
export async function openProfileChooser(page: Page): Promise<Locator> {
  await profileEntry(page).click();
  const chooser = profileChooser(page);
  await expect(chooser).toBeVisible();
  return chooser;
}

/** Chooses the project's profile: exactly the countries and industries `choices` names, none when it is empty. */
export async function chooseProfile(page: Page, choices: readonly string[]): Promise<void> {
  const chooser = await openProfileChooser(page);
  for (const box of await chooser.getByRole("checkbox").all()) await box.uncheck();
  for (const name of choices) await chooser.getByRole("checkbox", { name, exact: true }).check();
  await chooser.getByRole("button", { name: "Save" }).click();
  await expect(chooser).toHaveCount(0);
}

/** The Auto button, which reads "Stop" during a run. */
export const runButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Auto", exact: true });

export const stopButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Stop", exact: true });

/** The findings panel, in the marks panel's place while a findings review is open. */
export const findingsPanel = (page: Page): Locator => page.getByRole("complementary", { name: "Findings" });

/** The rows of the findings panel, one per finding. */
export const findingRows = (page: Page): Locator => findingsPanel(page).getByRole("listitem");

/** What a row of the findings panel gives tests: its value's text, its identifier's id and its number of places. */
export async function findingOf(row: Locator): Promise<{ readonly text: string | null; readonly identifier: string | null; readonly places: number }> {
  return { text: await row.getAttribute("data-text"), identifier: await row.getAttribute("data-identifier"), places: Number(await row.getAttribute("data-places")) };
}

/**
 * Records every text the notification area shows from now on, even one that shows only for a
 * moment; the returned function reads them.
 */
export async function recordNotifications(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(globalThis, "notificationTexts", seen);
    new MutationObserver(() => seen.push(document.querySelector('[aria-label="Notifications"]')?.textContent ?? "")).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  return async () => {
    const seen: unknown = await page.evaluate(() => Reflect.get(globalThis, "notificationTexts"));
    return Array.isArray(seen) ? seen.filter((text) => typeof text === "string") : [];
  };
}

/**
 * Writes `model`'s pieces, each of its files' markers and the agreement to its download into the
 * browser's private storage before the app starts, from a static file of the app's own address, so
 * the model counts as stored (docs/designs/model-stage.md, Detailed Implementation Plan, P2).
 */
export async function storedModel(page: Page, model: FakeModel): Promise<void> {
  const files = [
    ...[...model.bytes].map(([path, bytes]) => ({ path, bytes: [...bytes] })),
    ...model.files.files.map(({ marker }) => ({ path: marker, bytes: [] })),
    { path: model.files.agreed, bytes: [] },
  ];
  await page.goto("/favicon.svg");
  await page.evaluate(async (files) => {
    for (const { path, bytes } of files) {
      const names = path.split("/");
      const name = names.pop() ?? "";
      let folder = await navigator.storage.getDirectory();
      for (const each of names) folder = await folder.getDirectoryHandle(each, { create: true });
      const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await writable.write(Uint8Array.from(bytes));
      await writable.close();
    }
  }, files);
}
