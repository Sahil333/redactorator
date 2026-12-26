// Page helpers for Auto mode's tests.
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { packNames, type PackId } from "../../engine/model/detection";
import { isRecord, isText, parseAll } from "../../engine/model/guards";
import { keyOf } from "../../engine/model/match";
import { modelSpec } from "../../engine/model/modelSpec";
import type { Settings } from "../../engine/model/project";
import { firstProject, fixturePath, openApp, projectFile, projectFolder, READER, valuesPanel } from "./app";
import { fakeModel, fakeModelFiles, type DetectionWorkerScope, type FakeModel, type FakeModelHit, type FakeModelPlan, type ModelFake } from "./fakes";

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

/** The top bar's button that opens the card of what Auto looks for, with what is chosen as its description. */
export const profileEntry = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Auto settings", exact: true });

/** The card that button opens. */
export const profileChooser = (page: Page): Locator => page.getByRole("dialog", { name: "What Auto looks for" });

/** Opens the card of what Auto looks for. */
export async function openProfileChooser(page: Page): Promise<Locator> {
  await profileEntry(page).click();
  const chooser = profileChooser(page);
  await expect(chooser).toBeVisible();
  return chooser;
}

/** Saves the patterns for the project: exactly the countries and industries `choices` names, none when it is empty; the model's switch and kinds as they are. */
export async function chooseProfile(page: Page, choices: readonly string[]): Promise<void> {
  const chooser = await openProfileChooser(page);
  for (const box of await chooser.getByRole("region", { name: "Patterns" }).getByRole("checkbox").all()) await box.uncheck();
  for (const name of choices) await chooser.getByRole("checkbox", { name, exact: true }).check();
  await chooser.getByRole("button", { name: "Save for this project" }).click();
  await expect(chooser).toHaveCount(0);
}

/** Run Auto, in the band at Auto and in the top bar after it, where it says "Run Auto again" once Auto has run. */
export const runButton = (page: Page): Locator => page.getByRole("button", { name: /^Run Auto( again)?$/ });

/** Waits for the model's download to end with the model stored, which the notification area says. */
export async function modelDownloaded(page: Page): Promise<void> {
  await expect(page.getByRole("list", { name: "Notifications" }).getByText("The model is ready.", { exact: true })).toBeVisible();
}

export const stopButton = (page: Page): Locator => page.getByRole("button", { name: "Stop", exact: true });

/** The rows of the list that an open findings review has a place of: none once its findings have settled. */
export const findingRows = (page: Page): Locator => valuesPanel(page).locator("li[data-found]");

/** Selects the row of the found value `text`, as only the selected row says why it was found, and expects it to say `reason`. */
export async function saysReason(page: Page, text: string, reason: string | RegExp): Promise<void> {
  const row = findingRows(page).filter({ hasText: text });
  await row.getByRole("link").click();
  await expect(row).toContainText(reason);
}

/** How a test points at or clicks a found value or its cross on the page, which only draw: the page's surface under them takes the pointer, so nothing waits for them to. */
export const throughSurface = { force: true } as const;

/** What such a row gives tests: its value's text, its identifier's id and its number of places. */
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

// The phase band's own announcements, as its step changes, are left out here: tests/e2e/phase-band.spec.ts hears them.
const liveRegions = ".sr-only[aria-live=polite]:not([data-phase-said])";

/** What the visually hidden live region tells a screen reader of the project's run, while it says `text`. */
export const announced = (page: Page, text: string): Locator => page.locator(liveRegions, { hasText: text });

/**
 * Records every text the visually hidden live regions say from now on, each change once, even one
 * said only for a moment; the returned function reads them.
 */
