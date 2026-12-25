// The workbench's top bar: the Auto button, the tools, and the settings panel.
import { expect, type Locator, type Page } from "@playwright/test";
import { downloadButton, eyeButton, firstProject, fixturePath, janeRoe, marks, markText, oneWordPdf, openApp, openPdf, openSettings, projectFile, restorePasted, saved, showCleaned, showOriginal, storedText, tabTo } from "./app";
import { chooseProfile, profileEntry, runButton, stopButton } from "./auto";
import { test } from "./coverage";
import { countWrites, fakeDetection, holdWrites, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

/** A detection worker that loads any packs and never answers a page. */
function neverAnswers(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
    else acted();
  });
}

/** Where every control of the top bar is. */
const placesOf = (page: Page) =>
  page
    .getByRole("banner")
    .locator("button, a, label")
    .evaluateAll((controls) =>
      controls.map((control) => {
        const { x, y, width, height } = control.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      }),
    );

/** The contrast ratio of an element's text against its own background, both read as the browser drew them. */
const contrastOf = (control: Locator) =>
  control.evaluate((element) => {
    const channels = (colour: string) => (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (colour: string) => {
      const [r = 0, g = 0, b = 0] = channels(colour).map((value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(element);
    const [lighter, darker] = [luminance(style.color), luminance(style.backgroundColor)].toSorted((a, b) => b - a);
    return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
  });

test("the Auto button keeps its size and place during a run, reads Stop, and nothing in the top bar moves", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);
  const idle = await placesOf(page);

  await runButton(page).click();

  await expect(stopButton(page)).toBeVisible();
  await expect(runButton(page)).toHaveCount(0);
  expect(await placesOf(page)).toEqual(idle);
  await stopButton(page).click();
  await expect(runButton(page)).toBeVisible();
  expect(await placesOf(page)).toEqual(idle);
});

test("the Auto button keeps little room around its star and its word, while it reads Auto and while it reads Stop", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  // The room between the button's edges and its icon on the left, and its word's letters on the right.
  const room = (button: Locator) =>
    button.evaluate((element) => {
      const edges = element.getBoundingClientRect();
      const icon = element.querySelector("svg")?.getBoundingClientRect();
      const word = [...element.querySelectorAll("span")].find((span) => getComputedStyle(span).visibility === "visible" && span.children.length === 0);
      const letters = document.createRange();
      if (word !== undefined) letters.selectNodeContents(word);
      return [(icon?.left ?? edges.right) - edges.left, edges.right - letters.getBoundingClientRect().right].map(Math.round);
    });

  // The padding and the border are 11 pixels; the shorter word may leave a pixel or so more.
  expect(Math.max(...(await room(runButton(page))))).toBeLessThanOrEqual(13);
  await runButton(page).click();
  expect(Math.max(...(await room(stopButton(page))))).toBeLessThanOrEqual(13);
});

test("every control of the top bar keeps its place on the original and the cleaned pages; Auto and the tools are dimmed there and out of the keyboard's reach", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  const original = await placesOf(page);
  const dimmed = [runButton(page), page.getByRole("button", { name: "Select text" }), page.getByRole("button", { name: "Draw box" })];

  await showCleaned(page);

  expect(await placesOf(page)).toEqual(original);
  for (const control of dimmed) {
    await expect(control).toBeDisabled();
    expect(await control.evaluate((element) => getComputedStyle(element).opacity)).toBe("0.4");
  }
  await expect(profileEntry(page)).toBeEnabled();
  await expect(page.getByRole("banner").getByRole("button", { name: "Settings" })).toBeVisible();
  await expect(downloadButton(page)).toHaveAccessibleName("Download preview");
  await expect(downloadButton(page)).toHaveAttribute("title", "Download preview");
  await expect(downloadButton(page)).toHaveText("");
  // From the eye, Shift+Tab passes over the dimmed tools.
  await eyeButton(page).focus();
  for (let presses = 0; presses < 6; presses++) {
    await page.keyboard.press("Shift+Tab");
    for (const control of dimmed) await expect(control).not.toBeFocused();
  }

  await showOriginal(page);
  expect(await placesOf(page)).toEqual(original);
  for (const control of dimmed) await expect(control).toBeEnabled();
});

test("a run under way can still be stopped while the cleaned pages show, and no new one starts", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stopButton(page)).toBeVisible();
  await showCleaned(page);

  await expect(stopButton(page)).toBeEnabled();
  await stopButton(page).click();

  await expect(runButton(page)).toBeDisabled();
  await showOriginal(page);
  await expect(runButton(page)).toBeEnabled();
});

