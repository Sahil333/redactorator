import { createContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AskDialog } from "./AskDialog";
import { endCaption, tourSteps, TourStopped, type Hands, type Point } from "./tourSteps";

// The tour of the workbench (docs/designs/walkthrough.md): its offer, and its player, which runs
// the script of tourSteps.ts on a demo project with a pointer, a caption at the pointer and a pill
// of controls. The step in view is the player's own state, so a step re-renders the player alone.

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

/** How long the pointer takes between targets, and how long a caption stays once its step has acted. */
const glide = 700;
const dwell = 4000;
/** How long a step waits for what it acts on before the tour stops. */
const patience = 20_000;

/** The player's controls, read by the steps' waits while they run. */
interface Control {
  paused: boolean;
  /** Set by Next: the step's waits end at once. */
  skipping: boolean;
  ended: boolean;
}

type Given = Pick<Hands, "makeDemo" | "demo">;

/** The steps' hands, made once: what the app gives is read from `given` as it is when used. */
function handsOf(given: { readonly current: Given }, control: Control, aim: (at: () => Point | undefined) => void, raise: () => void): Hands {
  const wait = async (ms: number) => {
    let left = ms;
    while (left > 0 || control.paused) {
      if (control.ended) throw new TourEnded();
      if (control.skipping) return;
      await new Promise((tick) => setTimeout(tick, 100));
      if (!control.paused) left -= 100;
    }
    if (control.ended) throw new TourEnded();
  };
  const until = async <T,>(find: () => T | undefined): Promise<T> => {
    for (let waited = 0; waited < patience; waited += control.paused ? 0 : 100) {
      if (control.ended) throw new TourEnded();
      const found = find();
      if (found !== undefined) return found;
      await new Promise((tick) => setTimeout(tick, 100));
    }
    throw new TourStopped();
  };
  return {
    makeDemo: () => given.current.makeDemo(),
    demo: () => given.current.demo(),
    wait,
    until,
    pointTo: async (at) => {
      await until(at);
      aim(at);
      await wait(reducedMotion() ? 0 : glide);
    },
    raise,
  };
}

/**
 * Where the caption sits beside the pointer: above it, so it hides less of what the step opens
 * below, or under it near the top of the window; to its right, or to its left near the right edge.
 */
function captionPlace(point: Point): { readonly left?: number; readonly right?: number; readonly top?: number; readonly bottom?: number } {
  const across = point.x > innerWidth - 320 ? { right: innerWidth - point.x + 8 } : { left: point.x + 8 };
  return point.y > 120 ? { ...across, bottom: innerHeight - point.y + 10 } : { ...across, top: point.y + 28 };
}

// The pill is dark, so its focus outline is light.
const onPill = "rounded-full focus-visible:outline-paper-raised";
const pillButton = `grid size-8 place-items-center text-paper-raised hover:bg-paper-raised/15 ${onPill}`;

const icons = {
  pause: "M7 5v10 M13 5v10",
  play: "M7 4.5v11l8.5-5.5z",
  next: "M8 5l5 5-5 5",
  leave: "M5 5l10 10 M15 5 5 15",
} as const;

function PillIcon({ icon }: { readonly icon: keyof typeof icons }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.8] [stroke-linecap:round] [stroke-linejoin:round]">
      <path d={icons[icon]} />
    </svg>
  );
}

/**
 * The tour as it plays: it runs each step in turn, the pointer going to the step's target and its
 * caption beside it, then the step's act, then the caption's time; with Finish after the last.
 * Everything else on the page is inert meanwhile, so keys from the person reach only the pill:
 * Escape leaves, and the app's own keys, such as undo, are kept from the page.
 */
