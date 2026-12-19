import type { EngineError } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentId } from "../engine/model/project";

// The tour's script (docs/designs/walkthrough.md, section 3): what each step points at, its
// caption, and what it does there, through the app's own controls as a person would use them.

/** A point on the screen, in CSS pixels from the window's top left. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Why a step could not be done, which stops the tour: what it waits for never came, the demo project
 * could not be made, or the engine refused, with its error.
 */
export class TourStopped extends Error {
  constructor(
    readonly why: "not-found" | "no-demo" | "refused",
    readonly refusal?: EngineError,
  ) {
    super(why);
  }
}

/** What a step can reach. */
export interface Hands {
  /** Makes the demo project of the demo letter and opens it. */
  readonly makeDemo: () => Promise<void>;
  /** The open demo project's Session and its letter, once it is open and its letter joined. */
  readonly demo: () => { readonly session: Session; readonly letter: DocumentId } | undefined;
  /** Waits `ms` of time while the tour is not paused; ends early after Next. Throws once the tour has ended. */
  readonly wait: (ms: number) => Promise<void>;
  /** What `find` gives, once it gives something; the tour fails when it gives nothing for long. */
  readonly until: <T>(find: () => T | undefined) => Promise<T>;
  /** Moves the pointer to `at` and waits for it to arrive. */
  readonly pointTo: (at: () => Point | undefined) => Promise<void>;
  /** Puts the tour's pointer and controls back over what the step opened, such as a popover or a dialog. */
  readonly raise: () => void;
}

interface TourStep {
  readonly caption: string;
  /** Where the pointer goes; undefined while that is not on the screen. */
  readonly at: () => Point | undefined;
  /** What the tour does there, once the pointer has arrived. */
  readonly act?: (hands: Hands) => Promise<void>;
}

/** The caption shown with Finish once every step has run. */
export const endCaption = "That's it. The demo is deleted.";

/** The demo letter, as the app's built files serve it (tests/oracle/make_fixtures.py, DEMO_LETTER). */
export const demoLetter = { name: "demo-letter.pdf", address: "/demo-letter.pdf" } as const;

export const demoName = "Demo project";

// Places on the demo letter, in PDF points from the page's top left: the client's name, which the
// tour marks, and the end of the client's phone number, whose edge it moves over the extension.
const clientName = { x: 101.3, y: 138 };
const clientNameText = "Amara Okafor";
const clientPhone = "+44 20 7946 0123";
const firmEmail = "office@example.org";
const firmPhone = "+44 161 496 0000";
// The extension the end edge is moved over, a letter a press, and the most presses it may take.
const extension = "ext. 214";
const mostPresses = 12;

const element = (selector: string, within: ParentNode = document): HTMLElement | undefined => within.querySelector<HTMLElement>(selector) ?? undefined;

const tick = (within: Element | undefined) => within?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? undefined;
const target = (name: string) => element(`[data-tour="${name}"]`);

/** A shown element's middle, or with `top` a point under its top edge, as for a panel. */
function middleOf(shown: Element | undefined, top = false): Point | undefined {
  const box = shown?.getBoundingClientRect();
  if (box === undefined || box.width === 0) return undefined;
  return { x: box.left + box.width / 2, y: top ? box.top + Math.min(48, box.height / 2) : box.top + box.height / 2 };
}

const at = (name: string, top = false) => () => middleOf(target(name), top);

/** A place on the letter's page, in points, on the screen. */
function onLetter(place: Point): Point | undefined {
  const frame = element("#page-1");
  const pointsWide = Number(frame?.dataset.pointsWide);
  const box = frame?.getBoundingClientRect();
  if (box === undefined || !(pointsWide > 0)) return undefined;
  const scale = box.width / pointsWide;
  return { x: box.left + place.x * scale, y: box.top + place.y * scale };
}

const row = (text: string) => element(`[data-tour="findings"] li[data-text="${text}"]`);

const inDialog = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("dialog[open] button")].find((button) => button.textContent?.trim() === name);

const patternsPopover = () => element(".patterns-popover:popover-open");

function choice(label: string): HTMLInputElement | undefined {
  const named = [...(patternsPopover()?.querySelectorAll("label") ?? [])].find((each) => each.textContent?.includes(label));
  const box = named === undefined ? null : document.getElementById(named.htmlFor);
  return box instanceof HTMLInputElement ? box : undefined;
}

const saveButton = () => [...(patternsPopover()?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Save");

const typeOption = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent?.trim() === label);

function press(on: HTMLElement, key: string, held: { readonly shift?: boolean } = {}) {
  for (const type of ["keydown", "keyup"]) on.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, shiftKey: held.shift === true }));
}

/** Presses each key in turn on what `on` gives, a moment apart, so the selection is seen to move. */
async function presses(hands: Hands, on: () => HTMLElement | undefined, keys: readonly (readonly [key: string, held?: { readonly shift?: boolean }])[]) {
  for (const [key, held] of keys) {
    press(await hands.until(on), key, held);
    await hands.wait(250);
  }
}

const page = () => element('#page-1 [role="application"]');

/** The text selected on the letter's page, as its live region tells a screen reader; "" for none. */
const selected = () => element('#page-1 [aria-live="polite"]')?.textContent?.replace(/^Selected: /, "") ?? "";

