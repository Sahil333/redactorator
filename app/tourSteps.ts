import type { Session } from "../engine/api/facade";
import { pointBox, type Box } from "../engine/model/geometry";
import type { DocumentId } from "../engine/model/project";

// The tour's script (docs/designs/walkthrough.md, section 3): what each step lights, its text,
// where the text sits, and what the step does there, through the app's own controls as a person
// would use them: clicks, and real drags of the mouse.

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

/** What a step can reach. */
export interface Hands {
  /** Makes the demo project of the demo letter and opens it. */
  readonly makeDemo: () => Promise<void>;
  /** The open demo project's Session and its letter, once it is open and its letter joined. */
  readonly demo: () => { readonly session: Session; readonly letter: DocumentId } | undefined;
  /** Waits `ms`, or less once Next is pressed. Throws once the tour has ended. */
  readonly wait: (ms: number) => Promise<void>;
  /** What `find` gives, once it gives something; the tour stops when it gives nothing for long. */
  readonly until: <T>(find: () => T | undefined) => Promise<T>;
  /** Shows the pointer at `at` and waits for it to arrive, gliding there, or with `quick` in a moment, as within a drag. */
  readonly pointTo: (at: () => Point | undefined, quick?: boolean) => Promise<void>;
  /** Puts the tour's text and pointer back over what the step opened, such as a popover or a dialog. */
  readonly raise: () => void;
}

/** Where a step's text sits beside what it lights. */
export type Side = "below" | "above" | "left";

interface TourStep {
  readonly text: string;
  /** What the step lights, on the screen; undefined while it is not there. */
  readonly lit: () => Rect | undefined;
  /** What the text stands beside, when not all that is lit: what is lit can grow while the step acts. */
  readonly beside?: () => Rect | undefined;
  readonly side: Side;
  /** What must be done before the step can light anything, such as opening the demo project. */
  readonly prepare?: (hands: Hands) => Promise<void>;
  /** What the step does, once its text shows. */
  readonly act?: (hands: Hands) => Promise<void>;
}

/** The text shown with Finish once every step has run. */
export const endText = "That's it. The demo is deleted when you finish. Take the tour again from your account menu.";

/** The demo letter, as the app's built files serve it (tests/oracle/make_fixtures.py, DEMO_LETTER). */
export const demoLetter = { name: "demo-letter.pdf", address: "/demo-letter.pdf" } as const;

export const demoName = "Demo project";

// Places on the demo letter in PDF points: the client's name, which the tour selects, and the
// client's phone number with its extension, whose end edge it drags to the extension's last letter.
const clientName = pointBox(101.3, 131, 176, 145);
const clientPhoneLine = pointBox(146.7, 228, 289.9, 242);
const extensionEnd = pointBox(286.5, 235, 286.5, 235);
const clientPhone = "+44 20 7946 0123";
const firmEmail = "office@example.org";
const firmPhone = "+44 161 496 0000";
const extension = "ext. 214";

const element = (selector: string, within: ParentNode = document): HTMLElement | undefined => within.querySelector<HTMLElement>(selector) ?? undefined;
const target = (name: string) => element(`[data-tour="${name}"]`);

/** A shown element's box on the screen. */
function rectOf(shown: Element | undefined): Rect | undefined {
  const box = shown?.getBoundingClientRect();
  return box === undefined || box.width === 0 ? undefined : { left: box.left, top: box.top, width: box.width, height: box.height };
}

/** The box around `first` and whichever of `more` are shown. */
const aroundShown = (first: Rect | undefined, ...more: readonly (Rect | undefined)[]): Rect | undefined =>
  first && around(first, ...more.filter((rect) => rect !== undefined));

/** The box around every one of `rects`, once each is shown. */
function around(...rects: readonly (Rect | undefined)[]): Rect | undefined {
  let edges = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const rect of rects) {
    if (rect === undefined) return undefined;
    edges = { left: Math.min(edges.left, rect.left), top: Math.min(edges.top, rect.top), right: Math.max(edges.right, rect.left + rect.width), bottom: Math.max(edges.bottom, rect.top + rect.height) };
  }
  return rects.length === 0 ? undefined : { left: edges.left, top: edges.top, width: edges.right - edges.left, height: edges.bottom - edges.top };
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

