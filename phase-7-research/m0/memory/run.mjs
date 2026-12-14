// M0, part 1 (design question Q1): the tab's memory with PaddleOCR PP-OCRv5 (mobile detector, Latin
// recognition model, WebAssembly, the runtime's default four threads) and, in the same worker,
// MuPDF. One configuration and one run per fresh Chrome, as the spike's tier 2 driver does
// (tools/ocr-spike/browser/run.mjs at b80d1ba), with its memory sampler (memory.mjs there).
//
//   node phase-7-research/m0/memory/run.mjs --spike <checkout of b80d1ba> --config <name> --run <n> [--port 4181] [--limit 40]
//
// Configurations, each reading the same 40 program-made pages:
//   orig, orig-mupdf               the spike's own pictures (s1-t2, 2,634 by 3,629)
//   p2550, p2550-mupdf             those pages fitted to 2,550 by 3,300
//   sq3300, sq3300-mupdf           those pages on a square of 3,300 (T42's limit)
//   sq3300-mupdf-100               the 100-page PDF of squares open the whole run, its first 40 pages read
//   sq3300-mupdf-empty             as sq3300-mupdf, with MuPDF's store emptied after each decode
// Without "mupdf", the worker decodes the JPEG itself, as the spike did. With it, the worker first
// loads MuPDF; for each page MuPDF opens a one-page PDF, decodes its picture to grey pixels, the
// engine reads them, and the PDF is closed.
//
// Phases: page (the page loads), idle (5 s with nothing loaded: the idle level), mupdf, load (the
// engine), read, end. Writes <data>/m0/runs/<config>-<run>.json and prints one line. The port must be
// free; the driver never stops a server it did not start.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { startServer } from "./server.mjs";

