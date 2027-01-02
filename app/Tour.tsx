import { createContext, useEffect, useRef, useState, useId, type CSSProperties, type Ref } from "react";
import { AskDialog } from "./AskDialog";
import { tourSteps, TourStopped, type Hands, type Point, type Rect, type Side, type TourStep } from "./tourSteps";

// The tour of the workbench (docs/designs/walkthrough.md): its offer, and its player, which runs
// the script of tourSteps.ts on a demo project. Each step lights what it is about, with the rest
// dimmed, and its text stands still in a callout beside it, with Pause, Leave and Next; the pointer
// shows only while the step clicks or drags. A step repeats until Next, which always leaves it
// finished. The step in view is the player's own state, so a step re-renders the player alone.

/** Starts the tour from its first step; undefined outside the app. */
export const TourStart = createContext<(() => void) | undefined>(undefined);

/** How a tour ended: Finish, Leave, or a step that could not be done. */
export type TourEnd = "finished" | "left" | "failed";

/** The offer, once, the first time the projects page shows for an account or a visitor. */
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
const glide = 600;
const dragStep = 70;
/** How long the pointer stands at what it will press, how long into its ring the press comes, and how long what it did shows before the pointer goes on. */
const dwell = 250;
const intoRing = 150;
const seen = 550;
/** How long a step waits for what it acts on before the tour stops. */
const patience = 20_000;
/** How long a step's text shows before it acts, or acts again; and how long it rests once it has. */
const settle = 700;
const rest = 3000;
const calloutWidth = 320;

/** The player's controls, read by the steps' waits while they run. */
interface Control {
  /** Set by Next: the step's waits end at once, and it repeats no more. */
  skipping: boolean;
  /** Set by Pause: the step's waits last until it is played on. */
  paused: boolean;
  ended: boolean;
  /** What the pointer went to press last, while it shows. */
  pressing: (() => Rect | undefined) | undefined;
}

/** Where the pointer stands on what it presses: in the middle, or on a wide one near its start, where its words are. */
const onto = ({ left, top, width, height }: Rect): Point => ({ x: left + Math.min(width / 2, 48), y: top + height / 2 });

/** The pointer: where it is, and how long it takes to get there. */
interface Aim {
  readonly at: () => Point | undefined;
  readonly ms: number;
}

type Given = Pick<Hands, "makeDemo" | "resetDemo" | "demo">;

