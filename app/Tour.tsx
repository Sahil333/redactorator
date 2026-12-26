import { createContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type Ref } from "react";
import { AskDialog } from "./AskDialog";
import { endText, tourSteps, TourStopped, type Hands, type Point, type Rect, type Side } from "./tourSteps";

// The tour of the workbench (docs/designs/walkthrough.md): its offer, and its player, which runs
// the script of tourSteps.ts on a demo project. Each step lights what it is about, with the rest
// dimmed, and its text stands still in a callout beside it, with Next and Leave; the pointer shows
// only while the step clicks or drags. Nothing moves on by itself. The step in view is the
// player's own state, so a step re-renders the player alone.

/** Starts the tour from its first step; undefined outside the app. */
export const TourStart = createContext<(() => void) | undefined>(undefined);

/** How a tour ended: Finish, Leave, or a step that could not be done. */
export type TourEnd = "finished" | "left" | "failed";

/** The offer, once, the first time the projects page shows for an account. */
export function TourOffer({ onStart, onDecline }: { readonly onStart: () => void; readonly onDecline: () => void }) {
  return (
    <AskDialog title="Take a 2-minute tour?" action="Start" decline="No thanks" onAgree={onStart} onCancel={onDecline}>
      <p>We'll use a demo project, deleted at the end.</p>
    </AskDialog>
  );
}

/** Thrown into a step once the tour has ended, so it stops where it is. */
class TourEnded extends Error {}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long the pointer takes to go to what a step clicks or starts to drag, and from one point of a drag to the next. */
const glide = 500;
const dragStep = 60;
/** How long a step waits for what it acts on before the tour stops. */
const patience = 20_000;
const calloutWidth = 320;

/** The player's controls, read by the steps' waits while they run. */
interface Control {
  /** Set by Next: the step's waits end at once, and so does the wait for Next. */
  skipping: boolean;
  ended: boolean;
}

/** The pointer: where it is, and how long it takes to get there. */
interface Aim {
  readonly at: () => Point | undefined;
  readonly ms: number;
}

type Given = Pick<Hands, "makeDemo" | "demo">;

const tick = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The steps' hands, made once: what the app gives is read from `given` as it is when used. */
function handsOf(given: { readonly current: Given }, control: Control, aim: (to: Aim) => void, raise: () => void): Hands {
  const wait = async (ms: number) => {
    for (let left = ms; left > 0 && !control.skipping; left -= 50) {
      if (control.ended) throw new TourEnded();
      await tick(Math.min(left, 50));
    }
    if (control.ended) throw new TourEnded();
  };
  const until = async <T,>(find: () => T | undefined): Promise<T> => {
    for (let waited = 0; waited < patience; waited += 100) {
      if (control.ended) throw new TourEnded();
      const found = find();
      if (found !== undefined) return found;
      await tick(100);
    }
    throw new TourStopped();
  };
  return {
    makeDemo: () => given.current.makeDemo(),
    demo: () => given.current.demo(),
    wait,
    until,
    pointTo: async (at, quick = false) => {
      await until(at);
      const ms = reducedMotion() ? 0 : quick ? dragStep : glide;
      aim({ at, ms });
      // A drag's steps take their time with less motion too, so it is still seen to grow.
      await wait(quick ? dragStep : ms);
    },
    raise,
  };
}

/** Shows `root` above what a step opened in the top layer, a popover or a dialog, keeping focus in it, or else on `fallback`. */
function raiseAbove(root: HTMLElement | null, fallback: HTMLElement | null) {
  if (root === null) return;
  // Hiding the callout takes focus out of it, so the button that had it gets it back.
  const focused = document.activeElement;
  root.hidePopover();
  root.showPopover();
  if (focused instanceof HTMLElement && root.contains(focused)) focused.focus();
  else fallback?.focus();
}

/** Ends the tour once, as `how` says. */
function endOnce(control: Control, onEnd: (end: TourEnd) => void, how: TourEnd) {
  if (control.ended) return;
  control.ended = true;
  onEnd(how);
}

