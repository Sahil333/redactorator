import type { DetectionErrorCode } from "../../model/errors";
import type { Hit } from "../../model/findings";
import type { PageIndex } from "../../model/geometry";

/** A page a run reads: its index, and its characters as the workers take them (README, "What `chars` holds"). */
export interface Page {
  readonly index: PageIndex;
  readonly chars: readonly string[];
}

export type LoopEnd = "finished" | "stopped" | DetectionErrorCode;

/** A failure a worker reported for the page asked, with its code. */
export interface PageFailed {
  readonly failed: DetectionErrorCode;
}

export interface PageLoop<Reply> {
  /** The client hands in each reply of the current run. */
  reply(reply: Reply): void;
  /** The client reports a dead or unreadable worker. */
  fail(code: DetectionErrorCode): void;
  stop(): void;
  /** How the loop ended; it settles once, and the loop then ignores every call. */
  readonly done: Promise<LoopEnd>;
}

/**
 * The pages of a run, one at a time: it sends the first page now, and each next page once the one
 * before has its answer. It does not listen to a worker: the client that owns the worker hands it
 * each reply. `answerOf` says what a reply means for the page asked: its answer, a failure, or
 * undefined for a reply that is not about that page, which is the worker's fault. Every hit of an
 * answer must lie on the page asked. There is no timer: a page that never answers keeps the loop
 * going until `stop`.
 */
export function pageLoop<Reply, Answer extends { readonly hits: readonly Hit[] }>(given: {
  readonly pages: readonly Page[];
  send(page: Page): void;
  answerOf(reply: Reply, page: Page): Answer | PageFailed | undefined;
  onPage(page: Page, answer: Answer): void;
}): PageLoop<Reply> {
  const { promise: done, resolve } = Promise.withResolvers<LoopEnd>();
  let next = 0;
  let ended = false;

  function end(how: LoopEnd): void {
    if (ended) return;
    ended = true;
    resolve(how);
  }

  function sendNext(): void {
    const page = given.pages[next];
    if (page === undefined) end("finished");
    else given.send(page);
  }

  function reply(reply: Reply): void {
    const page = given.pages[next];
    if (ended || page === undefined) return;
    const answer = given.answerOf(reply, page);
    if (answer !== undefined && "failed" in answer) {
      end(answer.failed);
    } else if (answer !== undefined && answer.hits.every((hit) => hit.page === page.index && hit.end <= page.chars.length)) {
      next++;
      given.onPage(page, answer);
      sendNext();
    } else {
      end("detector-failed");
    }
  }

  sendNext();
  return { reply, fail: end, stop: () => end("stopped"), done };
}