const tick = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The steps' hands, made once: what the app gives is read from `given` as it is when used. */
function handsOf(given: { readonly current: Given }, control: Control, { aim, ring, raise }: { readonly aim: (to: Aim) => void; readonly ring: () => void; readonly raise: () => void }): Hands {
  const wait = async (ms: number) => {
    let left = ms;
    while (!control.ended && !control.skipping && (control.paused || left > 0)) {
      await tick(control.paused ? 50 : Math.min(left, 50));
      if (!control.paused) left -= 50;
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
  const pointTo: Hands["pointTo"] = async (at, quick = false) => {
    // Paused while the app worked, the step goes no further.
    await wait(0);
    await until(at);
    const ms = reducedMotion() ? 0 : quick ? dragStep : glide;
    aim({ at, ms });
    // A drag's steps take their time with less motion too, so it is still seen to grow.
    await wait(quick ? dragStep : ms);
  };
  return {
    makeDemo: () => given.current.makeDemo(),
    resetDemo: () => given.current.resetDemo(),
    demo: () => given.current.demo(),
    wait,
    until,
    pointTo,
    goTo: async (what) => {
      await wait(0);
      control.pressing = what;
      await pointTo(() => {
        const rect = what();
        return rect && onto(rect);
      });
    },
    press: async (act) => {
      await wait(dwell);
      if (!control.skipping) ring();
      await wait(intoRing);
      act();
      raise();
      await wait(seen);
    },
    raise,
  };
}

/** A modal dialog of the app, open under the player's. */
const appDialog = (root: HTMLDialogElement) => [...document.querySelectorAll("dialog:modal")].some((dialog) => dialog !== root);

/**
 * Puts the pointer back above what a step opened in the top layer. A modal dialog of the app also
 * makes the callout inert until the callout's own dialog is shown again over it; the focus it lost
 * goes back to the button of the callout that had it last.
 */
function raiseAbove({ root, pointer, next, focused }: Layers) {
  if (root.current !== null && appDialog(root.current)) {
    const last = focused.current;
    root.current.close();
    root.current.showModal();
    (last?.isConnected ? last : next.current)?.focus();
  }
  pointer.current?.hidePopover();
  pointer.current?.showPopover();
}

/** Ends the tour once, as `how` says. */
function endOnce(control: Control, onEnd: (end: TourEnd) => void, how: TourEnd) {
  if (control.ended) return;
  control.ended = true;
  onEnd(how);
}

interface Play {
  /** The step comes into view, preparing what it lights. */
  readonly onStep: (index: number) => void;
  /** What it lights is there: its light and its text show. */
  readonly onLit: (step: TourStep) => void;
  /** Nothing moves any more until Next. */
  readonly onStill: () => void;
  readonly aim: (to: Aim | undefined) => void;
}

/**
 * What a step does, again and again until Next: each pass goes to its end, so the step is always
 * left finished. With less motion asked for there is one pass.
 */
async function repeat({ act, back, again = act, finish }: TourStep, hands: Hands, control: Control, { onStill, aim }: Play) {
  for (let pass = 0; act !== undefined && (pass === 0 || !control.skipping); pass++) {
    if (pass > 0) {
      await back?.(hands);
      await hands.wait(settle);
    }
    await (pass > 0 ? again : act)?.(hands);
    aim(undefined);
    if (reducedMotion()) break;
    await hands.wait(rest);
  }
  onStill();
  await hands.wait(Number.POSITIVE_INFINITY);
  await finish?.(hands);
}

/** Runs every step in turn: what it prepares, its light and text, and its act until Next. */
async function play(hands: Hands, control: Control, on: Play) {
  for (const [index, each] of tourSteps.entries()) {
    control.skipping = false;
    on.onStep(index);
    await each.prepare?.(hands);
    await hands.until(each.lit);
    if (each.beside !== undefined) await hands.until(each.beside);
    on.onLit(each);
    hands.raise();
    await hands.wait(settle);
    await repeat(each, hands, control, on);
  }
}

/** The player's parts that the steps' raising acts on. */
interface Layers {
  readonly root: { readonly current: HTMLDialogElement | null };
  readonly pointer: { readonly current: HTMLDivElement | null };
  readonly next: { readonly current: HTMLButtonElement | null };
  /** The callout's button that had the focus last. */
  readonly focused: { current: HTMLButtonElement | null };
}

/**
 * Starts the tour once the player shows: the callout shown with focus on Next, then every step,
 * then `onDone`; a step that fails calls `onFailed`. StrictMode runs this twice on mount: the
 * second run only takes back the first run's cleanup, which ends the steps' waits.
 */
function usePlay(
  control: Control,
  { root, next }: Layers,
  play: () => Promise<void>,
  { onDone, onFailed }: { readonly onDone: () => void; readonly onFailed: () => void },
) {
  const started = useRef(false);
  useEffect(() => {
    control.ended = false;
    const cleanup = () => void (control.ended = true);
    if (started.current) return cleanup;
    started.current = true;
    root.current?.showModal();
    next.current?.focus();
    play().then(onDone, (error: unknown) => {
      if (!(error instanceof TourEnded)) onFailed();
    });
    return cleanup;
    // The tour runs once, from when the player shows.
  }, []);
}

/** `value` as it was at the last render, for what was made once and calls it later. */
function useLatest<T>(value: T): { readonly current: T } {
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  return latest;
}

interface Light {
  /** Each lit place as it is now. The first is what the step is about, which stays lit while it is drawn anew. */
  readonly holes: readonly Rect[];
  readonly place: Placed | undefined;
}

const unlit: Light = { holes: [], place: undefined };

/** Whether `outer` holds the middle of `inner`. */
function holds(outer: Rect, inner: Rect): boolean {
  const [x, y] = [inner.left + inner.width / 2, inner.top + inner.height / 2];
  return x >= outer.left && x <= outer.left + outer.width && y >= outer.top && y <= outer.top + outer.height;
}

/** What `step` lights as it stands on the screen, followed as the app changes; and where its text stands, worked out once, and again as the window changes. What the step presses is lit too, where it stands in the dark. */
function useLight(step: TourStep | undefined, control: Control): Light {
  const [light, setLight] = useState<Light & { readonly of: TourStep | undefined }>({ ...unlit, of: undefined });
  useEffect(() => {
    if (step === undefined) return;
    let held = step.lit();
    const measure = () => {
      held = step.lit() ?? held;
      const lit = [held, ...(step.also?.() ?? [])].filter((rect) => rect !== undefined);
      const pressed = control.pressing?.();
      return pressed === undefined || lit.some((rect) => holds(rect, pressed)) ? lit : [...lit, pressed];
    };
    const show = () => setLight({ holes: measure(), place: placed(step), of: step });
    const resized = () => {
      held = undefined;
      show();
    };
    show();
    const follow = setInterval(() => {
      const holes = measure();
      setLight((was) => (JSON.stringify(was.holes) === JSON.stringify(holes) ? was : { ...was, holes }));
    }, 100);
    addEventListener("resize", resized);
    return () => {
      clearInterval(follow);
      removeEventListener("resize", resized);
    };
  }, [step, control]);
  // Never the step's before.
  return step !== undefined && light.of === step ? light : unlit;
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

/** Where the callout stands, and its arrow; no arrow where the callout had to go too far aside for one. */
interface Placed {
  readonly box: CSSProperties;
  readonly arrow: CSSProperties | undefined;
}

/** Room for the callout's height, where it has to be kept in the window before it is drawn. */
const calloutRoom = 170;

/** The callout at the left of `by`, level with its middle, or with its top for `leftTop`; ending before `clear`. */
function atLeft(by: Rect, side: Side, clear: number): Placed {
  const middle = by.top + by.height / 2;
  const top = side === "leftTop" ? by.top + 40 : clamp(middle - 40, 16, innerHeight - calloutRoom);
  const left = Math.max(16, Math.min(by.left - 18, clear - 14) - calloutWidth);
  return { box: { left, top }, arrow: { right: -7, top: side === "leftTop" ? 24 : middle - top - 6, rotate: "135deg" } };
}

/** The callout over or under `by`, at its middle, or from its start for `belowStart`; ending before `clear`. */
function overOrUnder(by: Rect, side: Side, clear: number): Placed {
  const middle = by.left + by.width / 2;
  const wanted = side === "belowStart" ? by.left - 12 : middle - calloutWidth / 2;
  const left = Math.max(16, Math.min(wanted, Math.min(innerWidth - 16, clear - 12) - calloutWidth));
  const toward = middle - left - 6;
  const [box, edge] = side === "above" ? [{ left, bottom: innerHeight - by.top + 24 }, { bottom: -7, rotate: "225deg" }] : [{ left, top: by.top + by.height + 14 }, { top: -7, rotate: "45deg" }];
  return { box, arrow: toward >= 12 && toward <= calloutWidth - 24 ? { left: toward, ...edge } : undefined };
}

/** Where the callout stands beside what the step lights, kept inside the window and clear of what the step will open. */
function placed({ side, lit, beside = lit, clearOf }: TourStep): Placed | undefined {
  const by = beside();
  if (by === undefined) return undefined;
  const clear = clearOf?.()?.left ?? Infinity;
  if (side === "right") return { box: { left: by.left + by.width + 18, top: by.top + 8 }, arrow: { left: -7, top: 24, rotate: "-45deg" } };
  return side === "left" || side === "leftTop" ? atLeft(by, side, clear) : overOrUnder(by, side, clear);
}

/**
 * The page dimmed, with what the step lights cut out of it and ringed; dimmed whole while a step
 * prepares. What comes later stands over what came before, as a card does that the step opened, so
 * no ring is drawn across it.
 */
function Spotlight({ holes }: { readonly holes: readonly Rect[] }) {
  const maskId = useId();
  const all = <rect width="100%" height="100%" fill="white" />;
  const cut = holes.map(({ left, top, width, height }, index) => <rect key={index} x={left - 4} y={top - 4} width={width + 8} height={height + 8} rx="6" />);
  return (
    <svg aria-hidden="true" data-light="" className="pointer-events-none fixed inset-0 z-[70] size-full">
      <mask id={maskId}>
        {all}
        <g fill="black">{cut}</g>
      </mask>
      {cut.map((_, index) => (
        <mask key={index} id={`${maskId}-${index}`} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
          {all}
          <g fill="black">{cut.slice(index + 1)}</g>
        </mask>
      ))}
      <rect width="100%" height="100%" mask={`url(#${maskId})`} className="fill-scrim/45" />
      {cut.map((rect, index) => (
        <g key={index} data-lit="" mask={`url(#${maskId}-${index})`} className="fill-none stroke-brand stroke-[3]">
          {rect}
        </g>
      ))}
    </svg>
  );
}

const arrow = (
  <svg viewBox="0 0 26 30" className="size-full">
    <path d="M2 2 L2 24 L8 18 L12 28 L16 26 L12 17 L20 17 Z" className="fill-ink stroke-paper-raised stroke-[1.5] [stroke-linejoin:round]" />
  </svg>
);

/** What moves the pointer: to where a step goes, or away; and stops it on its way, or lets it go on. */
interface PointerMoves {
  aim: (to: Aim | undefined) => void;
  /** Shows a press where it is. */
  ring: () => void;
  hold: (paused: boolean) => void;
}

/** A ring that opens round the pointer's tip as it presses; with less motion it only shows, and fades. */
const ringOpens: Keyframe[] = [
  { transform: "scale(0.25)", opacity: 0 },
  { transform: "scale(1)", opacity: 1, offset: 0.3 },
  { transform: "scale(1)", opacity: 1, offset: 0.7 },
  { transform: "scale(1.2)", opacity: 0 },
];
const ringShows: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }];
const ringMs = 700;

/** Where the pointer comes from when a step begins: the callout, which the person is reading. */
function fromCallout(): Point | undefined {
  const box = document.querySelector("[data-callout]")?.getBoundingClientRect();
  return box && { x: box.left + box.width / 2, y: box.bottom - 12 };
}

/**
 * The pointer, while a step clicks or drags, in a layer of its own that goes above what the step
 * opens. `moves` moves it by writing its style, so a drag's many small moves render nothing; it
 * glides from where it was, or from the callout where it was hidden.
 */
function Pointer({ moves, layerRef }: { readonly moves: PointerMoves; readonly layerRef: Ref<HTMLDivElement> }) {
  const ref = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const put = (node: HTMLElement, at: Point, ms: number) => {
      node.style.transitionDuration = `${ms}ms`;
      node.style.left = `${at.x - 2}px`;
      node.style.top = `${at.y - 2}px`;
    };
    moves.aim = (to) => {
      const node = ref.current;
      const at = to?.at();
      if (node === null) return;
      const from = node.hidden ? fromCallout() : undefined;
      node.hidden = at === undefined;
      if (to === undefined || at === undefined) return;
      if (from !== undefined) {
        put(node, from, 0);
        // Drawn there first, so that it glides from there.
        node.getBoundingClientRect();
      }
      put(node, at, to.ms);
    };
    moves.ring = () => void ringRef.current?.animate(reducedMotion() ? ringShows : ringOpens, { duration: ringMs, easing: "ease-out" });
    moves.hold = (paused) => {
      for (const motion of ref.current?.getAnimations({ subtree: true }) ?? []) motion[paused ? "pause" : "play"]();
    };
  }, [moves]);
  return (
    <div ref={layerRef} popover="manual" aria-hidden="true" className="pointer-events-none fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0">
      <div ref={ref} hidden data-pointer="" className="absolute h-[30px] w-[26px] transition-[left,top] ease-in-out">
        <span ref={ringRef} data-press="" className="absolute -top-[22px] -left-[22px] size-12 rounded-full border-[3px] border-accent bg-accent/25 opacity-0 shadow-[0_0_0_2px_white,inset_0_0_0_1px_white]" />
        <span className="relative block size-full">{arrow}</span>
      </div>
    </div>
  );
}