const DATA = process.env.REDACTORATOR_OCR_DATA ?? join(homedir(), "redactorator-data", "phase-7");
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const spike = arg("spike"), config = arg("config"), runNo = arg("run", "1"), port = Number(arg("port", "4181")), limit = Number(arg("limit", "40"));
const { Sampler, footprint } = await import(pathToFileURL(join(spike, "tools/ocr-spike/browser/memory.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const stems = JSON.parse(readFileSync(join(DATA, "m0", "stems.json"), "utf8")).slice(0, limit);
const SET = { orig: "/sets/s1-t2", p2550: "/m0/p2550", sq3300: "/m0/sq3300" };
const PDFS = { orig: "/m0/pdf-s1-t2", p2550: "/m0/pdf-p2550", sq3300: "/m0/pdf-sq3300" };
const base = config.split("-")[0];
const withMupdf = config.includes("mupdf");
const hundred = config.endsWith("-100");
const emptyStore = config.endsWith("-empty");

const { server, url } = await startServer({ port, spike });
const browserServer = await chromium.launchServer({
  channel: "chrome", headless: true,
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--js-flags=--expose-gc"],
});
const sampler = new Sampler(browserServer.process().pid, { intervalMs: 200, footprintMs: 1000 });
sampler.start();
const browser = await chromium.connect(browserServer.wsEndpoint());
const context = await browser.newContext();
const refused = [];
await context.route("**/*", (route) => {
  const target = route.request().url();
  if (target.startsWith(`${url}/`)) return route.continue();
  refused.push(target);
  return route.abort();
});
const page = await context.newPage();
const logs = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`.slice(0, 300)));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`.slice(0, 300)));

const result = { config, run: Number(runNo), chrome: browser.version(), date: new Date().toISOString(), pages: [] };
let lifetime = null;
try {
  sampler.setPhase("page");
  await page.goto(`${url}/page/index.html`);
  await page.waitForFunction(() => window.m0 !== undefined);
  result.environment = await page.evaluate(() => window.m0.environment());
  await sleep(3000);
  sampler.setPhase("idle");
  await sleep(5000);
  if (withMupdf) {
    sampler.setPhase("mupdf");
    result.mupdfLoad = await page.evaluate(() => window.m0.mupdfLoad());
  }
  sampler.setPhase("load");
  result.load = await page.evaluate(() => window.m0.load());
  sampler.setPhase("read");
  if (hundred) result.open = await page.evaluate(() => window.m0.pdfOpen("/m0/sq3300-100.pdf"));
  for (const [i, stem] of stems.entries()) {
    let r;
    if (!withMupdf) r = await page.evaluate((u) => window.m0.read(u), `${SET[base]}/${stem}.jpg`);
    else if (hundred) r = await page.evaluate((p) => window.m0.pdfRead(p), i);
    else {
      await page.evaluate((u) => window.m0.pdfOpen(u), `${PDFS[base]}/${stem}.pdf`);
      r = await page.evaluate((e) => window.m0.pdfRead(0, e), emptyStore);
      await page.evaluate(() => window.m0.pdfClose());
    }
    result.pages.push({ stem, ...r });
  }
  // Each process's own lifetime peak, read while the tab is still open.
  lifetime = await footprint(sampler.pids);
  sampler.setPhase("end");
  if (hundred) await page.evaluate(() => window.m0.pdfClose());
  await page.evaluate(() => window.m0.end());
} catch (error) {
  result.error = String(error?.stack ?? error);
} finally {
  const memory = await sampler.stop();
  result.refused = refused;
  result.console = logs.slice(0, 30);
  await browser.close();
  await browserServer.close();
  server.close();

  // The tab, as the spike counted it: the page (renderer) process plus the graphics process above
  // its idle level, at its peak over the 1-second samples.
  const fp = sampler.fp.filter((s) => s.byType);
  const median = (v) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };
  const idle = fp.filter((s) => s.phase === "idle");
  const idleRenderer = median(idle.map((s) => s.byType.renderer ?? 0)), idleGpu = median(idle.map((s) => s.byType.gpu ?? 0));
  const working = fp.filter((s) => s.phase !== "page" && s.phase !== "idle");
  const tab = working.map((s) => (s.byType.renderer ?? 0) + Math.max(0, (s.byType.gpu ?? 0) - idleGpu));
  const rendererLifetime = lifetime?.per ? Object.entries(lifetime.per).filter(([pid]) => sampler.types?.get(pid) === "renderer").reduce((a, [, v]) => a + v.peak, 0) : null;
  const gpuLifetime = lifetime?.per ? Object.entries(lifetime.per).filter(([pid]) => sampler.types?.get(pid) === "gpu").reduce((a, [, v]) => a + v.peak, 0) : null;
  result.memory = {
    idleRenderer, idleGpu,
    tabPeak: Math.max(0, ...tab),
    rendererPeak: Math.max(0, ...working.map((s) => s.byType.renderer ?? 0)),
    gpuPeak: Math.max(0, ...working.map((s) => s.byType.gpu ?? 0)),
    rendererLifetimePeak: rendererLifetime, gpuLifetimePeak: gpuLifetime,
    samples: fp.length, sampler: memory,
  };
  mkdirSync(join(DATA, "m0", "runs"), { recursive: true });
  writeFileSync(join(DATA, "m0", "runs", `${config}-${runNo}.json`), JSON.stringify(result, null, 1));
  const ms = result.pages.map((p) => p.totalMs - p.decodeMs).sort((a, b) => a - b);
  const gb = (b) => (b == null ? null : +(b / 1e9).toFixed(3));
  console.log(JSON.stringify({ config, run: runNo, pages: result.pages.length, threads: result.load?.threads, medianReadMs: Math.round(ms[ms.length >> 1] ?? 0),
    medianDecodeMs: Math.round(median(result.pages.map((p) => p.decodeMs))), size: result.pages[0] && `${result.pages[0].width}x${result.pages[0].height}`,
    tabPeakGB: gb(result.memory.tabPeak), rendererLifetimePeakGB: gb(rendererLifetime), idleRendererGB: gb(idleRenderer), idleGpuGB: gb(idleGpu),
    refused: refused.length, error: result.error?.slice(0, 300) }));
}
