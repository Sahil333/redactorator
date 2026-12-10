// Page helpers for Auto mode's tests.
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { packNames, type PackId } from "../../engine/model/detection";
import { isRecord, isText, parseAll } from "../../engine/model/guards";
import { keyOf } from "../../engine/model/match";
import { modelSpec } from "../../engine/model/modelSpec";
import { firstProject, fixturePath, openApp, projectFile, projectFolder } from "./app";
import { fakeModel, fakeModelFiles, type FakeModel, type FakeModelHit, type FakeModelPlan, type ModelFake } from "./fakes";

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

/** Serves a fake model whose pieces count as stored, then opens the app with Auto running both stages. */
export async function openWithStoredModel(page: Page): Promise<void> {
  await storedModel(page, await fakeModelFiles(page, [[8]]));
  await openApp(page, "/", { auto: "model" });
}

/** As `openWithStoredModel`, with the fake model worker that answers as `plan` says. */
export async function openWithModel(page: Page, plan: Omit<FakeModelPlan, "specId"> = {}): Promise<ModelFake> {
  const model = await fakeModel(page, { ...plan, specId: modelSpec.id });
  await openWithStoredModel(page);
  return model;
}

/**
 * Waits until a model stage run in the real model worker has ended, and with it the worker and its
 * runtime's threads: that worker cannot load a model yet, so the stage ends as `model-missing`.
 * A test that runs it waits for this before it ends, since a worker's threads still running then
 * break the counting of coverage.
 */
export async function realModelStageEnded(page: Page): Promise<void> {
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName(/^Model findings: The stored model was incomplete or damaged/);
  await expect.poll(() => page.workers().filter((worker) => /modelWorker|ort-wasm/.test(worker.url())).length).toBe(0);
}

/** The findings panel's dots, one per stage. */
export const stageDots = (page: Page): Locator => findingsPanel(page).getByRole("group", { name: "Stages" }).getByRole("button");

/** The dot of `stage`, by the start of its name. */
export const stageDot = (page: Page, stage: "Pattern findings" | "Model findings"): Locator => stageDots(page).and(page.getByRole("button", { name: new RegExp(`^${stage}: `) }));

/** A fake model's hit on "Statement", a word of auto-card.pdf and of each page of auto-pages.pdf. */
export const statement: FakeModelHit = { text: "Statement", identifier: "company", label: "company", strong: true };

/** A document's findings file in the first project's reader folder. */
export const findingsFile = async (page: Page, document: string, file: string) => `${await projectFolder(page, firstProject)}/.redactorator/pdf-3/findings/${document}.${file}.json`;

export const field = (json: unknown, name: string): unknown => (typeof json === "object" && json !== null ? Reflect.get(json, name) : undefined);

/** The number of marks stored for the first project's first document. */
export async function marksStored(page: Page): Promise<number> {
  const documents = field(await projectFile(page, firstProject), "documents");
  const marks = Array.isArray(documents) ? field(documents[0], "marks") : undefined;
  return Array.isArray(marks) ? marks.length : -1;
}

/** Accepts the review in front, after its dialog. */
export async function accept(page: Page, findings: number): Promise<void> {
  await findingsPanel(page).getByRole("button", { name: "Accept", exact: true }).click();
  await page.getByRole("dialog", { name: `Accept ${findings} finding${findings === 1 ? "" : "s"}?` }).getByRole("button", { name: "Accept" }).click();
}
