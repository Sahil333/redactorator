// Goal G16: the packs ship in the detection worker's script only. The main bundle of the build
// under test holds no pack text, so no pack reaches the page through an import. And the model
// stage's runtime ships as the app's own files (docs/designs/model-stage.md, slice S0), as do the
// OCR engine and its models (docs/designs/ocr-and-images.md, G3, slice S5).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { parseModelFiles } from "../../engine/fetch-protocol/parse";
import { isRecord } from "../../engine/model/guards";
import { storedMarker, storedPath } from "../../engine/model/modelFiles";
import { modelSpec } from "../../engine/model/modelSpec";
import ocrManifest from "../../engine/ocr/assets/manifest.json" with { type: "json" };
import { builtAssets as assets, fixturePath, unhashed } from "./app";
import { test } from "./coverage";

const generated = fixturePath("engine/detect/packs/generated");

/** Every pattern and source in the compiled packs and lists: text no other part of the app holds. */
function packTexts(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(packTexts);
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, field]) => (typeof field === "string" ? (key === "pattern" || key === "source" ? [field] : []) : packTexts(field)));
}

/** Whether a script holds `text`, as written or as a JavaScript string literal writes it. */
const holds = (script: string, text: string) => script.includes(text) || script.includes(JSON.stringify(text).slice(1, -1));

// Read in the test, not when the file is loaded: Playwright loads test files before its web server builds the app.
test("the main bundle holds no pack text, and the detection worker's script holds it", () => {
  const compiled = [...readdirSync(generated).filter((name) => name.endsWith(".json")).map((name) => `${generated}/${name}`), ...readdirSync(`${generated}/lists`).map((name) => `${generated}/lists/${name}`)];
  const texts = compiled.flatMap((path) => packTexts(JSON.parse(readFileSync(path, "utf8"))));
  const scripts = readdirSync(assets).filter((name) => name.endsWith(".js"));
  const detectionWorker = scripts.filter((name) => name.startsWith("detectWorker-"));
  expect(texts.length).toBeGreaterThan(0);
  expect(detectionWorker).toHaveLength(1);
  const worker = readFileSync(`${assets}/${detectionWorker[0]}`, "utf8");
  expect(texts.filter((text) => !holds(worker, text))).toEqual([]);

  const main = scripts.filter((name) => !detectionWorker.includes(name));
  const leaks = main.flatMap((name) => texts.filter((text) => holds(readFileSync(`${assets}/${name}`, "utf8"), text)).map((text) => `${name}: ${text}`));
  expect(leaks).toEqual([]);
});

test("the model worker is one script that names the runtime's loader and WebAssembly as the app's own files, of the WebAssembly-only build", () => {
  const files = readdirSync(assets);
  const modelWorker = files.filter((name) => unhashed(name) === "modelWorker.js");
  const runtime = files.filter((name) => name.startsWith("ort-"));
  expect(modelWorker).toHaveLength(1);
  // No other build of the runtime, such as the one for WebGPU, is in the app.
  expect(runtime.map(unhashed).sort()).toEqual(["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]);
  const worker = readFileSync(`${assets}/${modelWorker[0]}`, "utf8");
  expect(runtime.filter((name) => !worker.includes(`/assets/${name}`))).toEqual([]);
});

test("the build has one download worker script, and a model-files.json the download worker can read, made from the spec", () => {
  expect(readdirSync(assets).filter((name) => unhashed(name) === "fetchWorker.js")).toHaveLength(1);
  const listed = parseModelFiles(JSON.parse(readFileSync(`${assets}/../model-files.json`, "utf8")));
  expect(listed).toEqual({
    stallSeconds: 60,
    folder: "models",
    agreed: "models/agreed",
    files: modelSpec.files.map((file) => ({
      marker: storedMarker(file),
      pieces: file.pieces.map(({ size, sha256 }, piece) => ({ address: `${modelSpec.base}${file.sha256}/${piece}`, size, sha256, path: storedPath(file, piece) })),
    })),
  });
});

test("the OCR engine is one script of its own, which names its two models, each the file the manifest names, and the runtime's loader and WebAssembly as the app's own files", () => {
  const files = readdirSync(assets);
  const engine = files.filter((name) => unhashed(name) === "ocrEngine.js");
  expect(engine).toHaveLength(1);
  const script = readFileSync(`${assets}/${engine[0]}`, "utf8");
  const models = ocrManifest.files.filter(({ name }) => name.endsWith(".onnx"));
  expect(models).toHaveLength(2);
  for (const { name, sha256 } of models) {
    const built = files.filter((file) => unhashed(file) === name);
    expect(built).toHaveLength(1);
    expect(createHash("sha256").update(readFileSync(`${assets}/${built[0]}`)).digest("hex"), name).toBe(sha256);
    expect(script).toContain(`/assets/${built[0]}`);
  }
  expect(files.filter((name) => name.startsWith("ort-") && !script.includes(`/assets/${name}`))).toEqual([]);
});