test("the eye and the download icon show the app's outline under keyboard focus", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  for (const control of [eyeButton(page), downloadButton(page)]) {
    await tabTo(page, control);
    expect(await control.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  }
});

test("Settings shows while a project is open with no document open, and not on the Projects page", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await page.getByRole("button", { name: "Close one-word.pdf" }).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toHaveCount(0);

  const settings = await openSettings(page, "Appearance");
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);

  await page.getByRole("banner").getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
});

test("the Auto button's green text and the chip's muted text reach 4.5:1 against their backgrounds", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  expect(await contrastOf(runButton(page))).toBeGreaterThanOrEqual(4.5);
  expect(await contrastOf(profileEntry(page))).toBeGreaterThanOrEqual(4.5);
});

test("the tools are icons named for a screen reader and on hover; the chosen one is pressed, and the keyboard picks the other", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const tools = page.getByRole("group", { name: "Tool" });
  const select = tools.getByRole("button", { name: "Select text" });
  const draw = tools.getByRole("button", { name: "Draw box" });
  await expect(tools.getByRole("button")).toHaveCount(2);
  await expect(select).toHaveAttribute("title", "Select text");
  await expect(draw).toHaveAttribute("title", "Draw box");
  await expect(select).toHaveText("");
  await expect(select).toHaveAttribute("aria-pressed", "true");
  await expect(draw).toHaveAttribute("aria-pressed", "false");

  await tabTo(page, draw);
  await page.keyboard.press("Enter");

  await expect(draw).toHaveAttribute("aria-pressed", "true");
  await expect(select).toHaveAttribute("aria-pressed", "false");
  const background = (tool: Locator) => tool.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(await background(draw)).not.toEqual(await background(select));
});

