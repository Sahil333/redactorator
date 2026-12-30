import type { PartsRead } from "../../model/detection";
import type { DetectionErrorCode } from "../../model/errors";
import type { Hit } from "../../model/findings";
import type { PageIndex } from "../../model/geometry";
import { ownEntries, workerChars, type SecondReading } from "../../model/pageText";

/** A page a run reads: its index, and its characters as the workers take them (README, "What `chars` holds"). */
export interface Page {
  readonly index: PageIndex;
  readonly chars: readonly string[];
  /** Given for a page that is searched twice: how it reads with a space where an invisible character stood (docs/designs/text-documents.md, section 3). */
  readonly second?: SecondReading;
}

export type LoopEnd = "finished" | "stopped" | DetectionErrorCode;

/** A failure a worker reported for the page asked, with its code. */
interface PageFailed {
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

/** What tells one hit of a page from another: two that a value has in both readings are one. */
const identityOf = ({ start, end, rule, text, evidence }: Hit): string => JSON.stringify([start, end, rule, text, evidence]);

/** The hits of a page's second reading as hits on the page itself, but for those `first`, the hits of the page as it is, has already. */
function hitsOnPage(reading: SecondReading, hits: readonly Hit[], first: readonly Hit[]): Hit[] {
  const known = new Set(first.map(identityOf));
  return hits.flatMap((hit) => {
    const own = ownEntries(reading, hit.start, hit.end);
    const placed = own && { ...hit, ...own };
    return placed === undefined || known.has(identityOf(placed)) ? [] : [placed];
  });
}

/** A page as it is sent: a page with a second reading is sent twice, that reading's characters after its own. */
interface Asked {
  readonly page: Page;
  readonly sent: Page;
  readonly second?: SecondReading;
}

const askedFor = (page: Page): Asked[] =>
  page.second === undefined ? [{ page, sent: page }] : [{ page, sent: page }, { page, sent: { index: page.index, chars: workerChars(page.second.text) }, second: page.second }];

/**
 * The pages of a run, one at a time: it sends the first page now, and each next page once the one
 * before has its answer. It does not listen to a worker: the client that owns the worker hands it
 * each reply. `answerOf` says what a reply means for the page asked: its answer, a failure, or
 * undefined for a reply that is not about that page, which is the worker's fault. Every hit of an
 * answer must lie on the page asked. A page with a second reading has one answer, made of both by `both`, which is given
 * the second's hits as they stand on the page. A page may be answered in parts before its answer, which `onPart` hears with
 * all that is found so far; the parts of a second reading are counted after those of the first. There is no timer: a page that never answers keeps the loop
 * going until `stop`.
 */
export function pageLoop<Reply, Answer extends { readonly hits: readonly Hit[] }>(given: {
  readonly pages: readonly Page[];
  send(page: Page): void;
  answerOf(reply: Reply, page: Page): Answer | PageFailed | undefined;
  both(first: Answer, second: Answer): Answer;
  onPage(page: Page, answer: Answer): void;
  /** Given when a page may be answered in parts: what a reply says of the page so far, undefined for its answer. */
  partOf?(reply: Reply, page: Page): (Answer & PartsRead) | undefined;
  onPart?(page: Page, answer: Answer, parts: PartsRead): void;
}): PageLoop<Reply> {
  const { promise: done, resolve } = Promise.withResolvers<LoopEnd>();
  const asked = given.pages.flatMap(askedFor);
  let next = 0;
  let ended = false;
  /** The answer to a page as it is, while its second reading is searched. */
  let first: Answer | undefined;

  function end(how: LoopEnd): void {
    if (ended) return;
    ended = true;
    resolve(how);
  }

  function sendNext(): void {
    const now = asked[next];
    if (now === undefined) end("finished");
    else given.send(now.sent);
  }

  /** `answer`, given to a page's second reading, with the first's; or as it is. */
  const withFirst = ({ second }: Asked, answer: Answer): Answer =>
    second === undefined || first === undefined ? answer : given.both(first, { ...answer, hits: hitsOnPage(second, answer.hits, first.hits) });

  /** What was found so far in what was asked. */
  function answeredInPart(now: Asked, answer: Answer & PartsRead): void {
    const { page, second } = now;
    const { read, of } = answer;
    const parts = page.second === undefined ? { read, of } : { read: second === undefined ? read : of + read, of: 2 * of };
    given.onPart?.(page, withFirst(now, answer), parts);
  }

  /** An answer to what was asked: handed over once every reading of its page has one. */
  function answered(now: Asked, answer: Answer): void {
    const { page, second } = now;
    if (page.second !== undefined && second === undefined) {
      first = answer;
      return;
    }
    given.onPage(page, withFirst(now, answer));
    first = undefined;
  }

  function reply(reply: Reply): void {
    const now = asked[next];
    if (ended || now === undefined) return;
    const { sent } = now;
    const isOnPage = (found: Answer) => found.hits.every((hit) => hit.page === sent.index && hit.end <= sent.chars.length);
    const part = given.partOf?.(reply, sent);
    if (part !== undefined && isOnPage(part)) {
      answeredInPart(now, part);
      return;
    }
    const answer = given.answerOf(reply, sent);
    if (answer !== undefined && "failed" in answer) {
      end(answer.failed);
    } else if (answer !== undefined && isOnPage(answer)) {
      next++;
      answered(now, answer);
      sendNext();
    } else {
      end("detector-failed");
    }
  }

  sendNext();
  return { reply, fail: end, stop: () => end("stopped"), done };
}
