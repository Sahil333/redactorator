import { isRunNumber, type PartsRead, type RunNumber } from "../../model/detection";
import type { DetectionErrorCode } from "../../model/errors";
import type { Hit } from "../../model/findings";
import type { PageIndex } from "../../model/geometry";
import type { KindId } from "../../model/modelSpec";
import type { ModelReply, ModelRequest } from "../../model-protocol/messages";
import { parseModelReply } from "../../model-protocol/parse";
import type { WorkerChannel } from "../ports";
import { pageLoop, type LoopEnd, type Page, type PageLoop } from "./pageLoop";

/** The engine-side client for the model worker, which belongs to one Session. */
export interface ModelClient {
  /**
   * Starts a worker, loads the model with the kinds that are on, and reads the pages one at a time.
   * Resolves when the stage ends, with the thread count once a reply gave it, and ends the worker then.
   */
  run(input: {
    readonly kinds: readonly KindId[];
    readonly pages: readonly Page[];
    onReady(specId: string, threads: number): void;
    onPage(page: PageIndex, hits: readonly Hit[], dropped: number): void;
    /** How far a page read in parts is, and all that is found in it so far, before its `onPage`. */
    onPart?(hits: readonly Hit[], dropped: number, parts: PartsRead): void;
  }): Promise<{ readonly ended: LoopEnd; readonly threads?: number }>;
  /** Ends the worker; a stage in progress resolves as "stopped". */
  stop(): void;
}

type RunInput = Parameters<ModelClient["run"]>[0];
type RunEnd = Awaited<ReturnType<ModelClient["run"]>>;

/** The stage in progress and its own worker; once the model is loaded, the loop over the pages. */
interface Current {
  readonly run: RunNumber;
  readonly channel: WorkerChannel;
  readonly input: RunInput;
  readonly settle: (end: RunEnd) => void;
  /** Whether the worker has said anything yet. */
  answered: boolean;
  threads?: number;
  loop?: PageLoop<ModelReply>;
}

/**
 * The model client over the workers `start` makes. Each stage starts its own worker, since the
 * model holds hundreds of megabytes, and ends it when the stage ends, stops or fails.
 */
export function modelClient(start: () => WorkerChannel): ModelClient {
  let current: Current | undefined;
  let runs = 0;

  function settle(run: Current, ended: LoopEnd): void {
    run.channel.terminate();
    run.settle(run.threads === undefined ? { ended } : { ended, threads: run.threads });
  }

  /** Ends the stage in progress. A stage reading its pages ends through its loop. */
  function end(how: "stopped" | DetectionErrorCode): void {
    const run = current;
    if (run === undefined) return;
    current = undefined;
    if (run.loop === undefined) settle(run, how);
    else if (how === "stopped") run.loop.stop();
    else run.loop.fail(how);
  }

  function read(run: Current, specId: string, threads: number): void {
    run.threads = threads;
    run.input.onReady(specId, threads);
    const loop = pageLoop<ModelReply, Pick<Extract<ModelReply, { type: "hits" }>, "hits" | "dropped">>({
      pages: run.input.pages,
      send: (page) => run.channel.post({ type: "page", run: run.run, page: page.index, chars: page.chars } satisfies ModelRequest),
      answerOf(reply, page) {
        if (reply.type === "failed") return { failed: reply.code };
        return reply.type === "hits" && reply.page === page.index ? reply : undefined;
      },
      both: (first, second) => ({ ...first, hits: [...first.hits, ...second.hits], dropped: Math.max(first.dropped, second.dropped) }),
      onPage: (page, { hits, dropped }) => run.input.onPage(page.index, hits, dropped),
      partOf: (reply, page) => (reply.type === "part" && reply.page === page.index ? reply : undefined),
      onPart: (_page, { hits, dropped }, parts) => run.input.onPart?.(hits, dropped, parts),
    });
    run.loop = loop;
    void loop.done.then((how) => {
      if (current === run) current = undefined;
      settle(run, how);
    });
  }

  /** A reply of the stage in progress. Anything but the answer it waits for is the worker's fault. */
  function answer(run: Current, reply: ModelReply): void {
    if (run.loop !== undefined) {
      run.loop.reply(reply);
    } else if (reply.type === "failed") {
      if (reply.threads !== undefined) run.threads = reply.threads;
      end(reply.code);
    } else if (reply.type === "ready") {
      read(run, reply.specId, reply.threads);
    } else {
      end("detector-failed");
    }
  }

  function received(run: Current, data: unknown): void {
    const reply = parseModelReply(data);
    if (reply === undefined) {
      end("detector-failed");
      return;
    }
    run.answered = true;
    if (reply.run === run.run) answer(run, reply);
  }

  function startWorker(): WorkerChannel | undefined {
    try {
      return start();
    } catch {
      return undefined;
    }
  }

  const stop = () => end("stopped");

  return {
    run(input) {
      // One stage at a time: a stage still going is stopped, so its promise settles.
      if (current !== undefined) stop();
      return new Promise((resolve) => {
        const run = runs + 1;
        const channel = isRunNumber(run) ? startWorker() : undefined;
        if (channel === undefined || !isRunNumber(run)) {
          resolve({ ended: "detector-not-started" });
          return;
        }
        runs = run;
        const started: Current = { run, channel, input, settle: resolve, answered: false };
        const ifCurrent = (then: () => void) => () => {
          if (current === started) then();
        };
        channel.onMessage((data) => ifCurrent(() => received(started, data))());
        channel.onMessageError(ifCurrent(() => end("detector-failed")));
        // A worker that fails before it ever answered could not start: its script did not load or run.
        channel.onError(ifCurrent(() => end(started.answered ? "detector-failed" : "detector-not-started")));
        current = started;
        channel.post({ type: "load", run, kinds: input.kinds } satisfies ModelRequest);
      });
    },
    stop,
  };
}
