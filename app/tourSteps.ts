import type { DemoPage, Session } from "../engine/api/facade";
import { pointBox, type Box } from "../engine/model/geometry";
import { choicesOf, defaultSettings, type DocumentId } from "../engine/model/project";

// The tour's script (docs/designs/walkthrough.md, section 3): what each step lights, its text,
// where the text sits, what the step does there, through the app's own controls as a person would
// use them, clicks and real drags of the mouse, and how it is put back before it shows again.

/** A point on the screen, in CSS pixels from the window's top left. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A rectangle on the screen, in CSS pixels. */
export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A step that could not be done, which stops the tour: what it waits for never came, or the app refused it. */
export class TourStopped extends Error {}

/** The open demo project's Session, and its two documents. */
export interface Demo {
  readonly session: Session;
  readonly letter: DocumentId;
  readonly invoice: DocumentId;
  /** Whether Auto runs on the document now. */
  readonly isRunning: (document: DocumentId) => boolean;
}

/** What a step can reach. */
export interface Hands {
  /** Makes the demo project of the demo's two files and opens it. */
  readonly makeDemo: () => Promise<void>;
  /** Puts the demo's documents back as they were when it was made, before any run. */
  readonly resetDemo: () => Promise<void>;
  /** The demo project, once it is open and its documents joined. */
  readonly demo: () => Demo | undefined;
  /** Waits `ms`, longer while paused, or less once Next is pressed. Throws once the tour has ended. */
  readonly wait: (ms: number) => Promise<void>;
  /** What `find` gives, once it gives something; the tour stops when it gives nothing for long. */
  readonly until: <T>(find: () => T | undefined) => Promise<T>;
  /** Shows the pointer at `at` and waits for it to arrive, gliding there, or with `quick` in a moment, as within a drag. */
  readonly pointTo: (at: () => Point | undefined, quick?: boolean) => Promise<void>;
  /** As `pointTo`, to what the step will press next, which is lit until the pointer goes on. */
  readonly goTo: (what: () => Rect | undefined) => Promise<void>;
  /** Shows a press where the pointer is: a moment there first, then a ring as `act` is done, then time to see what it did. */
  readonly press: (act: () => void) => Promise<void>;
  /** Puts the pointer, and over a dialog of the app the callout too, back above what the step opened. */
  readonly raise: () => void;
}

/** Where a step's text sits beside what it lights: `belowStart` and `leftTop` line it up with the start and the top of that. */
export type Side = "below" | "belowStart" | "above" | "left" | "leftTop" | "right";

export interface TourStep {
  readonly text: string;
  /** What the step lights, on the screen; undefined while it is not there. */
  readonly lit: () => Rect | undefined;
  /** What else it lights, wherever each is now: the band's phase, or what the step opened. */
  readonly also?: () => readonly (Rect | undefined)[];
  /** What the text stands beside, when not all that is lit. */
  readonly beside?: () => Rect | undefined;
  readonly side: Side;
  /** Where the step will open something, which the text keeps clear of. */
  readonly clearOf?: () => Rect | undefined;
  /** What must be done before the step can light anything, such as opening the demo project. */
  readonly prepare?: (hands: Hands) => Promise<void>;
  /** What the step does, once its text shows, and again until Next; a step without only lights something. */
  readonly act?: (hands: Hands) => Promise<void>;
  /** Puts the step back before it shows again. */
  readonly back?: (hands: Hands) => Promise<void>;
  /** What it shows again, when that is not all of `act`. */
  readonly again?: (hands: Hands) => Promise<void>;
  /** What it does once Next is pressed. */
  readonly finish?: (hands: Hands) => Promise<void>;
}

/** The text shown with Finish once every step has run; a visitor has no account menu. */
export const endText = (isVisitor: boolean) => `That's it. The demo is deleted when you finish. Take the tour again from ${isVisitor ? "the menu" : "your account menu"}.`;