test("the settings panel opens in the middle of the window with Appearance, Auto and Reading, Auto holding the patterns, and takes focus and gives it back", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const button = page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });
  await button.focus();
  await page.keyboard.press("Enter");

  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings.getByRole("tab")).toHaveText(["Appearance", "Auto", "Reading"]);
  const appearance = settings.getByRole("tab", { name: "Appearance" });
  await expect(appearance).toBeFocused();
  await expect(appearance).toHaveAttribute("aria-selected", "true");
  await expect(settings.getByRole("tabpanel", { name: "Appearance" }).getByRole("heading", { name: "Redaction boxes" })).toBeVisible();

  const window = page.viewportSize() ?? { width: 0, height: 0 };
  const box = await settings.boundingBox();
  expect(box).not.toBeNull();
  if (box !== null) {
    expect(box.width).toBeGreaterThanOrEqual(window.width * 0.4);
    expect(box.width).toBeLessThanOrEqual(window.width * 0.7);
    expect(Math.abs(box.x + box.width / 2 - window.width / 2)).toBeLessThan(2);
    expect(Math.abs(box.y + box.height / 2 - window.height / 2)).toBeLessThan(2);
  }

  // The arrow keys go round the tabs.
  await page.keyboard.press("ArrowUp");
  await expect(settings.getByRole("tab", { name: "Reading" })).toBeFocused();
  const auto = settings.getByRole("tab", { name: "Auto" });
  await page.keyboard.press("ArrowDown");
  await expect(appearance).toBeFocused();
  await expect(appearance).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(auto).toBeFocused();
  await expect(auto).toHaveAttribute("aria-selected", "true");
  const section = settings.getByRole("tabpanel", { name: "Auto" });
  await expect(section.getByRole("heading", { name: "Patterns", exact: true })).toBeVisible();
  await expect(section.getByRole("group", { name: "Countries" }).getByRole("checkbox")).toHaveCount(5);
  await expect(section.getByRole("checkbox", { name: "United Kingdom" })).toHaveAccessibleDescription(/^Adds: National Insurance number/);
  // What Auto runs comes first, then the patterns.
  await page.keyboard.press("Tab");
  await expect(section.getByRole("radio", { checked: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(section.getByRole("checkbox", { name: "United States" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(profileEntry(page)).toHaveText("US");

  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await expect(button).toBeFocused();

  await openSettings(page, "Auto");
  await expect(page.getByRole("dialog", { name: "Settings" }).getByRole("checkbox", { name: "United States" })).toBeChecked();
  await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Close settings" }).click();
  await expect(settings).toHaveCount(0);
});

const breadcrumb = (page: Page) => page.getByRole("navigation", { name: "Breadcrumb" });

/** The name in the project file of the one stored project named `name`; `projectFile` throws unless exactly one is. */
async function storedUnder(page: Page, name: string): Promise<unknown> {
  await saved(page);
  const project = await projectFile(page, name);
  return typeof project === "object" && project !== null ? Reflect.get(project, "name") : undefined;
}

test("the project's name in the top bar is edited in place: Enter renames it, keeping the open document and its undo", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  const name = breadcrumb(page).getByRole("button", { name: `Rename ${firstProject}` });
  await expect(name).toHaveText(firstProject);

  await tabTo(page, name);
  await page.keyboard.press("Enter");
  const field = breadcrumb(page).getByRole("textbox", { name: "Project name" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(firstProject);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("  Client letters  ");
  await page.keyboard.press("Enter");

  await expect(breadcrumb(page).getByRole("button", { name: "Rename Client letters" })).toBeFocused();
  expect(await storedUnder(page, "Client letters")).toBe("Client letters");
  await expect(marks(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();

  await breadcrumb(page).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("button", { name: "Client letters", exact: true })).toBeVisible();
});

test("Escape, leaving the field, or an empty name keeps the project's name as it was", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const name = breadcrumb(page).getByRole("button", { name: `Rename ${firstProject}` });
  const field = breadcrumb(page).getByRole("textbox", { name: "Project name" });

  await name.click();
  await field.fill("Something else");
  await page.keyboard.press("Escape");
  await expect(name).toBeFocused();

  await name.click();
  await field.fill("   ");
  await page.keyboard.press("Enter");
  await expect(name).toBeFocused();


  await name.click();
  await field.fill("Elsewhere");
  await page.getByRole("complementary", { name: "Marks" }).getByRole("heading", { name: "Marks" }).click();

  await expect(name).toHaveText(firstProject);
  expect(await storedUnder(page, firstProject)).toBe(firstProject);
});

test("a cleared name and Enter keep the name as it was and write nothing; a typed name is written", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  const writes = await countWrites(page, "project-4.json");
  const name = breadcrumb(page).getByRole("button", { name: `Rename ${firstProject}` });
  const field = breadcrumb(page).getByRole("textbox", { name: "Project name" });

  await name.click();
  await field.fill("");
  await page.keyboard.press("Enter");

  await expect(name).toBeFocused();
  await expect(name).toHaveText(firstProject);
  await expect(page.getByRole("banner").getByText("Saved")).toBeVisible();
  expect(await writes()).toBe(0);

  await name.click();
  await field.fill("Kept");
  await page.keyboard.press("Enter");
  await expect(breadcrumb(page).getByRole("button", { name: "Rename Kept" })).toBeFocused();
  await expect.poll(writes).toBe(1);
});

test("Appearance groups its settings under Redaction boxes: a Colour row and a Print type row, their labels aligned left and their controls aligned right", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const settings = await openSettings(page, "Appearance");
  const appearance = settings.getByRole("tabpanel", { name: "Appearance" });

  await expect(appearance.getByRole("heading", { name: "Redaction boxes" })).toBeVisible();
  const colours = appearance.getByRole("radiogroup", { name: "Redaction box colour" });
  await expect(colours.getByRole("radio")).toHaveCount(3);
  for (const [at, name] of ["Black", "White", "Custom"].entries()) await expect(colours.getByRole("radio").nth(at)).toHaveAccessibleName(name);
  const print = appearance.getByRole("switch", { name: "Print type in the redaction box" });
  await expect(print).toHaveAttribute("aria-checked", "false");
  // The labels line up on the left; the controls, the swatch last on its row, line up on the right.
  const edges = (each: Locator) => each.evaluate((element) => element.getBoundingClientRect()).then(({ left, right }) => ({ left: Math.round(left), right: Math.round(right) }));
  const colour = await edges(appearance.getByText("Colour", { exact: true }));
  const printLabel = await edges(appearance.getByText("Print type in the redaction box", { exact: true }));
  const swatch = await edges(appearance.getByLabel(/^Colour in use: /));
  const printSwitch = await edges(print);
  expect(colour.left).toBe(printLabel.left);
  expect(swatch.right).toBe(printSwitch.right);
  expect(printSwitch.right).toBe((await edges(appearance.locator("fieldset"))).right);
  // They keep 36 pixels from the panel's right edge: its padding and a margin of their own.
  expect((await edges(appearance)).right - printSwitch.right).toBe(36);
  expect(printSwitch.left).toBeGreaterThan(printLabel.right);
});

test("the box colour is one switch of words and one swatch: Black and White set their colour, Custom opens the picker, the swatch is the colour field, and arrows move between the words", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.set(globalThis, "pickersShown", 0);
    HTMLInputElement.prototype.showPicker = function () {
      Reflect.set(globalThis, "pickersShown", Number(Reflect.get(globalThis, "pickersShown")) + 1);
    };
  });
  const pickersShown = () => page.evaluate(() => Reflect.get(globalThis, "pickersShown"));
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const settings = await openSettings(page, "Appearance");
  const colours = settings.getByRole("radiogroup", { name: "Redaction box colour" });
  const swatch = settings.getByLabel(/^Colour in use: /);
  await expect(swatch).toHaveCount(1);
  await expect(colours.getByLabel(/^Colour in use: /)).toHaveCount(0);
  await expect(colours.locator("label span")).toHaveCount(0);
  await expect(swatch).toHaveAccessibleName("Colour in use: Black. Opens the colour picker");
  await expect(colours.getByRole("radio", { name: "Black" })).toBeChecked();

  await colours.getByText("White", { exact: true }).click();
  await expect(colours.getByRole("radio", { name: "White" })).toBeChecked();
  await expect(swatch).toHaveValue("#ffffff");
  await expect(swatch).toHaveAccessibleName("Colour in use: White. Opens the colour picker");
  // A white swatch keeps its edge against the panel.
  await expect(swatch).toHaveCSS("border-top-color", "rgb(133, 122, 105)");

  await colours.getByText("Custom", { exact: true }).click();
  expect(await pickersShown()).toBe(1);
  await expect(colours.getByRole("radio", { name: "White" })).toBeChecked();
  // The swatch is the browser's own colour field, whose click opens the picker; a test can only fill it.
  await expect(swatch).toHaveAttribute("type", "color");
  await swatch.fill("#336699");
  await expect(colours.getByRole("radio", { name: "Custom" })).toBeChecked();
  await expect(swatch).toHaveAccessibleName("Colour in use: #336699. Opens the colour picker");
  await expect.poll(() => storedText(page, ".localguard/settings.json")).toContain('"colour":"#336699"');

  await colours.getByRole("radio", { name: "Custom" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(colours.getByRole("radio", { name: "Black" })).toBeChecked();
  await expect(colours.getByRole("radio", { name: "Black" })).toBeFocused();
  await expect(colours.locator("label").first()).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("ArrowRight");
  await expect(colours.getByRole("radio", { name: "White" })).toBeChecked();
  await expect(swatch).toHaveValue("#ffffff");
});

test("the Print type switch works from the keyboard, shows the outline under keyboard focus, and its setting is stored", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const settings = await openSettings(page, "Appearance");
  const print = settings.getByRole("switch", { name: "Print type in the redaction box" });
  await tabTo(page, print);
  await expect(print).toHaveCSS("outline-style", "solid");

  await page.keyboard.press("Space");
  await expect(print).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => storedText(page, ".localguard/settings.json")).toContain('"label":true');
  await page.keyboard.press("Enter");
  await expect(print).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => storedText(page, ".localguard/settings.json")).toContain('"label":false');
});