/** What a step lights, and what its text stands beside. */
interface Lit {
  readonly lit: () => Rect | undefined;
  readonly beside: () => Rect | undefined;
}

const unlit: Lit = { lit: () => undefined, beside: () => undefined };

interface Play {
  readonly onStep: (index: number) => void;
  readonly onLit: (lit: Lit) => void;
  readonly aim: (to: Aim | undefined) => void;
  readonly raise: () => void;
}

/** Runs every step in turn: what it prepares, its light and text, its act, then a wait for Next. */
async function play(hands: Hands, control: Control, { onStep, onLit, aim, raise }: Play) {
  for (const [index, each] of tourSteps.entries()) {
    control.skipping = false;
    onStep(index);
    onLit(unlit);
    await each.prepare?.(hands);
    await hands.until(each.lit);
    onLit({ lit: each.lit, beside: each.beside ?? each.lit });
    raise();
    await each.act?.(hands);
    aim(undefined);
    raise();
    await hands.wait(Number.POSITIVE_INFINITY);
  }
}

/**
 * Starts the tour once the player shows: the callout shown with focus on Next, then every step,
 * then `onDone`; a step that fails calls `onFailed`. StrictMode runs this twice on mount: the
 * second run only takes back the first run's cleanup, which ends the steps' waits.
 */
function usePlay(
  control: Control,
  { root, next }: { readonly root: { readonly current: HTMLElement | null }; readonly next: { readonly current: HTMLElement | null } },
  play: (raise: () => void) => Promise<void>,
  { onDone, onFailed }: { readonly onDone: () => void; readonly onFailed: () => void },
) {
  const started = useRef(false);
  useEffect(() => {
    control.ended = false;
    const cleanup = () => void (control.ended = true);
    if (started.current) return cleanup;
    started.current = true;
    root.current?.showPopover();
    next.current?.focus();
    play(() => raiseAbove(root.current, next.current)).then(onDone, (error: unknown) => {
      if (!(error instanceof TourEnded)) onFailed();
    });
    return cleanup;
    // The tour runs once, from when the player shows.
  }, []);
}

/**
 * Calls `measure` as the page scrolls or the window changes. With `keepLast`, what it gave last
 * stays while it gives nothing, as while the approval's Approve gives way to Download;
 * without, it goes, so the light never shows an empty place. A value is only ever given for the
 * `measure` it came from, never the step's before.
 */
function useMeasured(measure: () => Rect | undefined, { keepLast = false } = {}): Rect | undefined {
  const [shown, setShown] = useState<{ readonly of: () => Rect | undefined; readonly at: Rect | undefined }>({ of: measure, at: undefined });
  useEffect(() => {
    setShown({ of: measure, at: measure() });
    const follow = setInterval(() => {
      const now = measure();
      setShown((was) => ((now === undefined && keepLast) || JSON.stringify(now) === JSON.stringify(was.at) ? was : { of: measure, at: now }));
    }, 200);
    return () => clearInterval(follow);
  }, [measure, keepLast]);
  return shown.of === measure ? shown.at : undefined;
}

/**
 * `rect`, kept across from where it first stood for `of`, so a callout beside it never slides
 * sideways, as when the button of what Auto looks for narrows after Save; it still follows the pages up and down.
 */
function usePinnedAcross(rect: Rect | undefined, of: object): Rect | undefined {
  const [pin, setPin] = useState<{ readonly of: object; readonly left: number; readonly width: number } | undefined>(undefined);
  // Set while rendering, as React's "storing information from previous renders" does, so no render shows it unpinned.
  if (rect !== undefined && pin?.of !== of) setPin({ of, left: rect.left, width: rect.width });
  return rect && pin?.of === of ? { ...rect, left: pin.left, width: pin.width } : rect;
}

/** `value` as it was at the last render, for what was made once and calls it later. */
function useLatest<T>(value: T): { readonly current: T } {
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  return latest;
}