/** The demo's files, as the app's built files serve them (tests/oracle/make_fixtures.py, DEMO_LETTER and DEMO_INVOICE). */
export const demoFiles = [
  { name: "demo-letter.pdf", address: "/demo-letter.pdf" },
  { name: "demo-invoice.pdf", address: "/demo-invoice.pdf" },
] as const;

export const demoName = "Demo project";

const [street, town, postcode] = ["14 Orchard Lane", "Bath", "BA1 2QF"];

/** What the model finds in the demo: only the AI model finds addresses, and a first-time user has not downloaded it. */
export const demoPages: readonly DemoPage[] = [
  {
    title: "Letter of engagement",
    values: [
      { label: "Street", text: street, kind: "address" },
      { label: "Town", text: town, kind: "address" },
      { label: "Postcode", text: postcode, kind: "address" },
    ],
  },
  // It finds nothing here: the letter's values are asked about.
  { title: "INVOICE 2027/031", values: [] },
];

/** What Auto looks for in the demo project as it is made, whatever the user's own settings say: what we ship. */
export const demoChoices = choicesOf(undefined, defaultSettings);

// Places on the demo letter in PDF points: the client's name, which the tour selects; the form's
// line of boxes with their labels; the values in its second and third box; the client's phone number
// with its extension, the number alone, which Auto finds, and the last letter of the extension; and a blank place.
const clientName = pointBox(101.3, 185, 176, 199);
const addressLine = pointBox(72, 128, 492, 166);
const townValue = pointBox(273, 148, 296, 160);
const postcodeValue = pointBox(381, 148, 429, 160);
const phoneLine = pointBox(147, 281, 290, 295);
const phoneValue = pointBox(147, 281, 243, 295);
const extensionEnd = pointBox(286.5, 288, 286.5, 288);
const blank = pointBox(520, 280, 530, 290);
const clientPhone = "+44 20 7946 0123";
const wholePhone = `${clientPhone} ext. 214`;
const firmEmail = "office@example.org";
const firmPhone = "+44 161 496 0000";

const element = (selector: string, within: ParentNode = document): HTMLElement | undefined => within.querySelector<HTMLElement>(selector) ?? undefined;
const target = (name: string) => element(`[data-tour="${name}"]`);

/** A shown element's box on the screen. */
function rectOf(shown: Element | undefined): Rect | undefined {
  const box = shown?.getBoundingClientRect();
  return box === undefined || box.width === 0 ? undefined : { left: box.left, top: box.top, width: box.width, height: box.height };
}

/** The box around whichever of `rects` are shown. */
function around(...rects: readonly (Rect | undefined)[]): Rect | undefined {
  const shown = rects.filter((rect) => rect !== undefined);
  if (shown.length === 0) return undefined;
  const left = Math.min(...shown.map((rect) => rect.left));
  const top = Math.min(...shown.map((rect) => rect.top));
  return { left, top, width: Math.max(...shown.map((rect) => rect.left + rect.width)) - left, height: Math.max(...shown.map((rect) => rect.top + rect.height)) - top };
}

const middleOf = (rect: Rect | undefined): Point | undefined => rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };

const lit = (name: string) => () => rectOf(target(name));

/** Where `place`, a box on the letter's page, is on the screen. */
function onLetter(place: Box | undefined): Rect | undefined {
  const frame = element("#page-1");
  const pointsWide = Number(frame?.dataset.pointsWide);
  const box = frame?.getBoundingClientRect();
  if (place === undefined || box === undefined || !(pointsWide > 0)) return undefined;
  const scale = box.width / pointsWide;
  return { left: box.left + place.x0 * scale, top: box.top + place.y0 * scale, width: (place.x1 - place.x0) * scale, height: (place.y1 - place.y0) * scale };
}

/** One of the band's three phases: 0 Auto, 1 In review, 2 Approved. */
const phase = (at: number) => () => rectOf(document.querySelectorAll('[data-tour="phase"] ol > li')[at]);

/** The part of `rect` that the list of values shows, which scrolls. */
function inList(rect: Rect | undefined): Rect | undefined {
  const list = rectOf(target("values"));
  if (rect === undefined || list === undefined) return undefined;
  const top = Math.max(rect.top, list.top);
  const height = Math.min(rect.top + rect.height, list.top + list.height) - top;
  return height > 0 ? { ...rect, top, height } : undefined;
}

