import { useEffect, useId, useState, useSyncExternalStore, type RefObject } from "react";
import type { DownloadProgress, ModelStore } from "../engine/api/facade";
import type { ModelState } from "../engine/api/state";
import { downloadFailedText, downloadProgress } from "./errors";

/** Where the download's bytes are told as they arrive, apart from the engine's state; undefined before the engine starts. */
export type ProgressSource = Pick<ModelStore, "progress" | "subscribeProgress"> | undefined;

const noProgress = () => undefined;
const noSubscription = () => () => undefined;

const nothingYet: DownloadProgress = { done: 0, of: 0 };

/** The quarters of the download done, 0 to 3. */
const quarterOf = ({ done, of }: DownloadProgress) => (of === 0 ? 0 : Math.min(3, Math.floor((done * 4) / of)));

/**
 * The download's bytes done of all, as they arrive. They are never in the engine's state, so only a
 * component that calls this re-renders as they arrive (docs/designs/model-stage.md, appendix D, D-11).
 */
function useDownloadProgress(source: ProgressSource): DownloadProgress {
  return useSyncExternalStore(source?.subscribeProgress ?? noSubscription, source?.progress ?? noProgress) ?? nothingYet;
}

/** The line along the Auto button's bottom edge, for a run's pages and for the model's download. */
export const autoLine = "absolute bottom-0 left-0 h-[3px] bg-pass";

/** The line along the Auto button's bottom edge while the model downloads. */
export function DownloadLine({ source }: { readonly source: ProgressSource }) {
  const { done, of } = useDownloadProgress(source);
  return <span aria-hidden="true" className={autoLine} style={{ width: `${of === 0 ? 0 : (done / of) * 100}%` }} />;
}

/** One progress update: when it came, and the bytes done then. */
interface Sample {
  readonly time: number;
  readonly done: number;
}

/** How far back the speed looks. */
const SPEED_WINDOW_MS = 20_000;
/** How long the download runs before a speed is given. */
const SPEED_SETTLES_MS = 3_000;

/** The bytes a second over `samples`, once they span `SPEED_SETTLES_MS`. */
function speedOf(samples: readonly Sample[], now: number): number | undefined {
  const [first] = samples;
  const last = samples.at(-1);
  if (first === undefined || last === undefined || last.done <= first.done) return undefined;
  const span = Math.max(now, last.time) - first.time;
  return span < SPEED_SETTLES_MS ? undefined : ((last.done - first.done) * 1000) / span;
}

/**
 * The download's speed in bytes a second, worked out from the progress this view has seen: the
 * bytes stored before it started, as when a download goes on after a failure, are not counted. It
 * is worked out again each second, so a download that receives nothing slows down.
 */