const row = (text: string) => element(`[data-tour="findings"] li[data-text="${text}"]`);

function tick(within: Element | undefined): HTMLInputElement | undefined {
  const box = within?.querySelector('input[type="checkbox"]');
  return box instanceof HTMLInputElement ? box : undefined;
}

/** The button inside the open modal dialog named `name`. */
const inDialog = (name: string) =>
  [...document.querySelectorAll("dialog[open] button")].find((button): button is HTMLButtonElement => button instanceof HTMLButtonElement && button.textContent?.trim() === name);

const patternsPopover = () => element(".patterns-popover:popover-open");

function choice(label: string): HTMLInputElement | undefined {
  const named = [...(patternsPopover()?.querySelectorAll("label") ?? [])].find((each) => each.textContent?.includes(label));
  const box = named === undefined ? null : document.getElementById(named.htmlFor);
  return box instanceof HTMLInputElement ? box : undefined;
}

const saveButton = () => [...(patternsPopover()?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Save");

// By the type's name alone: an option also holds "Only here" (docs/designs/phased-workbench.md, section 11).
const typeOption = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.querySelector("[data-type-name]")?.textContent?.trim() === label);

const page = () => element('#page-1 [role="application"]');

/** Clicks what `find` gives, once it is there, after the pointer has gone to it. */
async function clickOn(hands: Hands, find: () => HTMLElement | undefined) {
  const found = await hands.until(find);
  await hands.pointTo(() => middleOf(rectOf(found)));
  found.click();
}

/** Sends `type` of a mouse's primary button at `at` to `on`. */
function pointer(on: HTMLElement, type: "pointerdown" | "pointermove" | "pointerup", at: Point) {
  on.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 1, pointerType: "mouse", isPrimary: true }),
  );
}

/** Drags the mouse on `on` from `from` to `to`, the pointer moving with it a step at a time. */
async function drag(hands: Hands, on: HTMLElement, from: Point, to: Point) {
  const steps = 12;
  await hands.pointTo(() => from);
  pointer(on, "pointerdown", from);
  for (let step = 1; step <= steps; step++) {
    const at = { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps };
    pointer(on, "pointermove", at);
    await hands.pointTo(() => at, true);
  }
  pointer(on, "pointerup", to);
}

/** Drags across the client's name until the type picker opens: a drag selects nothing until the page's text has come. */
async function selectName(hands: Hands) {
  for (let tries = 0; tries < 10; tries++) {
    const name = await hands.until(() => onLetter(clientName));
    const middle = name.top + name.height / 2;
    await drag(hands, await hands.until(page), { x: name.left + 2, y: middle }, { x: name.left + name.width - 2, y: middle });
    // Not cut short by Next, so a press during the step never spends the tries before the text has come.
    await new Promise((settled) => setTimeout(settled, 400));
    if (typeOption("Person") !== undefined) return;
  }
  throw new TourStopped();
}

/** Opens the patterns popover, unless a press on the tour's Next left it open, and ticks the United Kingdom in it. */
async function pickCountry(hands: Hands) {
  if (patternsPopover() === undefined) {
    await clickOn(hands, () => target("patterns"));
    hands.raise();
    await hands.wait(500);
  }
  const uk = await hands.until(() => choice("United Kingdom"));
  await hands.pointTo(() => middleOf(rectOf(uk)));
  if (!uk.checked) uk.click();
  await hands.wait(400);
}