/** The row of the list named `text`. */
const row = (text: string) => [...document.querySelectorAll<HTMLElement>('[data-tour="values"] li[data-row]')].find((each) => each.querySelector("a")?.title === text);

function tick(within: Element | undefined): HTMLInputElement | undefined {
  const box = within?.querySelector('input[type="checkbox"]');
  return box instanceof HTMLInputElement ? box : undefined;
}

/** The button whose text is `text`, inside `within`. */
const buttonIn = (within: string, text: string) => [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find((button) => button.textContent?.trim() === text);

const inDialog = (text: string) => buttonIn("dialog[open]", text);

const openChoices = ".choices-card:popover-open";
const choicesCard = () => element(openChoices);

function choice(label: string): HTMLInputElement | undefined {
  const named = [...(choicesCard()?.querySelectorAll("label") ?? [])].find((each) => each.textContent?.trim() === label);
  return tick(named);
}

const saveButton = () => buttonIn(openChoices, "Save for this project");

const typeOption = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent?.trim() === label);

const page = () => element('#page-1 [role="application"]');

/** Clicks `on`. What it opens stays open as a person presses Next or Pause, and as the demo closes it goes with it. */
function press(on: HTMLElement) {
  if (on instanceof HTMLButtonElement && on.popoverTargetElement instanceof HTMLElement) on.popoverTargetElement.popover = "manual";
  on.click();
}

/** What `find` gives, once it takes a press: a control is off for a moment while the app works, and a press on it is lost. */
const taking = (find: () => HTMLElement | undefined) => () => {
  const found = find();
  return found?.matches(':disabled, [aria-disabled="true"]') ? undefined : found;
};

/** Clicks what `find` gives, once it takes a press, after the pointer has gone to it. */
async function clickOn(hands: Hands, find: () => HTMLElement | undefined) {
  await hands.until(find);
  await hands.goTo(() => rectOf(find()));
  const found = await hands.until(taking(find));
  // Looked up again: what was there may have been drawn anew meanwhile.
  await hands.press(() => press(taking(find)() ?? found));
}

/** Sends `type` of a mouse's primary button at `at` to `on`. */
function pointer(on: HTMLElement, type: "pointerdown" | "pointermove" | "pointerup", at: Point) {
  on.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 1, pointerType: "mouse", isPrimary: true }),
  );
}

/** Clicks the letter at `place`. */
async function clickLetter(hands: Hands, place: Box | undefined) {
  const at = () => middleOf(onLetter(place));
  await hands.goTo(() => onLetter(place));
  const [on, there] = [await hands.until(page), await hands.until(at)];
  await hands.press(() => clickPage(page() ?? on, at() ?? there));
}

/** Clicks the letter's page, `on`, at `at`. */
function clickPage(on: HTMLElement, at: Point) {
  pointer(on, "pointerdown", at);
  pointer(on, "pointerup", at);
}

/** Lets go of the value selected or pointed at on the letter, as a click beside it does. */
async function letGo(hands: Hands) {
  const [on, at] = [await hands.until(page), await hands.until(() => middleOf(onLetter(blank)))];
  pointer(on, "pointermove", at);
  clickPage(on, at);
}

/** Drags the mouse on what `find` gives from `from` to `to`, the pointer moving with it a step at a time. */
async function drag(hands: Hands, find: () => HTMLElement | undefined, from: Point, to: Point) {
  const steps = 12;
  await hands.pointTo(() => from);
  // Looked up at each move: it may be drawn anew meanwhile.
  const send = async (type: Parameters<typeof pointer>[1], at: Point) => pointer(await hands.until(find), type, at);
  const on = await hands.until(find);
  await hands.press(() => pointer(find() ?? on, "pointerdown", from));
  for (let step = 1; step <= steps; step++) {
    const at = { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps };
    await send("pointermove", at);
    await hands.pointTo(() => at, true);
  }
  await send("pointerup", to);
}