/** What the step lights, and what its text stands beside, as they are on the screen. */
function useLight() {
  const [lit, setLit] = useState<Lit>(unlit);
  const litRect = useMeasured(lit.lit);
  const besideRect = usePinnedAcross(useMeasured(lit.beside, { keepLast: true }), lit);
  return { litRect, besideRect, setLit };
}

/** Keys from the person, not the tour's own, go to the callout alone; Escape leaves from anywhere. */
function useKeptKeys(rootRef: { readonly current: HTMLElement | null }, onEscape: { readonly current: () => void }) {
  useEffect(() => {
    const keep = (event: KeyboardEvent) => {
      if (!event.isTrusted) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onEscape.current();
      }
      if (!(event.target instanceof Node && rootRef.current?.contains(event.target))) event.stopImmediatePropagation();
    };
    addEventListener("keydown", keep, { capture: true });
    return () => removeEventListener("keydown", keep, { capture: true });
  }, [rootRef, onEscape]);
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

/** Where the callout stands beside `lit`, on `side`, kept inside the window, and where its arrow points from. */
function placed(lit: Rect, side: Side): { readonly box: CSSProperties; readonly arrow: CSSProperties } {
  const across = clamp(lit.left + lit.width / 2 - calloutWidth / 2, 16, innerWidth - calloutWidth - 16);
  const toward = lit.left + lit.width / 2 - across - 6;
  if (side === "below") return { box: { left: across, top: lit.top + lit.height + 14 }, arrow: { left: toward, top: -7, rotate: "45deg" } };
  if (side === "above") return { box: { left: across, bottom: innerHeight - lit.top + 14 }, arrow: { left: toward, bottom: -7, rotate: "225deg" } };
  const top = clamp(lit.top + lit.height / 2 - 40, 16, innerHeight - 160);
  return { box: { right: innerWidth - lit.left + 14, top }, arrow: { right: -7, top: lit.top + lit.height / 2 - top - 6, rotate: "135deg" } };
}

const dimmedWhole = <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70] bg-scrim/45" />;

/** The page dimmed, with what the step lights cut out of it and ringed; dimmed whole while a step prepares. */
function Spotlight({ lit }: { readonly lit: Rect | undefined }) {
  if (lit === undefined) return dimmedWhole;
  const { left, top, width, height } = lit;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-[70] rounded-md shadow-[0_0_0_3px_var(--color-brand),0_0_0_4000px_rgb(31_27_22/0.45)]"
      style={{ left: left - 4, top: top - 4, width: width + 8, height: height + 8 }}
    />
  );
}

const arrow = (
  <svg viewBox="0 0 26 30" className="size-full">
    <path d="M2 2 L2 24 L8 18 L12 28 L16 26 L12 17 L20 17 Z" className="fill-ink stroke-paper-raised stroke-[1.5] [stroke-linejoin:round]" />
  </svg>
);

/**
 * The pointer, while a step clicks or drags. `aimTo` moves it by writing its style, so a drag's many
 * small moves render nothing; it glides from where it was, or shows at once where it was hidden.
 */
function Pointer({ aimTo }: { readonly aimTo: { current: (to: Aim | undefined) => void } }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    aimTo.current = (to) => {
      const node = ref.current;
      const at = to?.at();
      if (node === null) return;
      const wasHidden = node.hidden;
      node.hidden = to === undefined || at === undefined;
      if (to === undefined || at === undefined) return;
      node.style.transitionDuration = wasHidden ? "0ms" : `${to.ms}ms`;
      node.style.left = `${at.x - 2}px`;
      node.style.top = `${at.y - 2}px`;
    };
  }, [aimTo]);
  return (
    <div ref={ref} hidden aria-hidden="true" data-pointer="" className="absolute h-[30px] w-[26px] transition-[left,top] ease-in-out">
      {arrow}
    </div>
  );
}


interface CalloutProps {
  readonly step: number;
  readonly lit: Rect | undefined;
  readonly nextRef: Ref<HTMLButtonElement>;
  readonly onNext: () => void;
  readonly onLeave: () => void;
}