test("the project's name field shows its border and no focus outline while it is edited; the name shows its outline when tabbed to", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const name = breadcrumb(page).getByRole("button", { name: `Rename ${firstProject}` });
  const field = breadcrumb(page).getByRole("textbox", { name: "Project name" });

  await name.click();

  await expect(field).toBeFocused();
  await expect(field).toHaveCSS("outline-style", "none");
  await expect(field).toHaveCSS("border-top-style", "solid");
  await expect(field).toHaveCSS("border-top-color", "rgb(133, 122, 105)");
  await page.keyboard.press("Escape");
  await page.getByRole("complementary", { name: "Marks" }).getByRole("heading", { name: "Marks" }).click();
  await tabTo(page, name);
  await expect(name).toHaveCSS("outline-style", "solid");
});

test("the switch is two icon radio buttons named on hover and for a screen reader, before the eye, set from the keyboard, and the bar, with Restore, stays one line at 1280 pixels in both modes, while saving and with a restore tab in front", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  const banner = page.getByRole("banner");
  const output = banner.getByRole("radiogroup", { name: "Output" });
  await expect(output.getByRole("radio")).toHaveCount(2);
  await expect(output.getByRole("radio").first()).toHaveAccessibleName("Redact");
  await expect(output.getByRole("radio").last()).toHaveAccessibleName("Pseudonymise");
  await expect(output).toHaveText("");
  await expect(output.getByTitle("Redact", { exact: true })).toBeVisible();
  await expect(output.getByTitle("Pseudonymise", { exact: true })).toBeVisible();
  await expect(output.getByRole("radio", { name: "Redact" })).toBeChecked();
  const oneLine = () => banner.evaluate((bar) => bar.getBoundingClientRect().height);
  const height = await oneLine();

  // The eye follows the switch, so Tab from the checked choice reaches it.
  await output.getByRole("radio", { name: "Redact" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(output.getByRole("radio", { name: "Pseudonymise" })).toBeChecked();
  await expect(output.getByRole("radio", { name: "Pseudonymise" })).toBeFocused();
  expect(await oneLine()).toBe(height);
  await page.keyboard.press("Tab");
  await expect(eyeButton(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("ArrowLeft");
  await expect(output.getByRole("radio", { name: "Redact" })).toBeChecked();

  // "Saving…" is wider than "Saved"; the status gives up the room.
  const release = await holdWrites(page);
  await markText(page, 1, janeRoe, "Person");
  await expect(banner.getByText("Saving…", { exact: true })).toBeVisible();
  expect(await oneLine()).toBe(height);
  await release();
  await saved(page);

  // Every control shown sits on one line.
  const middles = () =>
    banner
      .locator("button, label, a")
      .evaluateAll((elements) => elements.filter((element) => element.checkVisibility()).map((element) => element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2));
  const spread = async () => {
    const shown = await middles();
    return Math.max(...shown) - Math.min(...shown);
  };
  await expect(banner.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  expect(await spread()).toBeLessThan(2);

  await restorePasted(page, "A reply");
  await expect(banner.getByRole("button", { name: "Download restored text" })).toBeVisible();
  expect(await oneLine()).toBe(height);
  expect(await spread()).toBeLessThan(2);
});

test("the bar is ordered by the steps of the work, with a thin line between its groups, and Tab follows that order", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  const banner = page.getByRole("banner");
  const order = [
    ["Projects", `Rename ${firstProject}`],
    ["Add documents"],
    ["Auto", "Patterns: Universal only", "Select text", "Draw box", "Undo", "Redo"],
    // Approve stands in the phase band under the bar (docs/designs/phased-workbench.md, section 2).
    ["Redact", "Pseudonymise", "Show cleaned pages", "Download preview"],
    ["Restore"],
    ["Settings"],
  ];

  // Each control's name and its left edge, in the page's order; and the thin lines' left edges.
  const controls = await banner.locator("a, button, input:not([type='file']), label:has(input[type='file'])").evaluateAll((elements) =>
    elements
      .filter((element) => element.checkVisibility())
      .map((element) => ({
        name: element.getAttribute("aria-label") ?? element.getAttribute("title") ?? (element instanceof HTMLElement ? element.innerText.trim() : ""),
        x: element.getBoundingClientRect().x,
      })),
  );
  expect(controls.map(({ name }) => name)).toEqual(order.flat());
  const lefts = controls.map(({ x }) => x);
  expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
  const lines = await banner.locator("[aria-hidden='true']").evaluateAll((elements) =>
    elements.filter((element) => element.getBoundingClientRect().width === 1).map((element) => element.getBoundingClientRect().x),
  );
  expect(lines).toHaveLength(order.length - 1);
  let index = 0;
  for (const [group, line] of lines.entries()) {
    index += order[group]?.length ?? 0;
    expect(lefts[index - 1]).toBeLessThan(line);
    expect(lefts[index]).toBeGreaterThan(line);
  }

  // Tab goes through them in the same order, passing over Redo, which has nothing to redo, and the unchecked choice.
  const tabbable = order.flat().filter((name) => name !== "Redo" && name !== "Pseudonymise");
  await banner.getByRole("link", { name: "Projects" }).focus();
  const reached: string[] = [];
  for (let presses = 0; presses < tabbable.length; presses++) {
    reached.push(
      await page.evaluate(() => {
        const focused = document.activeElement;
        return focused?.getAttribute("aria-label") ?? (focused instanceof HTMLElement ? focused.innerText.trim() : "");
      }),
    );
    await page.keyboard.press("Tab");
  }
  expect(reached).toEqual(tabbable);
});