const personOption = () => typeOption("Person");

/** Drags across the client's name until the type picker opens: a drag selects nothing until the page's text has come. */
async function selectName(hands: Hands) {
  for (let tries = 0; tries < 10; tries++) {
    const name = await hands.until(() => onLetter(clientName));
    const middle = name.top + name.height / 2;
    await drag(hands, page, { x: name.left + 2, y: middle }, { x: name.left + name.width - 2, y: middle });
    // Not cut short by Next, so a press during the step never spends the tries before the text has come.
    await new Promise((settled) => setTimeout(settled, 400));
    if (personOption() !== undefined) return;
  }
  throw new TourStopped();
}

const patternsButton = () => target("patterns");

/** Opens the card of what Auto looks for, ticks the United Kingdom in it, and saves it for the project. */
async function chooseCountry(hands: Hands) {
  await clickOn(hands, patternsButton);
  await clickOn(hands, () => choice("United Kingdom"));
  await clickOn(hands, saveButton);
  await hands.until(() => (choicesCard() === undefined ? true : undefined));
}

/** Presses Run Auto and waits for the run's findings on the document `of`, which `arrived` shows. */
async function runAuto(hands: Hands, of: "letter" | "invoice", arrived: () => unknown) {
  await clickOn(hands, () => target("auto"));
  await hands.until(() => {
    const demo = hands.demo();
    return demo !== undefined && !demo.isRunning(demo[of]) && arrived() !== undefined ? true : undefined;
  });
}

/** Where the card of what Auto looks for will open: from its button's start, or up to its end where that leaves the window. */
function cardZone(): Rect | undefined {
  const button = rectOf(patternsButton());
  const width = 640;
  return button && { left: button.left + width <= innerWidth ? button.left : button.left + button.width - width, top: button.top, width, height: 400 };
}

/**
 * A still copy of the workbench over it, so that nothing is seen of the documents going and coming
 * back; gives what takes it away. It has no name, id or place the page or the tour could take for the real one.
 */
function holdStill(): () => void {
  const shown = target("bar")?.closest("[inert]");
  const still = document.createElement("div");
  still.setAttribute("aria-hidden", "true");
  still.className = "pointer-events-none fixed inset-0 z-[60] overflow-hidden bg-paper";
  if (shown) {
    still.append(shown.cloneNode(true));
    const real = [...shown.querySelectorAll("*")];
    for (const [at, copy] of [...still.querySelectorAll("*")].slice(1).entries()) {
      for (const name of ["id", "name", "data-tour", "data-row"]) copy.removeAttribute(name);
      const of = real[at];
      if (copy instanceof HTMLCanvasElement && of instanceof HTMLCanvasElement && of.width > 0) copy.getContext("2d")?.drawImage(of, 0, 0);
    }
    document.body.append(still);
    // Only what is in the page scrolls.
    for (const [at, copy] of [...still.querySelectorAll("*")].slice(1).entries()) copy.scrollTop = real[at]?.scrollTop ?? 0;
  }
  return () => still.remove();
}

/** Puts the demo back to before Auto ran, seen as one change. */
async function backToAuto(hands: Hands) {
  const letGoOfStill = holdStill();
  try {
    await hands.resetDemo();
    await hands.until(() => element("#page-1 canvas"));
  } finally {
    letGoOfStill();
  }
}

/** Undoes the last `steps` of the document. */
const undo = (of: "letter" | "invoice", steps: number) => async (hands: Hands) => {
  const demo = await hands.until(hands.demo);
  // Refused for a moment while the app works.
  for (let step = 0; step < steps; step++) await hands.until(() => (demo.session.history.undo(demo[of]).ok ? true : undefined));
};

// The merge the tour makes: a Concatenate merge, from the card the pill's button opens where there is a choice.
const mergeCard = '[role="dialog"][aria-label="Merge"]';
const concatenate = () => element(`${mergeCard} [data-way="values"]`);

