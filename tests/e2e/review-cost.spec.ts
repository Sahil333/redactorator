// Goal G20: the cost of a findings review, counted on each pack's generated PDF. It has no pass
// mark; `pnpm report:review-cost` runs it, and the default run leaves it out. For each PDF it
// counts the actions from Run to an approved document (one action is one click on a control), the
// found values in the panel, the unticks needed (found values that are not planted values), and
// the hand marks the same file would need without Auto mode: one per planted value, since
// approving a document marks its values' other places. The project's profile is chosen before Run
// and not counted: it is chosen once for a project. It writes test-results/review-cost.json.
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { expect, type Locator, type Page } from "@playwright/test";
import { packNames, packOrder, type PackId } from "../../engine/model/detection";
import { isRecord, isText, parseAll } from "../../engine/model/guards";
import { keyOf } from "../../engine/model/match";
import { approveButton, fixturePath, openApp, openPdf } from "./app";
import { chooseProfile, findingOf, findingRows, findingsPanel, runButton } from "./auto";
import { test } from "./coverage";

interface Cost {
  readonly pack: PackId;
  readonly actions: number;
  readonly findings: number;
  readonly unticks: number;
  readonly handMarks: number;
  /** The found values unticked, so the reader can see why each was not wanted. */
  readonly unticked: readonly { readonly text: string | null; readonly identifier: string | null }[];
}

const results = new URL("../../test-results/", import.meta.url);

/** The keys of the values a pack's PDF plants, from its truth file. */
function plantedKeys(pack: PackId): Set<string> {
  const truth: unknown = JSON.parse(readFileSync(fixturePath(`fixtures/packs/${pack}.truth.json`), "utf8"));
  const values = isRecord(truth) ? parseAll(truth.values, (value) => (isRecord(value) && isText(value.text) ? value.text : undefined)) : undefined;
  if (values === undefined) throw new Error(`fixtures/packs/${pack}.truth.json is not a truth file`);
  return new Set(values.map(keyOf));
}

const generated = new Set(readdirSync(fixturePath("fixtures/packs")));
const packs = packOrder.filter((pack) => generated.has(`${pack}.truth.json`));
const costs: Cost[] = [];

test.describe("the cost of a findings review", { tag: "@report" }, () => {
  test.describe.configure({ mode: "serial" });

  for (const pack of packs) {
    test(`on fixtures/packs/${pack}.pdf`, async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await openApp(page);
      await openPdf(page, fixturePath(`fixtures/packs/${pack}.pdf`));
      await chooseProfile(page, pack === "universal" ? [] : [packNames[pack]]);

      let actions = 0;
      const press = async (control: Locator) => {
        await control.click();
        actions += 1;
      };

      await press(runButton(page));
      await expect(findingsPanel(page)).toBeVisible({ timeout: 60_000 });
      const planted = plantedKeys(pack);
      const rows = await Promise.all((await findingRows(page).all()).map(async (row) => ({ row, ...(await findingOf(row)) })));
      const extra = rows.filter(({ text }) => !planted.has(keyOf(text ?? "")));
      for (const { row } of extra) await press(row.getByRole("checkbox"));

      await press(findingsPanel(page).getByRole("button", { name: /^(Mark|Keep all) / }));
      await press(page.getByRole("dialog").getByRole("button", { name: "Confirm" }));
      await expect(findingsPanel(page)).toHaveCount(0);
      await approveDocument(page, press);

      const unticked = extra.map(({ text, identifier }) => ({ text, identifier }));
      costs.push({ pack, actions, findings: rows.length, unticks: extra.length, handMarks: planted.size, unticked });
    });
  }

  test.afterAll(async () => {
    const pooled = costs.reduce(
      (sum, cost) => ({ actions: sum.actions + cost.actions, findings: sum.findings + cost.findings, unticks: sum.unticks + cost.unticks, handMarks: sum.handMarks + cost.handMarks }),
      { actions: 0, findings: 0, unticks: 0, handMarks: 0 },
    );
    await mkdir(results, { recursive: true });
    await writeFile(new URL("review-cost.json", results), `${JSON.stringify({ packs: costs, pooled }, null, 2)}\n`);
  });
});

/** Presses Approve, and the approval dialog's Approve when it opens, until the document is approved. */
async function approveDocument(page: Page, press: (control: Locator) => Promise<void>): Promise<void> {
  await press(approveButton(page));
  const dialog = page.getByRole("dialog", { name: /^Approve/ });
  const approved = page.getByRole("banner").getByText("Approved", { exact: true });
  await expect(dialog.or(approved)).toBeVisible();
  if (await dialog.isVisible()) await press(dialog.getByRole("button", { name: "Approve" }));
  await expect(approved).toBeVisible();
}