export const tourSteps: readonly TourStep[] = [
  { text: "A project groups related documents. Hide a name in one, and the others ask about it.", lit: lit("projects"), side: "below" },
  {
    text: "With Select text, drag across a name, then choose what it is.",
    // The type picker is lit with the name once it opens below it, so the text stands above.
    lit: () => aroundShown(onLetter(clientName), rectOf(element('[role="listbox"]')?.parentElement ?? undefined)),
    beside: () => onLetter(clientName),
    side: "above",
    prepare: async (hands) => {
      await hands.makeDemo();
      await hands.until(hands.demo);
    },
    act: async (hands) => {
      await selectName(hands);
      await hands.wait(500);
      await clickOn(hands, () => typeOption("Person"));
    },
  },
  { text: "Every value you hide is listed here.", lit: lit("marks"), side: "left" },
  {
    text: "Tell Auto which countries' ID numbers to look for.",
    lit: lit("patterns"),
    side: "left",
    act: async (hands) => {
      await pickCountry(hands);
      await clickOn(hands, saveButton);
    },
  },
  {
    text: "Auto finds emails, phone and ID numbers. Download our AI model to find names too.",
    lit: lit("auto"),
    side: "below",
    act: async (hands) => {
      const demo = await hands.until(hands.demo);
      await hands.pointTo(() => middleOf(rectOf(target("auto"))));
      // The demo looks for patterns alone, whatever the settings say, and never asks about the model.
      const ran = await demo.session.detection.run(demo.letter, undefined, { patternsOnly: true });
      if (!ran.ok) throw new TourStopped();
      await hands.until(() => {
        const accept = target("accept");
        return accept instanceof HTMLButtonElement && !accept.disabled ? accept : undefined;
      });
    },
  },
  {
    text: "Untick anything that should stay, like the firm's own email and phone.",
    lit: () => around(rectOf(row(firmEmail)), rectOf(row(firmPhone))),
    side: "left",
    act: async (hands) => {
      for (const text of [firmEmail, firmPhone]) {
        const box = await hands.until(() => tick(row(text)));
        await hands.pointTo(() => middleOf(rectOf(box)));
        if (box.checked) box.click();
        await hands.wait(400);
      }
    },
  },
  {
    text: "Drag the edges to adjust the findings.",
    lit: () => onLetter(clientPhoneLine),
    side: "below",
    act: async (hands) => {
      await clickOn(hands, () => row(clientPhone)?.querySelector("a") ?? undefined);
      const end = await hands.until(() => element('[role="slider"][aria-label^="End "]'));
      const from = await hands.until(() => middleOf(rectOf(end)));
      const to = await hands.until(() => middleOf(onLetter(extensionEnd)));
      await drag(hands, end, from, to);
      await hands.until(() => (end.getAttribute("aria-valuetext")?.endsWith(extension) === true ? true : undefined));
    },
  },
  {
    text: "Accept turns the ticked findings into marks.",
    // Once Accept has gone, the marks it made are lit, and the text stays beside where it was.
    lit: () => rectOf(target("accept")) ?? rectOf(target("marks")),
    beside: lit("accept"),
    side: "above",
    act: async (hands) => {
      await clickOn(hands, () => target("accept"));
      hands.raise();
      await hands.wait(600);
      await clickOn(hands, () => inDialog("Accept"));
      await hands.until(() => (target("accept") === undefined ? true : undefined));
    },
  },
  {
    text: "Redact removes them for good. Pseudonymise swaps each for a stand-in, like PERSON_1.",
    lit: () => around(rectOf(target("output")), rectOf(target("eye"))),
    side: "below",
    act: async (hands) => {
      await clickOn(hands, () => target("eye"));
      await hands.wait(1200);
      await clickOn(hands, () => target("pseudonymise"));
    },
  },
  {
    text: "Approve when you're done: the project's other documents then ask whether to hide these values. Download saves the cleaned file.",
    // Approve until the approval lands; then the approved document's Download (docs/designs/phased-workbench.md, section 11).
    lit: () => aroundShown(rectOf(target("approve")) ?? rectOf(target("download")), rectOf(target("download"))),
    side: "below",
    act: async (hands) => {
      await clickOn(hands, () => target("approve"));
      // The approval's dialog always comes, and its Approve works once the file is made and checked.
      const agree = await hands.until(() => inDialog("Approve"));
      hands.raise();
      await hands.until(() => (agree.getAttribute("aria-disabled") === "true" ? undefined : true));
      await clickOn(hands, () => agree);
      await hands.until(() => (target("approve") === undefined ? true : undefined));
    },
  },
];
