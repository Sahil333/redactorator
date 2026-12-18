// When the PDF engine starts: not with the projects page, but with the workbench, or when files
// chosen on the projects page are made into a project.
import { expect, type Page } from "@playwright/test";
import { firstProject, oneWordPdf, openApp, openPdf } from "./app";
import { test } from "./coverage";
import { neverReady } from "./fakes";

/** The workers the page has now made from the PDF worker's script; a restore would add one more, and no test here restores. */
const pdfWorkers = (page: Page) => page.workers().filter((worker) => new URL(worker.url()).pathname.startsWith("/assets/worker-"));

test("the projects page starts no PDF engine, and opening a project starts it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("button", { name: firstProject, exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Import a project" })).toBeEnabled();
  await expect(page.getByLabel("New project", { exact: true })).toBeEnabled();
  await expect(page.getByRole("status")).toHaveText("");
  expect(pdfWorkers(page)).toEqual([]);

  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  expect(pdfWorkers(page)).toHaveLength(1);

  // Once started, it runs for the rest of the visit.
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("");
  expect(pdfWorkers(page)).toHaveLength(1);
});

test("files chosen on the projects page start the PDF engine, and the page says so while it starts", async ({ page }) => {
  await neverReady(page);
  await openApp(page);
  expect(pdfWorkers(page)).toEqual([]);

  await openPdf(page, oneWordPdf);

  await expect(page.getByRole("status")).toHaveText("Starting the PDF engine…");
  await expect.poll(() => pdfWorkers(page).length).toBe(1);
});