const pauseIcons = { Pause: "M4.5 3.5h2.5v9H4.5z M9 3.5h2.5v9H9z", Play: "M5 3.5v9l7-4.5z" } as const;

/** Stops what the step does where it is, and lets it go on. */
function PauseButton({ paused, onPause }: { readonly paused: boolean; readonly onPause: (paused: boolean) => void }) {
  const label = paused ? "Play" : "Pause";
  return (
    <button type="button" aria-label={label} title={label} onClick={() => onPause(!paused)} className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-paper-sunk hover:text-ink">
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 fill-current">
        <path d={pauseIcons[label]} />
      </svg>
    </button>
  );
}

interface CalloutProps {
  readonly step: number;
  /** What it says once every step has run. */
  readonly endText: string;
  /** Where it stands; undefined while the step prepares what it lights. */
  readonly place: Placed | undefined;
  /** Whether the step moves by itself, and so can be paused; and whether it is. */
  readonly pause: { readonly paused: boolean; readonly onPause: (paused: boolean) => void } | undefined;
  readonly nextRef: Ref<HTMLButtonElement>;
  readonly onNext: () => void;
  readonly onLeave: () => void;
}

/**
 * The step's text, still beside what it lights, with the step, Leave, Next and Pause; centred at
 * the end, with Finish alone. While a step prepares what it lights, the callout waits unseen in the
 * centre, so Next keeps focus.
 */