/**
 * The step's text, still beside what it lights, with the step, Next (Finish after the last) and
 * Leave; centred at the end. While a step prepares what it lights, the callout waits unseen in the
 * centre, so Next keeps focus.
 */
function Callout({ step, lit, nextRef, onNext, onLeave }: CalloutProps) {
  const each = tourSteps[step];
  const done = each === undefined;
  const place = done || lit === undefined ? undefined : placed(lit, each.side);
  // Unseen, it takes no clicks either.
  const shown = place === undefined ? `top-1/2 left-1/2 -translate-1/2 ${done ? "pointer-events-auto" : "pointer-events-none opacity-0"}` : "pointer-events-auto";
  return (
    <div
      role="group"
      aria-label="Tour"
      onKeyDown={(event: ReactKeyboardEvent) => event.stopPropagation()}
      className={`absolute flex flex-col gap-3 rounded-lg border border-rule bg-paper-raised px-4 pt-3.5 pb-3 text-ink shadow-[0_10px_30px_rgb(31_27_22/0.22)] ${shown}`}
      style={{ width: calloutWidth, ...place?.box }}
    >
      {place !== undefined && <span aria-hidden="true" className="absolute size-3 border-t border-l border-rule bg-paper-raised" style={place.arrow} />}
      <p className="font-semibold text-brand-ink">{each?.text ?? endText}</p>
      <div className="flex items-center justify-between gap-2">
        {/* The end has no step of its own. */}
        <span className="text-sm text-ink-muted tabular-nums">{done ? "" : `${step + 1} of ${tourSteps.length}`}</span>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onLeave} className="rounded-md px-3 py-1.5 text-ink-muted hover:bg-paper-sunk hover:text-ink">
            Leave
          </button>
          <button ref={nextRef} type="button" onClick={onNext} className="rounded-md bg-brand-ink px-4 py-1.5 font-semibold text-paper-raised hover:bg-brand-ink/85">
            {done ? "Finish" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The tour as it plays: each step's light, its text in a still callout beside it, its act with the
 * pointer, then a wait for Next; with Finish after the last. Everything else on the page is inert
 * meanwhile, so keys from the person reach only the callout: Escape leaves, and the app's own keys,
 * such as undo, are kept from the page.
 */
export function TourPlayer({ onEnd, ...app }: Given & { readonly onEnd: (end: TourEnd) => void }) {
  const [step, setStep] = useState(0);
  const aimTo = useRef<(to: Aim | undefined) => void>(() => undefined);
  const aim = (to: Aim | undefined) => aimTo.current(to);
  const control = useRef<Control>({ skipping: false, ended: false });
  const rootRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const given = useLatest({ ...app, onEnd });
  const end = (how: TourEnd) => endOnce(control.current, given.current.onEnd, how);
  const leave = useRef(() => end("left"));
  const done = step >= tourSteps.length;
  const { litRect, besideRect, setLit } = useLight();

  const [hands] = useState(() => handsOf(given, control.current, aim, () => raiseAbove(rootRef.current, nextRef.current)));
  usePlay(
    control.current,
    { root: rootRef, next: nextRef },
    (raise) => play(hands, control.current, { onStep: setStep, onLit: setLit, aim, raise }),
    {
      onDone: () => {
        setStep(tourSteps.length);
        setLit(unlit);
      },
      onFailed: () => end("failed"),
    },
  );
  useKeptKeys(rootRef, leave);

  return (
    <>
      {/* At the end the finished document shows undimmed. */}
      {!done && <Spotlight lit={litRect} />}
      <div ref={rootRef} popover="manual" className="pointer-events-none fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0">
        <Pointer aimTo={aimTo} />
        <p aria-live="polite" className="sr-only">
          {done ? endText : `Step ${step + 1} of ${tourSteps.length}: ${tourSteps[step]?.text ?? ""}`}
        </p>
        <Callout
          step={step}
          lit={besideRect}
          nextRef={nextRef}
          onNext={() => {
            if (done) end("finished");
            else control.current.skipping = true;
          }}
          onLeave={() => end("left")}
        />
      </div>
    </>
  );
}
