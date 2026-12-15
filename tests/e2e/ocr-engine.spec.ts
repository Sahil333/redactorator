// The real OCR engine in the built app (docs/designs/ocr-and-images.md, slice S5): the one browser
// test in which the real engine reads (reading.spec.ts's CUJ 18 keeps its models from it). A
// made-up scan is read by PaddleOCR on ONNX Runtime Web, and joins with the words it read as its
// page text; the engine asks only the app's own address for its files, which are the build's own.
import { readdirSync } from "node:fs";
import { expect } from "@playwright/test";
import { test } from "./coverage";
import { builtAssets, fixturePath, inExplorer, openApp, openPdf, storedPages, unhashed } from "./app";

/** The engine's own files, as the build names them without their hashes. */
const engineFiles = ["ocrEngine.js", "PP-OCRv5_mobile_det.onnx", "latin_PP-OCRv5_mobile_rec.onnx", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];

test("a made-up scan is read by the real engine, and joins with the words it read, asking only the app's address for the engine's built files", async ({ page, context, baseURL }) => {
  const requested: URL[] = [];
  context.on("request", (request) => requested.push(new URL(request.url())));
  await openApp(page, "/", { ocr: "on" });

  await openPdf(page, fixturePath("fixtures/ocr-scan.pdf"));

  // Three pages of 1,020 by 1,320 pixels, read by a coverage build on a shared machine.
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText(/Not started|In review/, { timeout: 120_000 });
  // The queue is empty, so the OCR worker ends (T17); the test's counts are read once it has.
  await expect.poll(() => page.workers().filter((worker) => /ocrWorker/.test(worker.url())).length).toBe(0);
  const pages = await storedPages(page, "ocr-scan.pdf");
  expect(pages[0]).toContain("Claimant: Marisol Quintero-Hale");
  expect(pages[1]).toContain("Desmond Achterberg");
  expect(pages[2]).toContain("Ottilie Brannagh-Moss");

  expect(requested.filter((url) => url.origin !== new URL(baseURL ?? "").origin).map(String)).toEqual([]);
  const built = readdirSync(builtAssets);
  const asked = requested.map(({ pathname }) => pathname.replace(/^\/assets\//, "")).filter((name) => engineFiles.includes(unhashed(name)));
  expect(asked.map(unhashed)).toEqual(expect.arrayContaining(engineFiles));
  expect(asked.filter((name) => !built.includes(name))).toEqual([]);
});