export function TourPlayer({ onEnd, ...app }: Given & { readonly onEnd: (end: TourEnd) => void }) {
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [point, setPoint] = useState<Point | undefined>(undefined);
  const control = useRef<Control>({ paused: false, skipping: false, ended: false });
  const aimed = useRef<() => Point | undefined>(() => undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const pauseRef = useRef<HTMLButtonElement>(null);
  const finishRef = useRef<HTMLButtonElement>(null);
  const given = useRef({ ...app, onEnd });
  useEffect(() => {
    given.current = { ...app, onEnd };
  });
  const done = step >= tourSteps.length;
  const caption = tourSteps[step]?.caption ?? endCaption;
  // The pointer and its caption glide as long as a step waits for them, or jump with less motion.
  const moving = { transitionDuration: reducedMotion() ? "0s" : `${glide}ms` };

  const aim = (at: () => Point | undefined) => {
    aimed.current = at;
    setPoint(at());
  };
  /** Shows the pill above what a step opened in the top layer, a popover or a dialog, and keeps focus in it. */
  const raise = () => {
    const root = rootRef.current;
    if (root === null) return;
    // Hiding the pill takes focus out of it, so the button that had it gets it back.
    const focused = document.activeElement;
    root.hidePopover();
    root.showPopover();
    if (focused instanceof HTMLElement && root.contains(focused)) focused.focus();
    else pauseRef.current?.focus();
  };
  const [hands] = useState(() => handsOf(given, control.current, aim, raise));
  const end = (how: TourEnd) => {
    if (control.current.ended) return;
    control.current.ended = true;
    given.current.onEnd(how);
  };

  useEffect(() => {
    if (done) finishRef.current?.focus();
  }, [done]);

  // The steps' waits read the pause from the player's controls.
  useEffect(() => {
    control.current.paused = paused;
  }, [paused]);

  const started = useRef(false);
  useEffect(() => {
    // StrictMode runs this twice on mount: the second run only takes back the first run's cleanup.
    control.current.ended = false;
    if (started.current) return () => void (control.current.ended = true);
    started.current = true;
    rootRef.current?.showPopover();
    pauseRef.current?.focus();
    void (async () => {
      try {
        for (const [index, each] of tourSteps.entries()) {
          control.current.skipping = false;
          setStep(index);
          raise();
          await hands.pointTo(each.at);
          await each.act?.(hands);
          raise();
          await hands.wait(dwell);
        }
        setStep(tourSteps.length);
        aim(() => undefined);
      } catch (error) {
        if (!(error instanceof TourEnded)) end("failed");
      }
    })();
    return () => void (control.current.ended = true);
    // The tour runs once, from when the player shows.
  }, []);

  useEffect(() => {
    // The pointer follows its target as the page scrolls or the window changes.
    const follow = setInterval(() => {
      const now = aimed.current();
      setPoint((was) => (now === undefined || (was !== undefined && Math.abs(was.x - now.x) < 1 && Math.abs(was.y - now.y) < 1) ? was : now));
    }, 200);
    // Keys from the person, not the tour's own, go to the pill alone; Escape leaves from anywhere.
    const keep = (event: KeyboardEvent) => {
      if (!event.isTrusted) return;
      if (event.key === "Escape") {
        event.preventDefault();
        end("left");
      }
      if (!(event.target instanceof Node && rootRef.current?.contains(event.target))) event.stopImmediatePropagation();
    };
    addEventListener("keydown", keep, { capture: true });
    return () => {
      clearInterval(follow);
      removeEventListener("keydown", keep, { capture: true });
    };
    // Both read only refs, so they are set up once.
  }, []);

  const onPause = () => setPaused((was) => !was);
  const onNext = () => {
    if (done) end("finished");
    else control.current.skipping = true;
  };

  return (
    <div
      ref={rootRef}
      popover="manual"
      className="pointer-events-none fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0"
    >
      {point !== undefined && (
        <>
          <div
            aria-hidden="true"
            data-pointer=""
            className="absolute h-[30px] w-[26px] transition-[left,top] ease-in-out"
            style={{ left: point.x - 2, top: point.y - 2, ...moving }}
          >
            <svg viewBox="0 0 26 30" className="size-full">
              <path d="M2 2 L2 24 L8 18 L12 28 L16 26 L12 17 L20 17 Z" className="fill-ink stroke-paper-raised stroke-[1.5] [stroke-linejoin:round]" />
            </svg>
          </div>
          <p
            aria-hidden="true"
            className="absolute max-w-72 rounded-lg bg-brand-ink px-3.5 py-2 font-semibold text-paper-raised shadow-[0_6px_18px_rgb(31_27_22/0.25)] transition-[left,right,top,bottom] ease-in-out"
            style={{ ...captionPlace(point), ...moving }}
          >
            {caption}
          </p>
        </>
      )}
      <p aria-live="polite" className="sr-only">
        {done ? endCaption : `Step ${step + 1} of ${tourSteps.length}: ${caption}`}
      </p>
      <div
        role="group"
        aria-label="Tour"
        onKeyDown={(event: ReactKeyboardEvent) => event.stopPropagation()}
        className="pointer-events-auto absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-brand-ink py-1.5 pr-1.5 pl-4 text-paper-raised shadow-[0_8px_24px_rgb(31_27_22/0.3)]"
      >
        {point === undefined && done && <span className="mr-2 font-semibold">{endCaption}</span>}
        <span className="mr-1.5 text-sm tabular-nums opacity-80">{done ? tourSteps.length : step + 1} / {tourSteps.length}</span>
        <button
          ref={pauseRef}
          type="button"
          aria-label={paused ? "Play" : "Pause"}
          title={paused ? "Play" : "Pause"}
          disabled={done}
          onClick={onPause}
          className={`grid size-8 place-items-center bg-paper-raised text-brand-ink enabled:hover:bg-paper-raised/85 disabled:opacity-40 ${onPill}`}
        >
          <PillIcon icon={paused ? "play" : "pause"} />
        </button>
        {done ? (
          <button ref={finishRef} type="button" onClick={onNext} className={`h-8 px-3 font-semibold hover:bg-paper-raised/15 ${onPill}`}>
            Finish
          </button>
        ) : (
          <button type="button" aria-label="Next" title="Next" onClick={onNext} className={pillButton}>
            <PillIcon icon="next" />
          </button>
        )}
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-paper-raised/30" />
        <button type="button" aria-label="Leave the tour" title="Leave the tour" onClick={() => end("left")} className={pillButton}>
          <PillIcon icon="leave" />
        </button>
      </div>
    </div>
  );
}