function Callout({ step, endText, place, pause, nextRef, onNext, onLeave }: CalloutProps) {
  const each = tourSteps[step];
  const done = each === undefined;
  // Unseen, it takes no clicks either.
  const shown = place === undefined ? `top-1/2 left-1/2 -translate-1/2 ${done ? "" : "pointer-events-none opacity-0"}` : "";
  return (
    <div
      data-callout=""
      className={`absolute flex flex-col gap-3 rounded-lg border border-rule bg-paper-raised px-4 pt-3.5 pb-3 text-ink shadow-[0_10px_30px_rgb(31_27_22/0.22)] ${shown}`}
      style={{ width: calloutWidth, ...place?.box }}
    >
      {place?.arrow !== undefined && <span aria-hidden="true" className="absolute size-3 border-t border-l border-rule bg-paper-raised" style={place.arrow} />}
      <p className="font-semibold text-brand-ink">{each?.text ?? endText}</p>
      <div className="flex items-center justify-between gap-2">
        {/* The end has no step of its own. */}
        <span className="text-sm text-ink-muted tabular-nums">{done ? "" : `${step + 1} of ${tourSteps.length}`}</span>
        <div className="flex items-center gap-1">
          {!done && (
            <button type="button" onClick={onLeave} className="rounded-md px-3 py-1.5 text-ink-muted hover:bg-paper-sunk hover:text-ink">
              Leave
            </button>
          )}
          <button ref={nextRef} type="button" onClick={onNext} className="rounded-md bg-primary px-4 py-1.5 font-semibold text-white hover:bg-primary/85">
            {done ? "Finish" : "Next"}
          </button>
          {/* Its place is kept once nothing moves, so Next stays where it is. */}
          {each?.act !== undefined && <span className="size-7">{pause && <PauseButton {...pause} />}</span>}
        </div>
      </div>
    </div>
  );
}