async function clickOn(hands: Hands, find: () => HTMLElement | undefined) {
  const found = await hands.until(find);
  await hands.pointTo(() => middleOf(found));
  found.click();
}

/**
 * Opens the patterns popover, unless it is open, and ticks the United Kingdom in it. A press on the
 * tour's pill closes the popover, as any click outside it does, so the Save step opens it again.
 */
async function pickCountry(hands: Hands) {
  if (patternsPopover() === undefined) {
    (await hands.until(() => target("patterns"))).click();
    hands.raise();
    await hands.wait(600);
  }
  const uk = await hands.until(() => choice("United Kingdom"));
  await hands.pointTo(() => middleOf(uk));
  if (!uk.checked) uk.click();
}

export const tourSteps: readonly TourStep[] = [
  { caption: "A project groups related documents.", at: at("projects") },
  {
    caption: "Hide a name once: hidden in all.",
    at: at("projects"),
    act: async (hands) => {
      await hands.wait(2500);
      await hands.makeDemo();
    },
  },
  { caption: "This is your demo project.", at: at("documents", true), act: async (hands) => void (await hands.until(hands.demo)) },
  {
    caption: "Select a name to hide it.",
    at: () => onLetter(clientName),
    act: async (hands) => {
      // The first word on the page, once the page's text has come: the first press selects it.
      await hands.until(() => {
        if (selected() !== "") return true;
        const on = page();
        if (on !== undefined) press(on, "ArrowRight");
        return undefined;
      });
      // Down to the greeting, along to the first name, then a letter at a time over the surname.
      const surname = Array.from(clientNameText.slice(clientNameText.indexOf(" ")), () => ["ArrowRight", { shift: true }] as const);
      await presses(hands, page, [["ArrowDown"], ["ArrowDown"], ["ArrowRight"], ...surname]);
      await hands.until(() => (selected() === clientNameText ? true : undefined));
      await presses(hands, page, [["Enter"]]);
    },
  },
  { caption: "Say what it is.", at: () => middleOf(typeOption("Person")), act: (hands) => clickOn(hands, () => typeOption("Person")) },
  { caption: "Your marks are listed here.", at: at("marks", true) },
  { caption: "Pick the countries to look for.", at: at("patterns"), act: pickCountry },
  {
    caption: "Save them for this project.",
    // The chip, while the popover a press on the pill closed is not yet open again.
    at: () => middleOf(saveButton()) ?? middleOf(target("patterns")),
    act: async (hands) => {
      await pickCountry(hands);
      await clickOn(hands, saveButton);
    },
  },
  {
    caption: "Auto finds the rest.",
    at: at("auto"),
    act: async (hands) => {
      const demo = await hands.until(hands.demo);
      // The demo looks for patterns alone, whatever the settings say, and never asks about the model.
      const ran = await demo.session.detection.run(demo.letter, undefined, { patternsOnly: true });
      if (!ran.ok) throw new TourStopped("refused", ran.error);
      await hands.until(() => {
        const accept = target("accept");
        return accept instanceof HTMLButtonElement && !accept.disabled ? accept : undefined;
      });
    },
  },
  { caption: "Download our ML model to detect more.", at: at("auto") },
  {
    caption: "Untick what should stay.",
    at: () => middleOf(row(firmEmail)),
    act: async (hands) => {
      for (const text of [firmEmail, firmPhone]) {
        const box = await hands.until(() => tick(row(text)));
        await hands.pointTo(() => middleOf(box));
        if (box.checked) box.click();
        await hands.wait(500);
      }
    },
  },
  {
    caption: "Drag an edge to fix one.",
    at: () => middleOf(row(clientPhone)),
    act: async (hands) => {
      (await hands.until(() => row(clientPhone)?.querySelector<HTMLElement>("a, button") ?? undefined)).click();
      const end = () => element('[role="slider"][aria-label^="End "]');
      await hands.pointTo(() => middleOf(end()));
      for (let pressed = 0; !(await hands.until(end)).getAttribute("aria-valuetext")?.endsWith(extension); pressed++) {
        if (pressed === mostPresses) throw new TourStopped("not-found");
        await presses(hands, end, [["ArrowRight"]]);
      }
    },
  },
  {
    caption: "Accept to mark them.",
    at: at("accept"),
    act: async (hands) => {
      (await hands.until(() => target("accept"))).click();
      hands.raise();
      await hands.wait(700);
      await clickOn(hands, () => inDialog("Accept"));
      await hands.until(() => target("marks"));
    },
  },
  { caption: "Redact removes them for good.", at: at("eye"), act: async (hands) => (await hands.until(() => target("eye"))).click() },
  { caption: "Or swap them for stand-ins.", at: at("pseudonymise"), act: async (hands) => (await hands.until(() => target("pseudonymise"))).click() },
  {
    caption: "Approve when it's right.",
    at: at("approve"),
    act: async (hands) => {
      (await hands.until(() => target("approve"))).click();
      // An approval that removed hidden carriers asks first.
      await hands.wait(1200);
      const agree = inDialog("Approve");
      if (agree !== undefined) {
        hands.raise();
        await clickOn(hands, () => agree);
      }
    },
  },
  { caption: "Download saves the cleaned file.", at: at("download") },
];