/** Where the card of the ways to merge can open, at its furthest left: over the pages' foot, beside the zoom controls. */
function mergeZone(): Rect | undefined {
  const pane = rectOf(element("main"));
  const [width, controls] = [336, 220];
  return pane && { ...pane, left: pane.left + (pane.width - controls - width) / 2, width };
}

const mergedAddress = `${street} ${town} ${postcode}`;
const rowMenu = () => element('[role="menu"][aria-label^="More for"]:popover-open');

/** Merges the three parts of the address into one value, which leaves the text between them readable. */
async function mergeAddress(hands: Hands) {
  (await hands.until(() => row(street))).scrollIntoView({ block: "center" });
  await hands.wait(200);
  await clickOn(hands, () => element('button[aria-haspopup="menu"]', row(street)));
  await clickOn(hands, () => [...(rowMenu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])].find((item) => item.textContent?.trim() === "Merge with…"));
  await clickLetter(hands, townValue);
  await clickLetter(hands, postcodeValue);
  await clickOn(hands, () => buttonIn(mergeCard, "Merge…"));
  await hands.until(concatenate);
  await hands.wait(700);
  await clickOn(hands, concatenate);
  await hands.until(() => row(mergedAddress));
}

const endEdge = () => element('[role="slider"][aria-label^="End "]');

/** Selects the client's phone number on the letter and drags its end edge over the extension that Auto left out. */
async function widenPhone(hands: Hands) {
  await clickLetter(hands, phoneValue);
  const from = await hands.until(() => middleOf(rectOf(endEdge())));
  await drag(hands, endEdge, from, await hands.until(() => middleOf(onLetter(extensionEnd))));
  await hands.until(() => row(wholePhone));
}

/** Waits for the eye to show the cleaned pages, or the original ones. */
const eyeIs = (hands: Hands, on: boolean) => hands.until(() => (target("eye")?.getAttribute("aria-pressed") === String(on) ? true : undefined));

/** Shows the original pages again, with the switch back at Redact. */
async function originalPages(hands: Hands) {
  press(await hands.until(() => target("eye")));
  await eyeIs(hands, false);
  press(await hands.until(() => target("redact")));
}

/** The approval dialog's Approve, once the file is made and checked. */
const readyApprove = taking(() => inDialog("Approve"));

/** Opens the approval's dialog and goes to its Approve, once that can be pressed. */
async function openApproval(hands: Hands) {
  await clickOn(hands, () => target("approve"));
  await hands.until(() => inDialog("Approve"));
  hands.raise();
  await hands.until(readyApprove);
  await hands.goTo(() => rectOf(inDialog("Approve")));
  await hands.wait(1400);
}

/** The document's button in the list of documents. */
const documentButton = (file: string) => [...document.querySelectorAll<HTMLButtonElement>('[data-tour="documents"] button')].find((button) => button.textContent?.startsWith(file));

const hideAll = () => buttonIn("#proposal-gate", "Hide all");

/** Presses the gate's Hide all, and waits for its questions to go. */
async function hideInvoiceValues(hands: Hands) {
  await hands.wait(1000);
  await clickOn(hands, hideAll);
  await hands.until(() => (hideAll() === undefined ? true : undefined));
}

