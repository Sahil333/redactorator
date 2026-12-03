// No outline on a text box, by mouse or keyboard: the caret shows its focus (docs/designs/pseudonyms-and-restore.md,
// decision 53). The three places the owner named: Restore's reply box, the rename box on the
// projects page, and the Stand-ins tab's search box once a link moves focus to it. Buttons and tick
// boxes keep their outline under keyboard focus.
import { expect, type Locator } from "@playwright/test";
import {
  firstProject,
  fixturePath,
  markText,
  oneWordPdf,
  openApp,
  openPdf,
  openStandIns,
  restoreButton,
  restoreDialog,
  setMode,
  showCleaned,
  spellingBoxes,
  standInRow,
  tabTo,
} from "./app";
import { test } from "./coverage";

const outline = (control: Locator) => control.evaluate((element) => getComputedStyle(element).outlineStyle);

test("Restore's reply box shows no outline, by keyboard or mouse; its buttons keep theirs", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await tabTo(page, restoreButton(page));
  await page.keyboard.press("Enter");
  const reply = restoreDialog(page).getByRole("textbox", { name: "Reply" });

  await expect(reply).toBeFocused();
  expect(await outline(reply)).toBe("none");
  await page.keyboard.type("PERSON_1 wrote back.");
  expect(await outline(reply)).toBe("none");
  const cancel = restoreDialog(page).getByRole("button", { name: "Cancel" });
  await tabTo(page, cancel);
  expect(await outline(cancel)).toBe("solid");
  await reply.click();
  await expect(reply).toBeFocused();
  expect(await outline(reply)).toBe("none");
});

test("the rename box on the projects page shows no outline", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await page.getByRole("banner").getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();

  const field = page.getByRole("textbox", { name: "Project name" });
  await expect(field).toBeFocused();
  expect(await outline(field)).toBe("none");
});

test("after a link, focus moves to the Stand-ins tab's search box, which shows no outline; the tick boxes keep theirs", async ({ page }) => {
  const { janeRoe, jRoe } = spellingBoxes;
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/pseudonym-spellings.pdf"));
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, jRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await openStandIns(page);
  const panel = page.getByRole("tabpanel");

  await tabTo(page, standInRow(page, "PERSON_1").getByRole("button", { name: "Link others into this" }));
  await page.keyboard.press("Enter");
  const tick = panel.getByRole("checkbox", { name: "Link PERSON_2 into PERSON_1" });
  await expect(tick).toBeFocused();
  expect(await outline(tick)).toBe("solid");
  await page.keyboard.press("Space");
  await tabTo(page, panel.getByRole("button", { name: "Link 1 stand-in into PERSON_1" }));
  await page.keyboard.press("Enter");

  const search = panel.getByRole("searchbox", { name: "Search stand-ins" });
  await expect(search).toBeFocused();
  expect(await outline(search)).toBe("none");
});