/** Pause: whether the step in view can be paused, whether it is, and what a screen reader hears of it. */
function usePause(control: Control, moves: PointerMoves) {
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  const [said, setSaid] = useState("");
  const hold = (now: boolean) => {
    control.paused = now;
    moves.hold(now);
    setPaused(now);
  };
  return {
    paused,
    still,
    said,
    setStill,
    onPause(now: boolean) {
      hold(now);
      setSaid(now ? "Paused." : "Playing.");
    },
    /** A step that goes on plays. */
    playOn() {
      hold(false);
      setSaid("");
    },
  };
}

/**
 * The steps as they play, from when the player shows: the one in view, the one whose light and text
 * show, which is none while a step prepares what it lights, its Pause, and Next.
 */
function useSteps(given: { readonly current: Given }, layers: Layers, onEnd: (how: TourEnd) => void) {
  const [step, setStep] = useState(0);
  const [shown, setShown] = useState<TourStep | undefined>(undefined);
  const [moves] = useState<PointerMoves>(() => ({ aim: () => undefined, ring: () => undefined, hold: () => undefined }));
  const control = useRef<Control>({ skipping: false, paused: false, ended: false, pressing: undefined }).current;
  const { paused, still, said, setStill, onPause, playOn } = usePause(control, moves);
  const aim = (to: Aim | undefined) => {
    if (to === undefined) control.pressing = undefined;
    moves.aim(to);
  };
  const [hands] = useState(() => handsOf(given, control, { aim, ring: () => moves.ring(), raise: () => raiseAbove(layers) }));

  const end = (how: TourEnd) => endOnce(control, onEnd, how);
  function onStep(index: number) {
    setStep(index);
    setShown(undefined);
    setStill(false);
  }
  usePlay(control, layers, () => play(hands, control, { onStep, onLit: setShown, onStill: () => setStill(true), aim }), {
    onDone: () => onStep(tourSteps.length),
    onFailed: () => end("failed"),
  });

  return {
    step,
    light: useLight(shown, control),
    moves,
    said,
    /** Undefined where nothing moves by itself. */
    pause: shown?.act === undefined || still ? undefined : { paused, onPause },
    end,
    next() {
      control.skipping = true;
      playOn();
    },
  };
}