function useSpeed(done: number): number | undefined {
  const [samples, setSamples] = useState<readonly Sample[]>([]);
  const [now, setNow] = useState(0);

  useEffect(() => {
    // The engine says 0 as a download starts, before the worker says what is stored already.
    if (done === 0) return;
    const time = Date.now();
    setNow(time);
    setSamples((kept) => [...kept.filter((sample) => sample.time >= time - SPEED_WINDOW_MS), { time, done }]);
  }, [done]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return speedOf(samples, now);
}

/** The download under way: a bar, the megabytes done of all, the speed and the time left. */
function Downloading({ titleId, source }: { readonly titleId: string; readonly source: ProgressSource }) {
  const { done, of } = useDownloadProgress(source);
  const speed = useSpeed(done);
  const amount = downloadProgress.amount(done, of);
  return (
    <>
      <h2 id={titleId} className="font-semibold">
        {downloadProgress.title}
      </h2>
      <div
        role="progressbar"
        aria-labelledby={titleId}
        aria-valuemin={0}
        aria-valuemax={of}
        aria-valuenow={done}
        aria-valuetext={amount}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-sunk"
      >
        <div className="h-full bg-pass" style={{ width: `${of === 0 ? 0 : (done / of) * 100}%` }} />
      </div>
      <p className="mt-2 text-ink-muted tabular-nums">{downloadProgress.line(amount, speed, of - done)}</p>
    </>
  );
}

/** A download that failed: why, what it kept, and Download again. */
function Failed({ titleId, state, onDownloadAgain }: { readonly titleId: string; readonly state: Extract<ModelState, { is: "failed" }>; readonly onDownloadAgain: () => void }) {
  const { title, text } = downloadFailedText(state.code);
  return (
    <>
      <h2 id={titleId} className="font-semibold text-mark">
        {title}
      </h2>
      {state.kept !== undefined && state.kept.done > 0 && state.kept.done < state.kept.of && <p className="mt-1">{downloadProgress.kept(state.kept.done, state.kept.of)}</p>}
      <p className="mt-1">{text}</p>
      <div className="mt-3 flex justify-end">
        <button type="button" onClick={onDownloadAgain} className="rounded-md bg-primary px-3.5 py-1.5 text-white hover:bg-primary/85">
          Download again
        </button>
      </div>
    </>
  );
}

/** What the popover holds for the model's state; "Downloading the model" alone while the download starts. */
function Content({ titleId, source, state, onDownloadAgain }: { readonly titleId: string; readonly source: ProgressSource; readonly state: ModelState; readonly onDownloadAgain: () => void }) {
  if (state.is === "failed") return <Failed titleId={titleId} state={state} onDownloadAgain={onDownloadAgain} />;
  if (state.is === "downloading") return <Downloading titleId={titleId} source={source} />;
  const ready = state.is === "ready";
  return (
    <h2 id={titleId} className={`font-semibold ${ready ? "text-pass" : ""}`}>
      {ready ? downloadProgress.ready : downloadProgress.title}
    </h2>
  );
}

/**
 * The model's download, in a popover under the Auto button (docs/designs/model-stage.md, appendix
 * D): the progress while it downloads, why it failed with Download again, and that it is ready once
 * it is. It opens when the user agrees to the download, and from the Auto button.
 */
export function DownloadPopover({
  id,
  popoverRef,
  source,
  state,
  onDownloadAgain,
}: {
  readonly id: string;
  readonly popoverRef: RefObject<HTMLDivElement | null>;
  readonly source: ProgressSource;
  readonly state: ModelState;
  readonly onDownloadAgain: () => void;
}) {
  const titleId = useId();
  return (
    <div
      ref={popoverRef}
      id={id}
      popover="auto"
      role="dialog"
      aria-labelledby={titleId}
      className="download-popover w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-paper-raised p-4 text-ink shadow-[0_4px_16px_rgb(31_27_22/0.16)]"
    >
      <Content titleId={titleId} source={source} state={state} onDownloadAgain={onDownloadAgain} />
    </div>
  );
}

/**
 * What a screen reader is told of the download, by a visually hidden live region that stays
 * mounted: that it started, each quarter of it, and that it failed. That it is ready is the
 * notification area's success message, which is read out.
 */
export function DownloadAnnouncement({ state, source }: { readonly state: ModelState; readonly source: ProgressSource }) {
  // The quarter, not the bytes, so this re-renders five times in a download, not with each report.
  const quarter = useSyncExternalStore(source?.subscribeProgress ?? noSubscription, () => quarterOf(source?.progress() ?? nothingYet));
  return (
    <p aria-live="polite" className="sr-only">
      {downloadProgress.said(state, quarter)}
    </p>
  );
}

/**
 * A new object each time the model's download ends with the model stored, for the notification
 * area's success message; undefined until then.
 */
export function useModelReady(state: ModelState): object | undefined {
  const [was, setWas] = useState(state.is);
  const [ready, setReady] = useState<object | undefined>(undefined);
  if (state.is !== was) {
    setWas(state.is);
    if (was === "downloading" && state.is === "ready") setReady({});
  }
  return ready;
}