export async function recordAnnouncements(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate((selector) => {
    const said: string[] = [];
    Reflect.set(globalThis, "announcements", said);
    const shown = new Map<Element, string>();
    new MutationObserver(() => {
      for (const region of document.querySelectorAll(selector)) {
        const text = region.textContent;
        if (text === shown.get(region)) continue;
        shown.set(region, text);
        if (text !== "") said.push(text);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, liveRegions);
  return async () => {
    const said: unknown = await page.evaluate(() => Reflect.get(globalThis, "announcements"));
    return Array.isArray(said) ? said.filter((text) => typeof text === "string") : [];
  };
}

/** The line along Stop's bottom edge, which grows with the pages the stage running has read; as a selector of the page. */
const progressLine = '[data-tour="auto"] > span[aria-hidden="true"][style]:last-child';

/** How far the Stop button's line has grown, as a share of the button's width. */
export const runProgress = (page: Page): Promise<number> => page.locator(progressLine).evaluate((line) => Number.parseFloat(line.style.width) / 100);

/** Records how far the Stop button's line has grown, as a share of its width, at each change from now on; the returned function reads them. */
export async function recordProgress(page: Page): Promise<() => Promise<number[]>> {
  await page.evaluate((selector) => {
    const grown: number[] = [];
    Reflect.set(globalThis, "progressShares", grown);
    new MutationObserver(() => {
      const line = document.querySelector<HTMLElement>(selector);
      const share = line === null ? undefined : Number.parseFloat(line.style.width) / 100;
      if (share !== undefined && share !== grown.at(-1)) grown.push(share);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  }, progressLine);
  return async () => {
    const grown: unknown = await page.evaluate(() => Reflect.get(globalThis, "progressShares"));
    return Array.isArray(grown) ? grown.filter((share) => typeof share === "number") : [];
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

/** Serves a fake model whose pieces count as stored, then opens the app with Auto running both stages, and OCR `ocr`. */
export async function openWithStoredModel(page: Page, ocr: Settings["ocr"] = "off"): Promise<void> {
  await storedModel(page, await fakeModelFiles(page, [[8]]));
  await openApp(page, "/", { auto: "model", ocr });
}

/** As `openWithStoredModel`, with the fake model worker that answers as `plan` says. */
export async function openWithModel(page: Page, plan: Omit<FakeModelPlan, "specId"> = {}, ocr: Settings["ocr"] = "off"): Promise<ModelFake> {
  const model = await fakeModel(page, { ...plan, specId: modelSpec.id });
  await openWithStoredModel(page, ocr);
  return model;
}

/**
 * Waits until a model stage run in the real model worker has ended, and with it the worker and its
 * runtime's threads: that worker cannot load a model yet, so the stage ends as `model-missing`.
 * A test that runs it waits for this before it ends, since a worker's threads still running then
 * break the counting of coverage.
 */
export async function realModelStageEnded(page: Page): Promise<void> {
  await expect(section(page, "Model")).toContainText("The stored model was incomplete or damaged");
  await expect.poll(() => page.workers().filter((worker) => /modelWorker|ort-wasm/.test(worker.url())).length).toBe(0);
}

/** The list's section of `stage`, there once it has a row or the stage ran. */
export const section = (page: Page, stage: "Pattern" | "Model" | "Manual"): Locator => valuesPanel(page).getByRole("group", { name: new RegExp(`^${stage} `) });

/** The heading of `stage`'s section, which says how many values it has and where the stage is: "Model 5 · reading page 5 of 12". */
export const sectionHeader = (page: Page, stage: "Pattern" | "Model" | "Manual"): Locator => section(page, stage).getByRole("heading", { level: 3 });

/** What a section's heading says after its name: how many values it has, and where its stage is while it runs. */
export const stageText = (page: Page, stage: "Pattern" | "Model" | "Manual"): Locator => sectionHeader(page, stage).locator("> span");

/** The headings of the list's sections. */
export const sectionHeaders = (page: Page): Locator => valuesPanel(page).locator('[data-list-heading="section"]');

/** The rows of `stage`'s section. */
export const sectionRows = (page: Page, stage: "Pattern" | "Model" | "Manual"): Locator => section(page, stage).locator("li[data-row]");

/** A fake model's hit on "Statement", a word of auto-card.pdf and of each page of auto-pages.pdf. */
export const statement: FakeModelHit = { text: "Statement", identifier: "company", label: "company", strong: true };

/** A document's findings file in the first project's reader folder. */
export const findingsFile = async (page: Page, document: string, file: string) => `${await projectFolder(page, firstProject)}/.localguard/${READER}/findings-4/${document}.${file}.json`;

export const field = (json: unknown, name: string): unknown => (typeof json === "object" && json !== null ? Reflect.get(json, name) : undefined);

/** The number of marks stored for the first project's first document. */
export async function marksStored(page: Page): Promise<number> {
  const documents = field(await projectFile(page, firstProject), "documents");
  const marks = Array.isArray(documents) ? field(documents[0], "marks") : undefined;
  return Array.isArray(marks) ? marks.length : -1;
}

/** What the notification area says of a run that found only values already listed. */
export const nothingNewText = "Auto found nothing new.";

/**
 * Presses Run Auto and waits until that run is over: a run can be so short that Stop is never seen, so
 * the live region that says it started, and then says something else, tells.
 */
export async function runAuto(page: Page): Promise<void> {
  await page.evaluate((selector) => {
    const isGoing = () => [...document.querySelectorAll(selector)].some((region) => region.textContent === "Auto is running on this document.");
    let started = false;
    Reflect.set(globalThis, "runOver", false);
    const watch = new MutationObserver(() => {
      if (isGoing()) started = true;
      else if (started) {
        Reflect.set(globalThis, "runOver", true);
        watch.disconnect();
      }
    });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
  }, liveRegions);
  await runButton(page).click();
  await page.waitForFunction(() => Reflect.get(globalThis, "runOver") === true);
}

/**
 * Settles the open findings as a user does without approving: presses Run Auto again, which turns what
 * the last run found into marks and places left visible before it starts (docs/designs/phased-workbench.md,
 * section 6), and waits until that run is over. A run that finds the same values offers none.
 */
export async function settle(page: Page): Promise<void> {
  await runAuto(page);
  await expect(findingRows(page)).toHaveCount(0);
}

type Evidence = { readonly kind: "checksum" | "format"; readonly level: "checked" | "format" } | { readonly kind: "label"; readonly level: "labelled"; readonly label: string };
/** A value to find at each place it is written, as `identifier`. */
export type Prepared = readonly [value: string, identifier: string, evidence: Evidence];

export const checked: Evidence = { kind: "checksum", level: "checked" };
export const labelled: Evidence = { kind: "label", level: "labelled", label: "Acct" };

/** A detection worker that answers each page with a hit at every place each prepared value is written. */
export function preparedHits(scope: DetectionWorkerScope, acted: () => void, prepared: readonly Prepared[]) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    acted();
    const text = data.chars.join("");
    const hits = prepared.flatMap(([value, identifier, evidence]) => {
      const found = [];
      for (let start = text.indexOf(value); start !== -1; start = text.indexOf(value, start + 1)) {
        found.push({ page: data.page, start, end: start + value.length, text: value, identifier, evidence: [evidence], rule: "prepared", recognizer: "prepared" });
      }
      return found;
    });
    scope.postMessage({ type: "hits", run: data.run, page: data.page, hits, errors: 0 });
  });
}