/**
 * The tour as it plays: each step's light, its text in a still callout beside it, and its act with
 * the pointer, repeated until Next; with Finish after the last. The callout is a modal dialog over
 * the whole window, so no press or key from the person reaches the app under it: Escape leaves.
 * `isGone`: the demo is no longer the project open, as after the browser's Back, which leaves too,
 * before a step can act on another project.
 */
export function TourPlayer({ onEnd, isGone, endText, ...app }: Given & { readonly isGone: boolean; readonly endText: string; readonly onEnd: (end: TourEnd) => void }) {
  const layers: Layers = { root: useRef(null), pointer: useRef(null), next: useRef(null), focused: useRef(null) };
  const given = useLatest({ ...app, onEnd });
  const { step, light, moves, said, pause, end, next } = useSteps(given, layers, (how) => given.current.onEnd(how));
  const leave = useRef(() => end("left"));
  useKeptKeys(layers.root, leave);
  useEffect(() => {
    if (isGone) leave.current();
  }, [isGone]);
  const each = tourSteps[step];
  const [canPause, canLeave] = [pause !== undefined, each !== undefined];
  // Pause goes with the last motion of a step, and Leave at the end: the focus on either goes to Next.
  useEffect(() => {
    if (document.activeElement === document.body) layers.next.current?.focus();
  }, [canPause, canLeave]);

  return (
    <>
      {/* At the end the finished document shows undimmed. */}
      {each !== undefined && <Spotlight holes={light.holes} />}
      <dialog
        ref={layers.root}
        aria-label="Tour"
        onCancel={(event) => event.preventDefault()}
        onFocus={({ target }) => {
          if (target instanceof HTMLButtonElement) layers.focused.current = target;
        }}
        className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0 backdrop:bg-transparent"
      >
        <p aria-live="polite" className="sr-only">
          {each === undefined ? endText : `Step ${step + 1} of ${tourSteps.length}: ${each.text}`}
        </p>
        <p role="status" className="sr-only">
          {said}
        </p>
        <Callout step={step} endText={endText} place={light.place} pause={pause} nextRef={layers.next} onNext={each === undefined ? () => end("finished") : next} onLeave={() => end("left")} />
      </dialog>
      <Pointer moves={moves} layerRef={layers.pointer} />
    </>
  );
}
