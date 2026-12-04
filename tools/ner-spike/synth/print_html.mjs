// Print HTML files to PDF with the installed Chrome, through the repo's Playwright.
//
//   node tools/ner-spike/synth/print_html.mjs <jobs.json>
//
// jobs.json: [{ "html": "/abs/in.html", "pdf": "/abs/out.pdf", "format": "Letter" | "A4" }]
// The pages load no network resource: a request to anything but the file itself is refused.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const jobs = JSON.parse(readFileSync(process.argv[2], "utf8"));
const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext({ offline: true });
  for (const job of jobs) {
    const page = await context.newPage();
    const url = pathToFileURL(job.html).href;
    await page.route("**/*", (route) => (route.request().url() === url ? route.continue() : route.abort()));
    await page.goto(url);
    await page.pdf({ path: job.pdf, format: job.format ?? "Letter", printBackground: true, margin: { top: "0", right: "0", bottom: "0", left: "0" }, preferCSSPageSize: true });
    await page.close();
  }
} finally {
  await browser.close();
}
