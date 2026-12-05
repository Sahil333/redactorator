// The page text the app itself stores for a PDF, read out of the built app without changing it.
//
//   pnpm build                                   (once, in the repo root; writes dist/)
//   node tools/ner-spike/pagetext/app_text.mjs --out <folder> <file.pdf>...
//
// It serves the built app on 127.0.0.1:4319 (not 4173, which other worktrees' tests use), opens
// it in Chrome through the repo's Playwright, chooses the PDFs as a new project, waits until the
// project is saved, and copies each document's stored text out of Chrome's private storage:
//   <project>/.redactorator/<reader tag>/text/<document id>.json   (engine/core/stored/README.md)
// For each PDF it writes <folder>/<name>.app-text.json: { pdf, readerTag, removed, pages: [{ chars }] }.
// The app prepares a file before it reads it, so this is the text of the working copy.
//
// The browser context is offline apart from the app's own origin, so nothing can leave.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";

const PORT = 4319;
const origin = `http://127.0.0.1:${PORT}`;

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
if (outAt === -1 || args.length < 3) {
  console.error("usage: app_text.mjs --out <folder> <file.pdf>...");
  process.exit(2);
}
const outDir = args[outAt + 1];
const pdfs = args.filter((_, index) => index !== outAt && index !== outAt + 1);
mkdirSync(outDir, { recursive: true });

const server = spawn("pnpm", ["exec", "vite", "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], { stdio: "ignore" });
async function serverUp() {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(origin)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the built app did not come up on ${origin}; run pnpm build first`);
}

let browser;
try {
  await serverUp();
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext();
  await context.route("**/*", (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
  const page = await context.newPage();
  await page.goto(origin);
  const choose = page.getByLabel("Choose PDFs");
  await choose.waitFor({ state: "attached" });
  await page.waitForFunction(() => document.querySelector('input[type="file"]') !== null);
  await choose.setInputFiles(pdfs);
  // The banner reads "Saved" once every document is prepared and its records are stored.
  await page.getByRole("banner").getByText(/^Saved$/).waitFor({ timeout: 300_000 });

  const stored = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const out = [];
    for await (const [folderName, folder] of root.entries()) {
      if (folder.kind !== "directory" || folderName === ".redactorator") continue;
      let records;
      try {
        records = await folder.getDirectoryHandle(".redactorator");
      } catch {
        continue;
      }
      for await (const [tag, tagFolder] of records.entries()) {
        if (tagFolder.kind !== "directory") continue;
        const project = JSON.parse(await (await (await tagFolder.getFileHandle("project.json")).getFile()).text());
        const texts = await tagFolder.getDirectoryHandle("text");
        for (const document of project.documents ?? []) {
          const file = await (await texts.getFileHandle(`${document.id}.json`)).getFile();
          out.push({ tag, file: document.file, sha256: document.sha256, text: JSON.parse(await file.text()) });
        }
      }
    }
    return out;
  });

  for (const pdf of pdfs) {
    const name = basename(pdf);
    const found = stored.filter((entry) => entry.file === name);
    if (found.length !== 1) throw new Error(`${name}: found ${found.length} stored text file(s); the project's record may name files differently`);
    const [{ tag, sha256, text }] = found;
    writeFileSync(
      join(outDir, name.replace(/\.pdf$/i, "") + ".app-text.json"),
      JSON.stringify({ pdf: name, sha256, readerTag: text.readerTag ?? tag, removed: text.removed, pages: text.pages.map((each) => ({ chars: each.chars })) }),
    );
  }
  console.log(`stored text of ${pdfs.length} document(s) written to ${outDir}`);
} finally {
  await browser?.close();
  server.kill();
}
