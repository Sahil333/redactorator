import { isRunNumber, type DetectReply, type LoadedPack, type RunNumber } from "../../detect-protocol/messages";
import { parseDetectReply } from "../../detect-protocol/parse";
import type { DetectionErrorCode } from "../../model/errors";
import type { PackId, RunRecord } from "../../model/detection";
import type { Hit } from "../../model/findings";
import type { PageIndex } from "../../model/geometry";
import type { WorkerChannel } from "../ports";
import { pageLoop, type LoopEnd, type Page, type PageLoop } from "./pageLoop";

/** The engine-side client for the detection worker, which belongs to one Session. */
export interface DetectionClient {
  /** Loads the packs and searches the pages one at a time; resolves when the run ends. */
  run(input: {
    readonly packs: readonly PackId[];
    readonly pages: readonly Page[];
    onPage(result: { readonly page: PageIndex; readonly hits: readonly Hit[]; readonly errors: number }): void;
  }): Promise<Pick<RunRecord, "ended" | "code" | "packs">>;
  /** Ends the worker; a run in progress resolves as "stopped". */
  stop(): void;
}

type RunInput = Parameters<DetectionClient["run"]>[0];
type RunEnd = Awaited<ReturnType<DetectionClient["run"]>>;

/** A worker the client started, and whether it has said anything yet. */
interface Started {
  readonly channel: WorkerChannel;
  answered: boolean;
}

/** The run in progress, and once the worker has loaded the packs: them, and the loop over the pages. */
interface Current {
  readonly run: RunNumber;
  readonly input: RunInput;
  readonly settle: (end: RunEnd) => void;
  loaded?: { readonly packs: readonly LoadedPack[]; readonly loop: PageLoop<DetectReply> };
}

const sameIds = (loaded: readonly LoadedPack[], asked: readonly PackId[]) =>
  loaded.length === asked.length && loaded.every(({ id }, index) => id === asked[index]);

const endOf = (how: LoopEnd, packs: readonly LoadedPack[]): RunEnd =>
  how === "finished" || how === "stopped" ? { ended: how, packs } : { ended: "failed", code: how, packs };

/**
 * The detection client over the workers `start` makes. It starts one at the first run and keeps
 * it for later runs. It ends it on `stop` and on any failure; the next run then starts another.
 * Once the packs are loaded, the page loop sends the pages one at a time.
 */
export function detectionClient(start: () => WorkerChannel): DetectionClient {
  let worker: Started | undefined;
  let current: Current | undefined;
  let runs = 0;

  function endWorker(): void {
    worker?.channel.terminate();
    worker = undefined;
  }

  /** Ends the run in progress, and the worker. A run searching its pages ends through its loop. */
  function end(how: "stopped" | DetectionErrorCode): void {
    const run = current;
    current = undefined;
    endWorker();
    if (run?.loaded === undefined) run?.settle(endOf(how, []));
    else if (how === "stopped") run.loaded.loop.stop();
    else run.loaded.loop.fail(how);
  }

  /** Searches the pages with the packs the worker loaded. A run that ends there ends the worker too, unless it finished. */
  function load(run: Current, channel: WorkerChannel, packs: readonly LoadedPack[]): void {
    const loop = pageLoop<DetectReply, Extract<DetectReply, { type: "hits" }>>({
      pages: run.input.pages,
      send: (page) => channel.post({ type: "page", run: run.run, page: page.index, chars: page.chars }),
      answerOf: (reply, page) => (reply.type === "hits" && reply.page === page.index ? reply : undefined),
      // A value whose check fails meets its error in both readings.
      both: (first, second) => ({ ...first, hits: [...first.hits, ...second.hits], errors: Math.max(first.errors, second.errors) }),
      onPage: (page, { hits, errors }) => run.input.onPage({ page: page.index, hits, errors }),
    });
    run.loaded = { packs, loop };
    void loop.done.then((how) => {
      if (current === run) {
        current = undefined;
        if (how !== "finished") endWorker();
      }
      run.settle(endOf(how, packs));
    });
  }

  /** A reply of the run in progress. Anything but the answer it waits for is the worker's fault. */
  function answer(run: Current, channel: WorkerChannel, reply: DetectReply): void {
    if (run.loaded !== undefined) run.loaded.loop.reply(reply);
    else if (reply.type === "failed") end(reply.code);
    else if (reply.type === "ready" && sameIds(reply.packs, run.input.packs)) load(run, channel, reply.packs);
    else end("detector-failed");
  }

  function received(started: Started, data: unknown): void {
    const reply = parseDetectReply(data);
    if (reply === undefined) {
      end("detector-failed");
      return;
    }
    started.answered = true;
    if (current !== undefined && reply.run === current.run) answer(current, started.channel, reply);
  }

  /** The worker of this Session, started now if there is none. */
  function workerOf(): Started | undefined {
    if (worker !== undefined) return worker;
    let channel: WorkerChannel;
    try {
      channel = start();
    } catch {
      return undefined;
    }
    const started: Started = { channel, answered: false };
    const ifCurrent = (then: () => void) => () => {
      if (worker === started) then();
    };
    channel.onMessage((data) => ifCurrent(() => received(started, data))());
    channel.onMessageError(ifCurrent(() => end("detector-failed")));
    // A worker that fails before it ever answered could not start: its script did not load or run.
    channel.onError(ifCurrent(() => end(started.answered ? "detector-failed" : "detector-not-started")));
    worker = started;
    return started;
  }

  const stop = () => end("stopped");

  return {
    run(input) {
      // One run at a time: a run still going is stopped, so its promise settles.
      if (current !== undefined) stop();
      return new Promise((settle) => {
        const run = runs + 1;
        const started = workerOf();
        if (started === undefined || !isRunNumber(run)) {
          settle({ ended: "failed", code: "detector-not-started", packs: [] });
          return;
        }
        runs = run;
        current = { run, input, settle };
        started.channel.post({ type: "load", run, packs: input.packs });
      });
    },
    stop,
  };
}

/** A client that starts no worker, so every run ends as failed: for a Session test that needs no detection. */
export const notStarted: DetectionClient = {
  run: () => Promise.resolve({ ended: "failed", code: "detector-not-started", packs: [] }),
  stop: () => undefined,
};
