// The PDF engine after its garbage is collected: MuPDF frees an object then, long after the request
// that made it, and one freed twice stops the engine or spoils the document it has open.
import { expect, type Page } from "@playwright/test";
import { addDocuments, downloadIn, firstProject, fixturePath, inExplorer, markText, notifications, oneWordPdf, openApp, openPdf, saved, setMode, showCleaned, showOriginal, workingCopy } from "./app";
import { test } from "./coverage";
import { judge } from "./oracle";

test.use({ launchOptions: { args: ["--js-flags=--expose-gc"] } });

/** Collects the PDF engine's garbage, more than once, as what one collection frees can hold more. */
async function collectGarbage(page: Page): Promise<void> {
  const engine = page.workers().find((worker) => new URL(worker.url()).pathname.startsWith("/assets/worker-"));
  if (engine === undefined) throw new Error("The PDF engine is not running");
  await engine.evaluate(async () => {
    const collect: unknown = Reflect.get(globalThis, "gc");
    if (typeof collect !== "function") throw new Error("Chrome was not started with --expose-gc");
    for (let round = 0; round < 4; round++) {
      collect();
      // What was collected is freed in a later task.
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  });
}

test("the engine keeps running after it judges letters over a picture on pages with many paths, and the working copy keeps every letter", async ({ page }) => {
  const fixture = fixturePath("fixtures/ocr-many-paths.pdf");
  await openApp(page);
  await openPdf(page, fixture);
  await saved(page);
  await expect(page.getByRole("status")).toHaveText("Page 1 of 8");

  await collectGarbage(page);

  await addDocuments(page, oneWordPdf);
  await expect(inExplorer(page, "one-word.pdf")).toBeVisible();
  await expect(notifications(page).getByRole("alert")).toHaveCount(0);
  await judge(fixture, await workingCopy(page, firstProject, "ocr-many-paths.pdf"), [{ check: "positions", words: [] }]);
});

/** How many pixels across page 1 is drawn. */
const drawnWidth = (page: Page) => page.locator("#page-1 canvas").evaluate((canvas) => (canvas instanceof HTMLCanvasElement ? canvas.width : 0));

/** A SHA-256 of the pixels of page 1's gradients, which lie below its line of text. */
const gradients = (page: Page) =>
  page.locator("#page-1 canvas").evaluate(async (canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Not a canvas");
    const top = Math.round(canvas.height / 4);
    const pixels = canvas.getContext("2d")?.getImageData(0, top, canvas.width, canvas.height - top);
    if (pixels === undefined) throw new Error("The canvas has no 2d context");
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", pixels.data))].join();
  });

test("a pseudonymised page with many gradients is drawn again as it was after its check, and the file holds no name", async ({ page }) => {
  const fixture = fixturePath("fixtures/pseudonym-many-gradients.pdf");
  // Wide enough to show the page at its printed size: only past that does zooming in draw it again.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await openApp(page);
  await openPdf(page, fixture);
  // "Cordelia Ravenscroft"
  await markText(page, 1, [133.4, 79.1, 245.4, 95.6], "Person");
  await setMode(page, "Pseudonymise");
  const printedSize = await drawnWidth(page);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => drawnWidth(page)).toBeGreaterThan(printedSize);
  const original = await gradients(page);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await showCleaned(page);
  // The cleaned page is on the canvas, and not yet drawn as finely as the original was.
  await expect.poll(() => drawnWidth(page)).toBe(printedSize);

  await collectGarbage(page);

  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => drawnWidth(page)).toBeGreaterThan(printedSize);
  expect(await gradients(page)).toBe(original);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await showOriginal(page);
  await judge(fixture, await downloadIn(page, "Pseudonymise"), [
    { check: "structure" },
    { check: "absent", values: ["Cordelia Ravenscroft"] },
    { check: "positions", words: ["Cordelia Ravenscroft"] },
  ]);
});
