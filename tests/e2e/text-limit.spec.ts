// The most characters a text can have (docs/designs/text-documents.md, sections 5 and 8): two texts of
// exactly 300,000, one of many lines and one with no line end. Every planted value is found, what is
// written is judged by the outside checker, and adding, searching, and approving with Copy, each have a time limit.
import { expect, type Page } from "@playwright/test";
import { approvalLands, approveButton, currentStep, downloadVersionFile, messageWith, openApp, openPdf, phaseBand, valueRows } from "./app";
import { runButton } from "./auto";
import { test } from "./coverage";
import { judge } from "./oracle";
import { textFile, textShows } from "./textFiles";

const MOST = 300_000;
const PLANTED = 200;

// In milliseconds, well above the first run's 570, 344 and 761 on an Apple M3 Pro (docs/designs/text-documents.md, section 8).
const LIMITS = { add: 5_000, search: 5_000, approve: 5_000 } as const;

/** The `n`th planted address, each another one. */
const address = (n: number) => `person${String(n).padStart(3, "0")}@example.com`;

/** A text of exactly `MOST` characters with every planted address in it, one after each run of words, parted by `end`. */
function longText(end: string): string {
  const words = "the ledger was sent for the year and no reply was received ";
  const share = MOST / PLANTED;
  const stretch = (n: number) => {
    const value = `${address(n)}${end}`;
    const room = share - value.length - 1;
    return `${words.repeat(Math.ceil(room / words.length)).slice(0, room)} ${value}`;
  };
  return Array.from({ length: PLANTED }, (_, n) => stretch(n)).join("");
}

/** How long `work` takes, in milliseconds. */
async function timed(work: () => Promise<void>): Promise<number> {
  const from = Date.now();
  await work();
  return Date.now() - from;
}

async function searched(page: Page): Promise<void> {
  await runButton(page).click();
  await expect(currentStep(page)).toContainText(`${PLANTED} values`, { timeout: 60_000 });
}

for (const [name, end] of [["many lines", "\n"], ["no line end", " "]] as const) {
  test(`a text of 300,000 characters with ${name} is added, searched, approved and copied in time, and every planted value is hidden`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const text = longText(end);
    expect([...text]).toHaveLength(MOST);
    const path = await textFile("long.txt", text);
    await openApp(page);

    const add = await timed(async () => {
      await openPdf(page, path);
      await textShows(page, "long.txt");
    });
    const search = await timed(() => searched(page));
    await expect(valueRows(page)).toHaveCount(PLANTED);
    const approve = await timed(async () => {
      await approveButton(page).click();
      await approvalLands(page, undefined);
      await phaseBand(page).getByRole("button", { name: "Copy", exact: true }).click();
      await page.getByRole("menuitem", { name: "Copy pseudonymised" }).click();
      await expect(phaseBand(page).getByRole("button", { name: "Copied" })).toBeVisible({ timeout: LIMITS.approve });
    });

    info.annotations.push({ type: "milliseconds", description: JSON.stringify({ add, search, approve }) });
    const ranges = Array.from({ length: PLANTED }, (_, n) => {
      const at = text.indexOf(address(n));
      return { at: [at, at + address(n).length] as const, put: "[REDACTED]" };
    });
    await judge(path, await downloadVersionFile(page, "redacted"), [{ check: "text-exact", ranges }]);
    await expect(messageWith(page, "Something you hid may still be in this text.")).toHaveCount(0);
    expect(add).toBeLessThan(LIMITS.add);
    expect(search).toBeLessThan(LIMITS.search);
    expect(approve).toBeLessThan(LIMITS.approve);
  });
}