export const tourSteps: readonly TourStep[] = [
  {
    text: "A project keeps documents that belong together, like this letter and its invoice.",
    lit: lit("documents"),
    side: "right",
    prepare: async (hands) => {
      await hands.makeDemo();
      await hands.until(hands.demo);
      await hands.until(patternsButton);
    },
  },
  {
    text: "Each document starts at Auto, which automatically finds sensitive data. Choose the Auto settings that suit you, then Run Auto.",
    lit: () => {
      const band = rectOf(target("phase"));
      return band && around(rectOf(target("bar")), band);
    },
    // Under the band, at its first phase.
    beside: () => {
      const [first, band] = [phase(0)(), rectOf(target("phase"))];
      return first && band && { ...first, top: band.top, height: band.height };
    },
    side: "below",
    clearOf: cardZone,
    act: async (hands) => {
      await chooseCountry(hands);
      await runAuto(hands, "letter", () => row(clientPhone) && row(street));
    },
    back: backToAuto,
  },
  {
    text: "Now you review. Untick what should stay, like the firm's own email and phone.",
    lit: () => around(rectOf(row(firmEmail)), rectOf(row(firmPhone))),
    also: () => [phase(1)()],
    side: "left",
    act: async (hands) => {
      for (const text of [firmEmail, firmPhone]) {
        await clickOn(hands, () => tick(row(text)));
      }
    },
    back: undo("letter", 2),
  },
  {
    text: "Auto missed a name? Drag across it, then choose what it is.",
    // The type picker is lit with the name once it opens below it, so the text stands above.
    lit: () => around(onLetter(clientName), rectOf(element('[role="listbox"]')?.parentElement ?? undefined)),
    also: () => [phase(1)()],
    beside: () => onLetter(clientName),
    side: "above",
    act: async (hands) => {
      await selectName(hands);
      await hands.wait(700);
      await clickOn(hands, personOption);
      await hands.until(() => row("Amara Okafor"));
      await letGo(hands);
    },
    back: undo("letter", 1),
  },
  {
    text: "Edit what Auto found. Join an address split across boxes with Merge with… in its ⋯ menu. Drag an edge to hide more, or less.",
    lit: () => onLetter(addressLine),
    also: () => [
      phase(1)(),
      // The phone number's turn comes once the address is one value.
      ...(row(mergedAddress) === undefined ? [] : [onLetter(phoneLine), inList(rectOf(row(clientPhone) ?? row(wholePhone)))]),
      inList(around(...[street, town, postcode, mergedAddress].map((text) => rectOf(row(text))))),
      rectOf(rowMenu()),
      around(...[...document.querySelectorAll(`${mergeCard} > *`)].map(rectOf)),
    ],
    side: "left",
    clearOf: mergeZone,
    act: async (hands) => {
      await mergeAddress(hands);
      await widenPhone(hands);
      await letGo(hands);
    },
    back: undo("letter", 2),
  },
  {
    text: "See the result: blacked out, or swapped for stand-ins like PERSON_1.",
    lit: () => around(rectOf(target("output")), rectOf(target("eye"))),
    also: () => [phase(1)()],
    side: "below",
    act: async (hands) => {
      await clickOn(hands, () => target("eye"));
      await eyeIs(hands, true);
      await hands.wait(1200);
      await clickOn(hands, () => target("pseudonymise"));
    },
    back: originalPages,
    finish: originalPages,
  },
  {
    text: "Approve when it looks right. This version is kept as it is.",
    // Approve until the approval lands; then the approved document's Download.
    lit: () => rectOf(target("approve") ?? target("download")),
    also: () => [phase(2)()],
    side: "belowStart",
    // An approval can't be taken back, so each pass stops at the dialog's Approve, and Next presses it.
    act: openApproval,
    back: async (hands) => {
      (await hands.until(() => inDialog("Cancel"))).click();
      await hands.until(() => (inDialog("Cancel") === undefined ? true : undefined));
      hands.raise();
    },
    finish: async (hands) => {
      (await hands.until(readyApprove)).click();
      await hands.until(() => target("download"));
      hands.raise();
    },
  },
  {
    text: "The invoice has the same name and address. After Auto, it asks if you want them hidden there too.",
    lit: lit("values"),
    side: "leftTop",
    act: async (hands) => {
      const [, invoice] = demoFiles;
      await clickOn(hands, () => documentButton(invoice.name));
      await runAuto(hands, "invoice", hideAll);
      await hideInvoiceValues(hands);
    },
    // Opening the invoice and its run show once; then only its answer.
    back: undo("invoice", 1),
    again: hideInvoiceValues,
  },
  {
    text: "Download the cleaned letter. To change it later, start a new version.",
    lit: lit("download"),
    also: () => [rectOf(target("new-version"))],
    side: "below",
    prepare: async (hands) => {
      const [letter] = demoFiles;
      press(await hands.until(taking(() => documentButton(letter.name))));
    },
  },
];
